import bpy, bmesh, math
from mathutils import Vector, Matrix
TAG = 0.18
STEEL, DARK, RIVET, LEATHER, IVORY, RED, SLIT = range(7)
VIEWCOL = [(0.62,0.64,0.67,1),(0.22,0.23,0.26,1),(0.80,0.80,0.78,1),(0.40,0.24,0.13,1),(0.85,0.80,0.66,1),(0.6,0.07,0.07,1),(0.02,0.02,0.02,1)]

class Part:
    """verts, faces (index tuples), tags per vert; optional per vert (padded by `pad`): q = info (y, z, w), b = {bone: weight}, uv"""
    def __init__(s): s.v=[]; s.f=[]; s.t=[]; s.q=[]; s.b=[]; s.uv=[]
    def pad(s):
        n=len(s.v); s.q+=[(0,0,0)]*(n-len(s.q)); s.b+=[None]*(n-len(s.b)); s.uv+=[(0,0)]*(n-len(s.uv)); return s
    def add(s, other):
        s.pad(); other.pad()
        o=len(s.v); s.v+=other.v; s.t+=other.t; s.q+=other.q; s.b+=other.b; s.uv+=other.uv; s.f+=[tuple(i+o for i in f) for f in other.f]; return s

def grid(P, close_u=False, tag=STEEL, thick=0.0, inner_tag=DARK, out_from=None, flip=None):
    """P: rows of Vector or None. Builds quads; optional thickness (offset against the normal), rim closed."""
    bm = bmesh.new(); R=len(P); C=len(P[0]); vs={}
    for j in range(R):
        for i in range(C):
            if P[j][i] is not None: vs[(j,i)] = bm.verts.new(P[j][i])
    for j in range(R-1):
        for i in range(C if close_u else C-1):
            k=[(j,i),(j,(i+1)%C),(j+1,(i+1)%C),(j+1,i)]
            if all(q in vs for q in k):
                q=[vs[a] for a in k]
                # merge degenerate
                u=[]
                for a in q:
                    if all((a.co-b.co).length>1e-7 for b in u): u.append(a)
                if len(u)>=3:
                    try: bm.faces.new(u)
                    except ValueError: pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    for v in list(bm.verts):
        if not v.link_faces: bm.verts.remove(v)
    bm.normal_update()
    if flip is None and out_from is not None:
        s=sum(f.normal.dot(f.calc_center_median()-out_from)*f.calc_area() for f in bm.faces)
        flip = s<0
    if flip: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.normal_update()
    return solid(bm, tag, thick, inner_tag)

def solid(bm, tag, thick, inner_tag=DARK):
    bm.verts.index_update(); p=Part()
    outer=list(bm.verts); n=len(outer)
    p.v=[v.co.copy() for v in outer]; p.t=[tag]*n
    p.f=[tuple(v.index for v in f.verts) for f in bm.faces]
    if thick>0:
        p.v+=[v.co - v.normal*thick for v in outer]; p.t+=[inner_tag]*n
        p.f+=[tuple(v.index+n for v in reversed(f.verts)) for f in bm.faces]
        for e in bm.edges:
            if e.is_boundary:
                f=e.link_faces[0]; l=[l for l in f.loops if l.edge==e][0]
                a=l.vert.index; b=l.link_loop_next.vert.index
                p.f.append((b,a,a+n,b+n))
    bm.free(); return p

def revolve(profile, origin, axis, seg=12, tags=None, cap_end=False, cap_tag=None):
    """profile: list of (t along axis, radius). returns Part"""
    axis=axis.normalized(); u=axis.orthogonal().normalized(); w=axis.cross(u)
    p=Part(); n=len(profile)
    for k,(t,r) in enumerate(profile):
        for i in range(seg):
            a=2*math.pi*i/seg
            p.v.append(origin+axis*t+(u*math.cos(a)+w*math.sin(a))*r); p.t.append(tags[k] if tags else STEEL)
    for k in range(n-1):
        for i in range(seg):
            j=(i+1)%seg
            p.f.append((k*seg+i,k*seg+j,(k+1)*seg+j,(k+1)*seg+i))
    if cap_end:
        c=len(p.v); t,r=profile[-1]; p.v.append(origin+axis*t); p.t.append(cap_tag if cap_tag is not None else p.t[-1])
        for i in range(seg): p.f.append(((n-1)*seg+i,(n-1)*seg+(i+1)%seg,c))
    return p

def rivet(pos, nrm, r=0.004, h=None, tag=RIVET, seg=8):
    h = h or r*0.55
    prof=[(-r*0.3, r), (h*0.35, r*0.92), (h*0.8, r*0.55)]
    return revolve(prof, pos, nrm, seg, [tag]*3, cap_end=True) if False else _dome(pos,nrm,r,h,tag,seg)

def _dome(pos,nrm,r,h,tag,seg):
    p=revolve([(-r*0.4, r), (h*0.35, r*0.93), (h*0.8, r*0.55)], pos, nrm, seg, [tag]*3)
    c=len(p.v); p.v.append(pos+nrm.normalized()*h); p.t.append(tag)
    for i in range(seg): p.f.append((2*seg+i,2*seg+(i+1)%seg,c))
    return p

def normal_of(fn, u, v, e=1e-4, out_from=None):
    a=fn(u,v); du=fn(u+e,v)-fn(u-e,v); dv=fn(u,v+e)-fn(u,v-e)
    n=du.cross(dv).normalized()
    if out_from is not None and n.dot(a-out_from)<0: n=-n
    return n

def dent(part, centre, radius, depth, toward):
    for i,v in enumerate(part.v):
        d=(v-centre).length
        if d<radius*2.5: part.v[i]=v+(toward-v).normalized()*depth*math.exp(-(d/radius)**2)

def make_object(name, part, coll, uv=None, sharp_deg=24, bone=None, crease=(), scale=TAG, viewcol=VIEWCOL):
    """uv: a function of a vertex's place, or True for the part's own `uv` list. scale: info R per tag. Vertex groups come from the part's `b`."""
    part.pad()
    old=bpy.data.objects.get(name)
    if old:
        m=old.data; bpy.data.objects.remove(old); bpy.data.meshes.remove(m)
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in part.v], [], part.f); mesh.update()
    bm=bmesh.new(); bm.from_mesh(mesh)
    for f in bm.faces: f.smooth=True
    lim=math.radians(sharp_deg)
    ck=set((round(x,5),round(y,5),round(z,5)) for x,y,z in crease)
    isc=lambda v: (round(v.co.x,5),round(v.co.y,5),round(v.co.z,5)) in ck
    for e in bm.edges:
        if len(e.link_faces)==2:
            e.smooth = e.calc_face_angle(0)<lim and not (isc(e.verts[0]) and isc(e.verts[1]))
    bm.to_mesh(mesh); bm.free()
    info=mesh.color_attributes.new('info','FLOAT_COLOR','POINT')
    view=mesh.color_attributes.new('view','FLOAT_COLOR','POINT')
    for i,t in enumerate(part.t):
        info.data[i].color=(t*scale,*part.q[i]); view.data[i].color=viewcol[t]
    mesh.color_attributes.active_color=view; mesh.color_attributes.render_color_index=list(mesh.color_attributes).index(view)
    if uv:
        l=mesh.uv_layers.new(name='uv')
        for lp in mesh.loops: l.data[lp.index].uv=part.uv[lp.vertex_index] if uv is True else uv(mesh.vertices[lp.vertex_index].co)
    o=bpy.data.objects.new(name, mesh); coll.objects.link(o)
    for i,w in enumerate(part.b):
        for n,x in (w or {}).items():
            if x>0: (o.vertex_groups.get(n) or o.vertex_groups.new(name=n)).add([i], x, 'REPLACE')
    if bone: o['ta_bone']=bone
    return o

def tagdiff(part,e):
    return False

def setup_scene():
    sc=bpy.context.scene
    coll=bpy.data.collections.get('export')
    if coll is None:
        coll=bpy.data.collections.new('export'); sc.collection.children.link(coll)
    return coll

def shots(prefix, target, dist, views, res=720, ortho=None):
    sc=bpy.context.scene
    sc.render.engine='BLENDER_WORKBENCH'
    sh=sc.display.shading; sh.light='STUDIO'; sh.color_type='VERTEX'; sh.show_cavity=True; sh.cavity_type='BOTH'; sh.show_shadows=False; sh.show_specular_highlight=True
    sh.curvature_ridge_factor=1.0; sh.curvature_valley_factor=1.2
    sc.render.resolution_x=res; sc.render.resolution_y=res; sc.render.film_transparent=False
    sc.world = sc.world or bpy.data.worlds.new('w'); sc.world.color=(0.12,0.12,0.14)
    cam=bpy.data.objects.get('shotcam')
    if cam is None:
        cam=bpy.data.objects.new('shotcam', bpy.data.cameras.new('shotcam')); sc.collection.objects.link(cam)
    cam.data.type='ORTHO'; cam.data.ortho_scale=ortho or dist; cam.data.clip_start=0.01
    sc.camera=cam; out=[]
    for name,(az,el) in views.items():
        a=math.radians(az); e=math.radians(el)
        d=Vector((math.sin(a)*math.cos(e), -math.cos(a)*math.cos(e), math.sin(e)))
        cam.location=target+d*3
        cam.rotation_euler=(-d).to_track_quat('-Z','Y').to_euler()
        sc.render.filepath=f"{prefix}-{name}.png"
        bpy.ops.render.render(write_still=True); out.append(sc.render.filepath)
    return out
