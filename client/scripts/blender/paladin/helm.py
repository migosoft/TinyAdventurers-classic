# The Blender source of the Paladin's helmet for the comparison of #514 (#493): built as parametric surfaces in Python inside Blender,
# run in the open Blender (MCP) or headless: blender --background client/assets-src/paladin/<file>.blend --python <this file>, then
# export with client/scripts/blender/export-skin.py. The .blend holds only the result; this script is the real source.
import bpy, bmesh, math
from mathutils import Vector
import os
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib.py")).read())
pi=math.pi; rad=math.radians
def lerp(a,b,t): return a+(b-a)*t
def sstep(a,b,x):
    t=min(1,max(0,(x-a)/(b-a))); return t*t*(3-2*t)
def curve(pts, z):
    """piecewise linear through (z, val) sorted by z descending or ascending"""
    pts=sorted(pts)
    if z<=pts[0][0]: return pts[0][1]
    for (z0,v0),(z1,v1) in zip(pts,pts[1:]):
        if z<=z1: return lerp(v0,v1,(z-z0)/(z1-z0))
    return pts[-1][1]
def scurve(pts,z):
    pts=sorted(pts)
    if z<=pts[0][0]: return pts[0][1]
    for (z0,v0),(z1,v1) in zip(pts,pts[1:]):
        if z<=z1: return lerp(v0,v1,sstep(0,1,(z-z0)/(z1-z0)))
    return pts[-1][1]

Y0=0.006; ZC=0.085; A=0.098; B=0.117; C=0.110
CEN=Vector((0,Y0,0.06))
# ---------- skull ----------
def skull_s(z): return scurve([(-0.03,0.93),(ZC,1.0)], z) if z<ZC else 1.0
def skull_pt(th, beta, sc=1.0):
    """beta: 0 pole .. pi/2 equator .. beyond: straight down"""
    if beta<=pi/2: z=ZC+C*math.cos(beta); rho=math.sin(beta)
    else: z=ZC-(beta-pi/2)*C; rho=skull_s(z)
    return Vector((A*rho*sc*math.sin(th), Y0-B*rho*sc*math.cos(th), ZC+(z-ZC)*(sc if z>ZC else 1)))
def beta_of_z(z): return math.acos((z-ZC)/C) if z>=ZC else pi/2+(ZC-z)/C
def skull_low(th):
    a=abs((th+pi)%(2*pi)-pi)
    return lerp(0.097,-0.028,sstep(rad(64),rad(96),a))
N=48; M=16
rows=[]
for j in range(M+1):
    row=[]
    for i in range(N):
        th=2*pi*i/N
        be=beta_of_z(skull_low(th))*(j/M)**0.92
        row.append(skull_pt(th,be))
    rows.append(row)
skull=grid(rows, close_u=True, thick=0.005, out_from=CEN)
dent(skull, skull_pt(rad(140),rad(62)), 0.016, 0.0035, CEN)
dent(skull, skull_pt(rad(-35),rad(48)), 0.011, 0.0022, CEN)
dent(skull, skull_pt(rad(-120),rad(100)), 0.013, 0.0025, CEN)
# ---------- comb (keel over the top) ----------
def comb_rows():
    rows=[]; K=34
    for k in range(K+1):
        g=lerp(rad(-70),rad(40),k/K)   # signed angle over the top: negative = front
        th=0 if g<0 else pi; be=abs(g)
        c=skull_pt(th,max(be,1e-4))
        n=Vector((0, c.y-Y0, (c.z-ZC)*(B*B)/(C*C))).normalized() if be>1e-3 else Vector((0,0,1))
        e=min(1, k/3.0, (K-k)/2.0)  # taper at the ends
        h=0.0042*e; w0=0.0055*(0.6+0.4*e); w1=0.0022
        def P(x,hh): 
            # follow the skull sideways
            return Vector((x, c.y, c.z)) + n*(hh - (x*x)/(2*A*0.9)*0.6)
        rows.append([P(-w0,-0.001),P(-w1,h),P(w1,h),P(w0,-0.001)])
    return rows
comb=grid(comb_rows(), thick=0, out_from=CEN)
# ---------- visor ----------
ZP=0.060; AV=0.1005; ZT=0.128; ZB=-0.03; SL0=0.0745; SL1=0.0875
def vis_T(z):
    T=curve([(ZB,0.134),(0.000,0.158),(0.034,0.181),(SL0,0.1475),(SL1,0.1405),(ZT,0.1215)], z)
    return T
def vis_p(z): return curve([(ZB,2.3),(0.034,1.75),(SL0,2.2),(ZT,3.0)], z)
def vis_w0(z):
    h=(ZT-ZP) if z>ZP else (ZP-ZB)
    return 0.26*(abs(z-ZP)/h)**2.2
def vis_pt(f, z, proud=0.0):
    """f: -1..1 across (0 the centre line)"""
    w=1-abs(f)*(1-vis_w0(z)); p=vis_p(z)
    av=AV if z<ZC else min(AV, A*math.sqrt(max(0,1-((z-ZC)/C)**2))+0.003)
    x=(av+proud*0.5)*(1-w**p)
    P=Vector((math.copysign(x,f), Y0-(vis_T(z)+proud)*w, z))
    if z>SL1:
        e=sstep(SL1,ZT,z)*0.92; rho=math.sqrt(max(0,1-((z-ZC)/C)**2)); th=(1-w)*pi/2
        w0=vis_w0(z); th=pi/2*(1-w)  # the hinge end stays at the side
        E=Vector((math.copysign((A*rho+0.004+proud*0.5)*math.sin(th),f), Y0-(B*rho+0.005+proud)*math.cos(th), z))
        P=P.lerp(E,e)
    return P
zs=[ZT,0.120,0.112,0.104,0.096,SL1, SL0,0.066,0.056,0.045,0.034,0.022,0.010,0.000,-0.011,-0.021,ZB]
MH=14; rows=[]
for z in zs:
    row=[]
    for m in range(-MH,MH+1):
        f=m/MH; f=math.copysign(abs(f)**0.9,f)
        proud=-0.0025*(1-sstep(0.70,0.92,abs(f))) if z>=SL1 else 0.0
        row.append(vis_pt(f,z,proud))
    rows.append(row)
# the slit: drop the faces between SL1 and SL0 except near the hinge
js=zs.index(SL1)
vrows=[rows[:js+1], rows[js+1:]]
side=[ [rows[js][i] if abs(i-MH)>=MH-2 else None for i in range(2*MH+1)], [rows[js+1][i] if abs(i-MH)>=MH-2 else None for i in range(2*MH+1)] ]
visor=Part()
allrows=[r[:] for r in rows]
# build as one grid with holes: mark a hole by splitting: emulate with None rows is not possible, so three grids sharing positions
bmv=None
P3=[]
for j in range(len(rows)-1):
    pass
def vis_grid():
    bm=bmesh.new(); vs={}
    for j,r in enumerate(rows):
        for i,p in enumerate(r): vs[(j,i)]=bm.verts.new(p)
    for j in range(len(rows)-1):
        for i in range(2*MH):
            if j==js and not (i<4 or i>=2*MH-4): continue
            bm.faces.new([vs[(j,i)],vs[(j,i+1)],vs[(j+1,i+1)],vs[(j+1,i)]])
    bm.normal_update()
    s=sum(f.normal.dot(f.calc_center_median()-CEN) for f in bm.faces)
    if s<0: bmesh.ops.reverse_faces(bm, faces=bm.faces); bm.normal_update()
    return solid(bm, STEEL, 0.004)
visor=vis_grid()
dent(visor, vis_pt(0.6,-0.002), 0.009, 0.002, CEN)
# ---------- bevor (chin plate) ----------
def ring_s(z): return max(skull_s(z), scurve([(-0.072,0.985),(-0.045,0.925),(-0.008,0.918)], z)) if z>-0.03 else scurve([(-0.072,0.985),(-0.045,0.925),(-0.008,0.918)], z)
def bev_pt(w, z):
    sr=ring_s(z); a=A*sr+0.0036
    T=curve([(-0.072,0.127),(-0.060,0.120),(-0.03,0.127),(0.014,0.141)], z)
    if w>=0: x=a*(1-w**2.1); y=Y0-T*w
    else:
        th=abs(w)*rad(58); x=a*math.cos(th); y=Y0+(B*sr+0.0036)*math.sin(th)
    return x,y
def bev_P(u, z):
    """u -1..1 around: 0 front centre; |u|=1 the rear end"""
    W0=-0.52; w=1-abs(u)*(1-W0)
    x,y=bev_pt(w,z); return Vector((math.copysign(x,u),y,z))
bz=[0.014,0.002,-0.012,-0.026,-0.040,-0.052,-0.060,-0.066,-0.072]
BM=18; rows=[]
for z in bz:
    rows.append([bev_P(math.copysign(abs(m/BM)**0.95,m), z) for m in range(-BM,BM+1)])
bevor=grid(rows, thick=0.003, out_from=CEN)
# ---------- tail lame ----------
def lame_P(th, z):
    s=scurve([(-0.072,0.985),(-0.045,0.925),(-0.008,0.918)], z)
    return Vector((A*s*math.sin(th), Y0-B*s*math.cos(th), z))
lz=[-0.008,-0.02,-0.034,-0.048,-0.060,-0.068,-0.072]
LN=26
lame=grid([[lame_P(lerp(rad(84),rad(276),i/LN), z) for i in range(LN+1)] for z in lz], thick=0.0035, out_from=CEN)
# ---------- liner (the dark inside) ----------
LNr=32; lrows=[]
for j in range(1,15):
    be=lerp(0.0,beta_of_z(-0.066),j/14)
    lrows.append([skull_pt(2*pi*i/LNr, be, 1.0)*1.0 for i in range(LNr)])
def shrink(p):
    q=p.copy(); q.x*=0.885; q.y=Y0+(q.y-Y0)*0.885; q.z=ZC+(q.z-ZC)*0.93 if q.z>ZC else q.z; return q
lrows=[[Vector((0,Y0,ZC+C*0.93))]*LNr]+[[shrink(p) for p in r] for r in lrows]
liner=grid(lrows, close_u=True, tag=SLIT, thick=0, out_from=CEN)
# ---------- pivots, rivets ----------
bits=Part()
for sx in (-1,1):
    c=Vector((sx*(AV-0.0005),Y0,ZP)); n=Vector((sx,0,0))
    bits.add(revolve([(-0.002,0.0135),(0.0026,0.0135),(0.0042,0.0105),(0.0046,0.006)], c, n, 14, [STEEL]*4))
    bits.add(rivet(c+n*0.0044, n, 0.0058, 0.0036, seg=10))
    for f,z in [(0.28,0.118),(0.54,0.118),(0.78,0.116),(0.42,-0.021),(0.80,-0.016)]:
        fn=lambda u,v: vis_pt(u,v,-0.0025*(1-sstep(0.70,0.92,abs(u))) if v>=SL1 else 0.0)
        bits.add(rivet(fn(sx*f,z), normal_of(fn,sx*f,z,out_from=CEN), 0.0034))
    for u,z in [(0.90,-0.02),(0.90,-0.05)]:
        bits.add(rivet(bev_P(sx*u,z), normal_of(bev_P,sx*u,z,out_from=CEN), 0.0034))
for k in range(5):
    th=lerp(rad(120),rad(240),k/4); bits.add(rivet(lame_P(th,-0.03), normal_of(lame_P,th,-0.03,out_from=CEN), 0.0032))
# ---------- plume root ----------
be=rad(47); base=skull_pt(pi,be); ax=Vector((0,math.sin(rad(54)),math.cos(rad(54))))
plume=revolve([(-0.006,0.0175),(0.0015,0.0175),(0.004,0.0135),(0.006,0.0115),(0.027,0.0108),(0.028,0.0138),(0.034,0.0138),(0.035,0.0118),(0.0345,0.0098),(0.030,0.0094)], base, ax, 14,
              [STEEL]*8+[DARK,RED], cap_end=True, cap_tag=RED)
for a in (0,pi):
    u=ax.orthogonal().normalized(); 
    side=Vector((1,0,0))*math.cos(a)
    bits.add(rivet(base+ax*0.031+side*0.0138, side, 0.0026))

helm=Part()
for p in (skull,comb,visor,bevor,lame,liner,bits,plume): helm.add(p)
coll=setup_scene()
CREASE=[(v.x,v.y,v.z) for v in visor.v if abs(v.z-0.034)<1e-5]
o=make_object('helm', helm, coll, bone='head', crease=CREASE)
# checks
zmax=max(v.z for v in helm.v); zmin=min(v.z for v in helm.v)
def headval(v): return (v.x/0.075)**2+(v.y/0.095)**2+((v.z-0.065)/0.115)**2
hv=min(headval(v) for v in helm.v)
result={'verts':len(helm.v),'faces':len(helm.f),'zmax':zmax,'zmin':zmin,'ymin':min(v.y for v in helm.v),'xmax':max(v.x for v in helm.v),'min_head_value(>1 ok)':hv}
