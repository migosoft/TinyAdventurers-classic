# The Blender source of the Paladin's kite shield for the comparison of #514 (#493): built as parametric surfaces in Python inside Blender,
# run in the open Blender (MCP) or headless: blender --background client/assets-src/paladin/<file>.blend --python <this file>, then
# export with client/scripts/blender/export-skin.py. The .blend holds only the result; this script is the real source.
# The game's shield is this shape with the gear's tags, uv and rune band: gear.py runs this file with AS_GEAR set (#493).
import bpy, bmesh, math
from mathutils import Vector
import os
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib.py")).read())
pi=math.pi; rad=math.radians
def sstep(a,b,x):
    t=min(1,max(0,(x-a)/(b-a))); return t*t*(3-2*t)
W=0.225; ZTOP=0.42; ZBOT=-0.40; RT=0.205; ZARC=ZTOP-RT; L=ZARC-ZBOT
RC=0.62          # the face's radius of curvature across the width
TH=0.011         # board thickness
YF=-0.030        # the face's most forward point (centre line); the back's centre is at YF+TH
def hw(z):
    if z>=ZARC:
        return W*math.sqrt(max(0,1-((z-ZARC)/RT)**2))
    s=(z-ZBOT)/L
    return W*math.sin(pi/2*s)**0.82
def yf(x): return YF+(RC-math.sqrt(RC*RC-x*x))
# outline rows: z values, dense in the arc and at the point
zs=[ZARC+RT*math.sin(rad(a)) for a in (90,84,77,69,60,50,40,30,20,10)]
NL=20
zs+=[ZBOT+L*(1-(k/NL))**1.25 for k in range(NL+1)]
INSET=0.021      # rim width
def outline():
    """closed polygon, counter-clockwise seen from the front (-Y): list of (x,z)"""
    right=[(hw(z),z) for z in zs]      # top .. bottom (x>=0)
    left=[(-x,z) for x,z in reversed(right[1:-1])]
    return right+left
O=outline(); NO=len(O)
def inward(i, d):
    """the outline point i moved inward by d (mitred)"""
    p=Vector(O[i]); a=Vector(O[i-1]); b=Vector(O[(i+1)%NO])
    e0=(p-a).normalized(); e1=(b-p).normalized()
    n0=Vector((e0.y,-e0.x)); n1=Vector((e1.y,-e1.x))
    c=Vector((0,(ZARC+ZBOT)/2+0.1))
    if n0.dot(c-p)<0: n0=-n0
    if n1.dot(c-p)<0: n1=-n1
    m=(n0+n1); m.normalize(); k=1/max(0.35,m.dot(n0))
    return p+m*d*k
def P3(q, off): return Vector((q.x, yf(q.x)+off, q.y))
# ---- field: rings shrinking inward from the rim's inner edge, then a fan
part=Part()
def ring_pts(d): return [inward(i,d) for i in range(NO)]
field_rings=[]
# the board: front (ivory) and back (dark), a grid over x by rows
def board(tagf, tagb):
    C=10; rows=[]
    for z in zs:
        h=hw(z)
        rows.append([Vector((h*math.sin(pi/2*(m/C)) if True else h*m/C, 0, z)) for m in range(-C,C+1)])
    fr=[[Vector((p.x, yf(p.x), p.z)) for p in r] for r in rows]
    bk=[[Vector((p.x, yf(p.x)+TH, p.z)) for p in r] for r in rows]
    a=grid(fr, tag=tagf, out_from=Vector((0,1,0)))
    b=grid(bk, tag=tagb, out_from=Vector((0,-1,0)))
    return a.add(b)
shield=board(IVORY, DARK)
dent(shield, Vector((0.10,yf(0.10),0.19)), 0.02, -0.003, Vector((0.10,-1,0.19)))
# ---- rim: a clamp profile swept round the outline
prof=[(INSET,0.0),(INSET,-0.0032),(INSET-0.004,-0.0052),(0.007,-0.0052),(0.001,-0.0036),(-0.0035,0.0),
      (-0.0035,TH),(0.001,TH+0.0036),(0.007,TH+0.0052),(INSET-0.004,TH+0.0052),(INSET,TH+0.0032),(INSET,TH)]
rows=[]
for i in range(NO):
    row=[]
    for d,off in prof:
        q=inward(i,d); row.append(P3(q,off))
    rows.append(row)
rows=list(map(list,zip(*rows)))   # rows = profile steps, cols = round the outline
rim=grid(rows, close_u=True, tag=STEEL, flip=None, out_from=None)
RIM_ROWS=rows   # [profile step][outline point], before the nicks: gear.py finds the rune band by them
# orientation: make the front band face -Y
import mathutils
def fix(part, probe):
    bm=bmesh.new(); m=bpy.data.meshes.new('t'); m.from_pydata([tuple(v) for v in part.v],[],part.f); bm.from_mesh(m); bpy.data.meshes.remove(m)
    bm.normal_update(); bm.faces.ensure_lookup_table()
    s=sum(f.normal.y for f in bm.faces if f.calc_center_median().y<yf(f.calc_center_median().x)-0.004)
    bm.free()
    if s>0: part.f=[tuple(reversed(f)) for f in part.f]
fix(rim,None)
# nicks in the rim's edge
for (i,dep) in ((7,0.004),(NO-16,0.003),(24,0.0035)):
    c=P3(Vector(O[i]),TH/2)
    dent(rim, c, 0.006, dep, P3(inward(i,0.05),TH/2))
shield.add(rim)
# ---- rivets on the rim
acc=0; last=None; step=0.062
per=[ (Vector(O[i])-Vector(O[i-1])).length for i in range(NO)]
tot=sum(per); n=round(tot/step); step=tot/n; t=step/2
RIVETS=n
for i in range(NO):
    seg=per[i]
    while t<=seg:
        a=Vector(O[i-1]); b=Vector(O[i]); f=t/seg
        qa=inward(i-1,INSET*0.5); qb=inward(i,INSET*0.5); q=qa.lerp(qb,f)
        nrm=Vector((q.x/RC,-1,0)).normalized()
        if q.y>ZBOT+0.05: shield.add(rivet(P3(q,-0.0052), nrm, 0.0042, seg=6))
        t+=step
    t-=seg
# ---- straps on the back
def strap(c, along, width, length, rise, tag=LEATHER, thick=0.004, n=12):
    """a band arching off the back: centre c (x,z), `along` the direction the band spans (unit, in xz); the arm passes across it"""
    al=Vector(along).normalized(); ac=Vector((-al.y,al.x)); rows=[]
    for k in range(n+1):
        u=k/n; s=(u-0.5)*length
        tab=0.18   # flat ends riveted down
        e=min(1,max(0,(0.5-abs(u-0.5))/ (0.5-tab) )) if abs(u-0.5)>0.5-tab-1e-9 and False else 0
        v=abs(u-0.5)*2  # 0 mid .. 1 ends
        lift=rise*(1-sstep(0.0,1.0,(max(0,v-0.0))/0.78)) if v<0.78 else 0.0
        row=[]
        for wv in (-0.5,-0.42,0.42,0.5):
            q=Vector(c)+al*s+ac*(wv*width)
            edge=0.0012 if abs(wv)==0.5 else 0.0
            row.append(Vector((q.x, yf(q.x)+TH+0.0008+lift+thick-edge, q.y)))
        rows.append(row)
    top=grid(rows, tag=tag, out_from=Vector((0,-1,0)))
    und=grid([[p-Vector((0,thick,0)) for p in r] for r in rows], tag=tag, out_from=Vector((0,1,0)))
    # sides
    for jside in (0,3):
        a=[r[jside] for r in rows]; b=[p-Vector((0,thick,0)) for p in a]
        sd=grid([a,b], tag=tag, flip=(jside==0))
        top.add(sd)
    for k in (0,n):
        a=rows[k]; b=[p-Vector((0,thick,0)) for p in a]
        top.add(grid([a,b], tag=tag, flip=(k==n)))
    top.add(und)
    ends=[]
    for u in (0.07,0.93):
        for wv in (-0.24,0.24):
            q=Vector(c)+al*((u-0.5)*length)+ac*(wv*width)
            top.add(rivet(Vector((q.x, yf(q.x)+TH+0.0008+thick, q.y)), Vector((0,1,0)), 0.0045))
    return top
# the forearm strap at the origin (the arm runs along x), the hand grip towards -x, a pad between
shield.add(strap((0.0,0.0),(0,1),0.050,0.20,0.030))
shield.add(strap((-0.135,0.022),(0.12,1),0.028,0.15,0.024))
# the pad: a low leather cushion under the forearm
padrows=[]
PX0,PX1,PZ0,PZ1=-0.085,0.105,-0.055,0.060
for j in range(9):
    v=j/8; z=lerp_z=PZ0+(PZ1-PZ0)*v; row=[]
    for i in range(13):
        u=i/12; x=PX0+(PX1-PX0)*u
        bulge=0.0045*(math.sin(pi*u)**0.5)*(math.sin(pi*v)**0.5) if 0<u<1 and 0<v<1 else 0
        # quilting lines
        bulge*= (0.75+0.25*abs(math.sin(pi*u*3)))
        row.append(Vector((x, yf(x)+TH+bulge, z)))
    padrows.append(row)
shield.add(grid(padrows, tag=LEATHER, out_from=Vector((0,-1,0))))
for (x,z) in ((PX0+0.008,PZ0+0.008),(PX1-0.008,PZ0+0.008),(PX0+0.008,PZ1-0.008),(PX1-0.008,PZ1-0.008)):
    shield.add(rivet(Vector((x,yf(x)+TH+0.001,z)), Vector((0,1,0)), 0.0032))
uv=lambda co: ((co.x+W)/(2*W), (co.z-ZBOT)/(ZTOP-ZBOT))
if not globals().get('AS_GEAR'):   # the spike's own file (#514); gear.py takes the Part `shield` and makes the game's object itself
    coll=setup_scene()
    o=make_object('kiteShield', shield, coll, uv=uv, bone='shield', sharp_deg=30)
xs=[v.x for v in shield.v]; ys=[v.y for v in shield.v]; zz=[v.z for v in shield.v]
result={'verts':len(shield.v),'faces':len(shield.f),'x':(min(xs),max(xs)),'y':(min(ys),max(ys)),'z':(min(zz),max(zz))}
