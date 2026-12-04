import bpy, bmesh, math
from mathutils import Vector, Matrix
TAG = 0.18
STEEL, DARK, RIVET, LEATHER, IVORY, RED, SLIT, GOLD = range(8)
VIEWCOL = [(0.62,0.64,0.67,1),(0.22,0.23,0.26,1),(0.80,0.80,0.78,1),(0.40,0.24,0.13,1),(0.85,0.80,0.66,1),(0.6,0.07,0.07,1),(0.02,0.02,0.02,1),(0.83,0.62,0.18,1)]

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

# The sun's measures, taken from the user's reference picture (images/paladin/sun-reference.webp, 2026-12-04: the gold's edges traced
# along circles round its middle, the four quadrants averaged; the picture mirrors left-right and top-bottom). Lengths are shares of its
# reach R (the cardinal rays' length from the middle); heights are proud of the surface it lies on. A ray or flame is rows of
# (radius, the angle of its middle, its width in degrees) and a tip (radius, angle), in the first quadrant, angles from the right-hand ray.
SUN = dict(
    disc=((0.0, 0.088), (0.17, 0.078), (0.262, 0.05), (0.296, None)),          # the dome's rings: (radius, height); None: the sunk edge
    ring=((0.319, None), (0.331, 0.052), (0.367, 0.052), (0.379, None)),      # a gap, then the ring: bevel, flat top, bevel; a gap again
    blades=(
        # the cardinal ray to the right (and left): a little pinched at its root
        dict(ridge=0.046, both=False, rows=((0.402, 0, 24.6), (0.42, 0, 23.6), (0.5, 0, 18.0), (0.6, 0, 13.05), (0.8, 0, 5.05)), tip=(1.0, 0)),
        # the flame beside it: the shorter one
        dict(ridge=0.036, both=True, rows=((0.402, 21.6, 13.6), (0.42, 21.1, 14.0), (0.46, 19.6, 14.75), (0.5, 18.7, 15.8), (0.55, 19.75, 17.1), (0.6, 22.3, 15.6),
                                         (0.65, 24.05, 11.2), (0.7, 23.4, 8.4), (0.75, 21.5, 5.6), (0.8, 20.3, 3.4), (0.85, 20.8, 1.7)), tip=(0.883, 22.1)),
        # the diagonal ray: at 40 degrees, not 45
        dict(ridge=0.04, both=True, rows=((0.402, 40.4, 22.5), (0.42, 40.4, 21.5), (0.5, 40.4, 15.0), (0.6, 40.4, 9.65), (0.8, 40.4, 2.8)), tip=(0.927, 40.4)),
        # the flame beside the upright ray: the longer one
        dict(ridge=0.036, both=True, rows=((0.402, 62.1, 20.6), (0.42, 62.6, 21.3), (0.46, 63.7, 22.8), (0.5, 65.55, 19.6), (0.55, 65.65, 16.6), (0.6, 63.55, 14.7),
                                         (0.65, 60.9, 11.8), (0.7, 60.7, 9.5), (0.75, 62.8, 7.2), (0.8, 65.2, 4.1), (0.85, 65.45, 2.25), (0.9, 64.1, 1.0)), tip=(0.922, 63.0)),
        # the upright ray
        dict(ridge=0.046, both=False, rows=((0.402, 90, 29.0), (0.42, 90, 27.5), (0.5, 90, 19.85), (0.6, 90, 13.1), (0.8, 90, 4.65)), tip=(1.0, 90)),
    ),
    tip=0.3,                                                                  # the ridge's height at a tip, a share of its height at the root
)
def sun(place, R, tag, lift=1.0, sink=0.0006, seg=24):
    """The sun emblem (#493), the shape of the user's reference (`SUN`): a domed disc, a narrow gap, a ring with bevelled edges, a
    narrow gap, eight straight rays (the four cardinal ones longest, the diagonal ones at 40 degrees from the level ones) and between
    them eight S-curved flames (those beside the level rays shorter). Each ray and flame is a ridge with two slopes that rises from its
    root. place(a, b, h): the point a to the right and b up from the sun's middle (seen from the front), h proud of the surface.
    Heights are `SUN`'s shares of R times `lift`; the edges lie `sink` under the surface, so none floats over a curved one. One relief
    seen from the front: every face is turned to it."""
    L = []; F = []; S = SUN
    def strip(rows, close=False):
        idx = []
        for row in rows: idx.append(list(range(len(L), len(L) + len(row)))); L.extend(row)
        for r0, r1 in zip(idx, idx[1:]):
            n = max(len(r0), len(r1)); at = lambda r, i: r[min(i, len(r) - 1)]
            for i in range(n if close else n - 1):
                j = (i + 1) % n; f = []
                for x in (at(r0, i), at(r0, j), at(r1, j), at(r1, i)):
                    if x not in f: f.append(x)
                if len(f) >= 3: F.append(tuple(f))
    hh = lambda h: -sink if h is None else h * R * lift
    circle = lambda r, h: [(R * r * math.cos(2 * math.pi * i / seg), R * r * math.sin(2 * math.pi * i / seg), hh(h)) for i in range(1 if r == 0 else seg)]
    strip([circle(r, h) for r, h in S['disc']], close=True)
    strip([circle(r, h) for r, h in S['ring']], close=True)
    for b in S['blades']:
        # the four quadrants: the angle a, then mirrored left-right, top-bottom and both (a ray on an axis only twice)
        for turn in ((lambda a: a, lambda a: 180 - a, lambda a: 180 + a, lambda a: -a) if b['both'] else (lambda a: a, lambda a: 180 + a)):
            pt = lambda r, a, h: (R * r * math.cos(math.radians(turn(a))), R * r * math.sin(math.radians(turn(a))), h)
            r0 = b['rows'][0][0]; r1 = b['tip'][0]; top = lambda r: R * lift * b['ridge'] * (1 - (1 - S['tip']) * (r - r0) / (r1 - r0))
            rows = [[pt(r, a + w / 2, -sink), pt(r, a, -sink if k == 0 else top(r)), pt(r, a - w / 2, -sink)] for k, (r, a, w) in enumerate(b['rows'])]
            strip(rows + [[pt(b['tip'][0], b['tip'][1], top(r1))]])
    p = Part()
    p.v = [place(a, b, h) for a, b, h in L]; p.t = [tag] * len(L)
    # counter-clockwise seen from the front
    area = lambda f: sum(L[f[i]][0] * L[f[(i + 1) % len(f)]][1] - L[f[(i + 1) % len(f)]][0] * L[f[i]][1] for i in range(len(f)))
    p.f = [f if area(f) > 0 else tuple(reversed(f)) for f in F]
    return p.pad()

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
