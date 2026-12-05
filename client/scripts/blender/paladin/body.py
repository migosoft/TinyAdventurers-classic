# The Blender source of the Paladin's figure (#493): the under-layer (mail, leather, belt, straps), the plates, the cloth, the helmet
# fitted to the head, the plume, the bare head and its hair, as the seven parts of the game's skin. Run headless from anywhere:
#   ~/opt/blender-5.2.5-linux-x64/blender --background --python client/scripts/blender/paladin/body.py
# It writes client/assets-src/paladin/body.blend; then export:
#   ~/opt/blender-5.2.5-linux-x64/blender --background client/assets-src/paladin/body.blend --python client/scripts/blender/export-skin.py -- client/assets-src/paladin/body.json
# The bones' places come from client/assets-src/paladin/rig.json (cd client && npx tsx scripts/blender/rig-json.ts paladin assets-src/paladin/rig.json).
# Blender axes: +x the figure's left, -y its front, +z up; 1 m is 1 builder unit. The bind pose is the skeleton's A-pose (arms 35 degrees out).
# Contract (client/src/render3d/paladin/body.ts, plates.ts): info R = tag * 0.5 (the chest's sun 3.5, `PLATE_MAT.gold`), G = 1 on a rune band, B along, A across (hair: B along a lock, 0 on the cap, A across it); every plate
# and helm point in one vertex group, mail, cloth and plume blended over up to four.
import bpy, bmesh, math, os, json
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
HERE = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE, '..', 'lib.py')).read())
exec(open(os.path.join(HERE, '..', 'fig.py')).read())
ASSETS = os.path.normpath(os.path.join(HERE, '..', '..', '..', 'assets-src', 'paladin'))
RIG_FILE = os.path.join(ASSETS, 'rig.json')
BONE = {b['name']: Vector((b['head'][0], -b['head'][2], b['head'][1])) for b in json.load(open(RIG_FILE))['bones']}

SCALE = 0.5                                   # PALADIN_BUILD.tag
MAIL, LEATHER, BELT, STRAP = 0, 1, 2, 3       # MAIL_MAT
T_STEEL, T_DARK, T_BOSS, T_RIV, T_GOLD, T_SLIT = 0, 1, 2, 3, 3.5, 4   # PLATE_MAT, HELM_MAT
TABARD, REAR = 0, 1                           # CLOTH_MAT
BK = Vector((0, 1, 0)); FR = Vector((0, -1, 0)); UP = Vector((0, 0, 1)); X = Vector((1, 0, 0))
SIN, COS = sin(rad(35)), cos(rad(35))         # HUMAN.armOut
THICK = 0.005                                 # the plates' thickness
SUN_AT, SUN_R, SUN_LIFT = 1.338, 0.082, 1.2    # the chest's sun: its middle's height, its reach, how much prouder than the shield's it stands

# ================================================================ the body's measures
# the trunk's half widths by height: across, to the front, to the back
TR = [(0.83, 0.150, 0.092, 0.105), (0.92, 0.186, 0.106, 0.116), (1.00, 0.170, 0.102, 0.104), (1.08, 0.142, 0.092, 0.086), (1.16, 0.154, 0.103, 0.090),
      (1.26, 0.196, 0.134, 0.104), (1.36, 0.230, 0.152, 0.120), (1.44, 0.230, 0.138, 0.124), (1.50, 0.186, 0.104, 0.108), (1.54, 0.120, 0.078, 0.086),
      (1.565, 0.080, 0.062, 0.066), (1.59, 0.060, 0.058, 0.060)]
_TR = [[(r[0], r[k]) for r in TR] for k in (1, 2, 3)]
def trunk(z): return curve(_TR[0], z), curve(_TR[1], z), curve(_TR[2], z)
def trunk_pt(th, z, off=0.0, p=2.3):
    """A point of the trunk's surface `off` outside it; th: the angle round the body from the front, + towards the figure's left."""
    rx, rf, rb = trunk(z); c = cos(th); s = sin(th); e = 2.0 / p
    return Vector(((rx + off) * spow(s, e), -((rf if c > 0 else rb) + off) * spow(c, e), z))
def around(u): return 2 * pi * u - pi          # u 0..1 round the body, the seam at the back

def arm(m):
    """The arm's frame on the side m (+1 left): the shoulder joint, the way down the arm, the way out of the body."""
    return BONE['upperArmL' if m > 0 else 'upperArmR'], Vector((m * SIN, 0, -COS)), Vector((m * COS, 0, SIN))
def arm_pt(m, d, phi, ro, rf=None):
    """d down the arm from the shoulder; phi round it: 0 out, 90 deg back, -90 front, 180 towards the body."""
    S, a, o = arm(m)
    return S + a * d + o * (cos(phi) * ro) + BK * (sin(phi) * (ro if rf is None else rf))
ELBOW, WRIST, KNUCKLE, TIP = 0.30, 0.56, 0.6455, 0.75
ARM_R = [(-0.065, 0.0), (-0.045, 0.040), (0.0, 0.071), (0.10, 0.076), (0.25, 0.062), (0.30, 0.059), (0.36, 0.063), (0.50, 0.046), (0.57, 0.038)]

# the leg's half widths by height: sideways, to the front, to the back
LEG = [(0.06, 0.037, 0.042, 0.041), (0.11, 0.039, 0.040, 0.043), (0.17, 0.046, 0.043, 0.050), (0.26, 0.062, 0.050, 0.073), (0.365, 0.078, 0.057, 0.094), (0.45, 0.063, 0.060, 0.069),
       (0.495, 0.067, 0.071, 0.063), (0.54, 0.070, 0.072, 0.068), (0.66, 0.085, 0.089, 0.088), (0.80, 0.091, 0.097, 0.098), (0.90, 0.093, 0.099, 0.102), (0.97, 0.094, 0.099, 0.104)]
_LEG = [[(r[0], r[k]) for r in LEG] for k in (1, 2, 3)]
HIP_X = BONE['thighL'].x; KNEE_Z = BONE['shinL'].z; ANKLE_Z = BONE['footL'].z; BALL = -BONE['toeL'].y
def leg_pt(m, z, psi, off=0.0):
    """psi round the leg: 0 front, + outward."""
    rs, rf, rb = curve(_LEG[0], z), curve(_LEG[1], z), curve(_LEG[2], z); c = cos(psi)
    return Vector((m * (HIP_X + (rs + off) * sin(psi)), -((rf if c > 0 else rb) + off) * c, z))

def arm_band(m, d0, d1, r0, r1, phi0=-pi, phi1=pi, fb=1.0, nu=16, nv=2, thick=THICK, tag=T_STEEL, inner=T_DARK, lip=0.0, point=0.0, q=None, curl=0.0, vs=None, tip=False):
    """A band round the arm from d0 to d1 with the radii r0, r1 (fb: its depth against its width). lip: a flare at its lower rim;
    point: its lower rim's middle hangs that much lower; curl: it bends towards the palm past the knuckles; tip: it closes to a round end."""
    S, a, o = arm(m); full = phi1 - phi0 >= 2 * pi - 1e-6
    def fn(u, v):
        d = lerp(d0, d1, v) + point * (1 - abs(2 * u - 1)) * v
        r = lerp(r0, r1, v) + lip * sstep(0.55, 1.0, v)
        if tip: r = r0 * math.sqrt(max(0.0, 1 - (0.985 * v) ** 2)) + 0.0005
        return arm_pt(m, d, lerp(phi0, phi1, u), r, r * fb) - o * (curl * max(0.0, d - KNUCKLE) ** 2)
    return sheet(fn, nu, nv, close_u=full, thick=thick, tag=tag, inner=inner, q=q, out_from=S + a * ((d0 + d1) / 2) - o * (curl * max(0.0, (d0 + d1) / 2 - KNUCKLE) ** 2), vs=vs)

# ---- the fists. Both hands always hold something, so each gauntlet is modelled closed: a hammer fist round a grip (the sword's; the
# shield's hand strap). The fist's frame: x along the hand from the wrist, y the palm's way, z to the thumb's side. The right fist is turned
# at the wrist towards the little finger by FIST_TURN, so the sword runs forward of the forearm, not square to it. The grip runs along z
# through FIST_GRIP (x, y). The fingers ride the `fingers` bone, which the poses hold closed at FIST_CURL (rad): they are stored opened by
# that much about the knuckles' hinge. (PALADIN_BUILD.fist repeats the turn and the grip; acts.test.ts holds the sword's grip to the fist.)
FIST_TURN = {1: 0.0, -1: 0.7}; FIST_GRIP = (0.062, 0.034); FIST_CURL = 0.9
FIST_C, FIST_R, FIST_W = (0.062, 0.015), (0.037, 0.048), 0.052     # the closed fist's outline: its middle, its half sizes (x, y), its half width (z)
def fist_pt(m, x, y, z):
    S, a, o = arm(m); d = FIST_TURN[m]
    return S + a * WRIST + (a * cos(d) + BK * sin(d)) * x - o * y + (FR * cos(d) + a * sin(d)) * z
def uncurl(m, v):
    """Where a point of the closed fist sits in the bind pose: turned back by FIST_CURL about the finger bone's hinge (across the unturned hand)."""
    S, a, o = arm(m); K = S + a * KNUCKLE; w = v - K; wa = w.dot(a); wp = -w.dot(o); c = cos(FIST_CURL); s = sin(FIST_CURL)
    return K + a * (wa * c + wp * s) - o * (wp * c - wa * s) + FR * w.dot(FR)
def fist_ring(m, psi, z, k=1.0):
    """A point of the closed fist's outline: psi 0 on the back of the hand, 90 deg the fingers' front, 180 the underside, 270 the heel; k scales it."""
    return fist_pt(m, FIST_C[0] + k * FIST_R[0] * spow(sin(psi), 0.77), FIST_C[1] - k * FIST_R[1] * spow(cos(psi), 0.77), z)
def tube(m, pts, r0, r1, nu=8, tag=T_STEEL):
    """A round finger along the spline through pts (fist frame), its end closed."""
    P = [Vector(q) for q in pts]
    def mid(v): return spline(P, min(v, 1.0))
    def fn(u, v):
        c = mid(v); t = (mid(v + 0.02) - mid(max(v - 0.02, 0.0))).normalized() if v < 0.99 else (mid(1.0) - mid(0.96)).normalized()
        n1 = t.cross(Vector((0, 0, 1))).normalized(); n2 = t.cross(n1)
        e = max(0.0, (v - 0.8) / 0.2); r = lerp(r0, r1, v) * math.sqrt(max(0.0, 1 - (0.995 * e) ** 2)); q = c + t * (r1 * 0.9 * e) + (n1 * cos(2 * pi * u) + n2 * sin(2 * pi * u)) * r
        return fist_pt(m, q.x, q.y, q.z)
    c = mid(0.5); return sheet(fn, nu, 0, close_u=True, tag=tag, out_from=fist_pt(m, c.x, c.y, c.z), vs=[0, 0.2, 0.4, 0.6, 0.8, 0.87, 0.93, 0.97, 1.0])

def leg_band(m, z0, z1, off0, off1, psi0=-pi, psi1=pi, nu=20, nv=3, thick=THICK, tag=T_STEEL, lip=0.0, lip_from=0.55, ridge=0.0, ridge_w=rad(34), ridge_at=0.0, q=None, vs=None, point=0.0):
    full = psi1 - psi0 >= 2 * pi - 1e-6
    def fn(u, v):
        psi = lerp(psi0, psi1, u); z = lerp(z0, z1, v) - point * (1 - abs(2 * u - 1)) * v
        off = lerp(off0, off1, v) + lip * sstep(lip_from, 1.0, v) + ridge * max(0.0, 1 - abs(psi - ridge_at) / ridge_w)
        return leg_pt(m, z, psi, off)
    return sheet(fn, nu, nv, close_u=full, thick=thick, tag=tag, inner=T_DARK, q=q, out_from=Vector((m * HIP_X, 0, (z0 + z1) / 2)), vs=vs)

def cap(c, pole, e1, e2, Rp, R1, R2, be0, be1, phi0=-pi, phi1=pi, nu=16, nv=5, spike=0.0, ridge=0.0, lip=0.0, keel=0.0, peak=0.0, thick=THICK, tag=T_STEEL, q=None, vs=None):
    """A cap of an ellipsoid about c: be from its pole, phi round it from e1 to e2. spike: the pole stands out; ridge: a roof line along phi's middle;
    keel: a raised line through the pole along e2; peak: the rim's middle reaches that much further (rad)."""
    full = phi1 - phi0 >= 2 * pi - 1e-6
    def fn(u, v):
        be = lerp(be0, be1 + peak * (1 - abs(2 * u - 1)), v); phi = lerp(phi0, phi1, u)
        k = 1 + spike * (1 - v) ** 2 + ridge * (1 - abs(2 * u - 1)) + lip * sstep(0.7, 1.0, v) + keel * max(0.0, 1 - abs(cos(phi)) / 0.5)
        return c + pole * (Rp * cos(be) * k) + (e1 * (R1 * cos(phi)) + e2 * (R2 * sin(phi))) * (sin(be) * k)
    return sheet(fn, nu, nv, close_u=full, thick=thick, tag=tag, inner=T_DARK, q=q, out_from=c, vs=vs), fn

def boss(pos, n, R, rivets=8, tag=T_BOSS):
    """A round boss: a steel disc, a raised centre, a ring of rivets."""
    n = n.normalized()
    p = revolve([(-0.004, R), (0.0025, R), (0.0045, R * 0.9), (0.004, R * 0.62), (0.010, R * 0.50), (0.016, R * 0.30), (0.018, R * 0.10)], pos, n, 16,
                [T_STEEL, T_STEEL, T_STEEL, T_DARK, tag, tag, tag], cap_end=True, cap_tag=tag)
    u = n.orthogonal().normalized(); w = n.cross(u)
    for i in range(rivets):
        a = 2 * pi * (i + 0.5) / rivets
        p.add(_dome(pos + n * 0.0042 + (u * cos(a) + w * sin(a)) * R * 0.78, n, R * 0.085, R * 0.07, T_RIV, 6))
    return p
def stud(fn, u, v, out_from, r=0.0042):
    return _dome(fn(u, v), normal_of(fn, u, v, out_from=out_from), r, r * 0.6, T_RIV, 6)

# ================================================================ mail: the smooth under-layer
def w_trunk(v):
    hs = sstep(1.07, 1.15, v.z); sc = sstep(1.26, 1.34, v.z); cn = sstep(1.535, 1.575, v.z)
    return {'hips': 1 - hs, 'spine': hs * (1 - sc), 'chest': sc * (1 - cn), 'neck': cn}
def w_arm(m):
    S, a, o = arm(m); L = 'L' if m > 0 else 'R'
    def fn(v):
        d = (v - S).dot(a); u = sstep(-0.05, 0.05, d); f = sstep(ELBOW - 0.04, ELBOW + 0.04, d); h = sstep(WRIST - 0.02, WRIST + 0.02, d); g = sstep(KNUCKLE - 0.014, KNUCKLE + 0.014, d)
        return {'collar' + L: 1 - u, 'upperArm' + L: u * (1 - f), 'foreArm' + L: f * (1 - h), 'hand' + L: h * (1 - g), 'fingers' + L: g}
    return fn
def w_leg(m):
    L = 'L' if m > 0 else 'R'
    def fn(v):
        t = sstep(0.98, 0.88, v.z); s = sstep(KNEE_Z + 0.045, KNEE_Z - 0.045, v.z); f = sstep(0.105, 0.065, v.z)
        return {'hips': 1 - t, 'thigh' + L: t * (1 - s), 'shin' + L: s * (1 - f), 'foot' + L: f}
    return fn

def build_mail():
    out = Part()
    # the trunk in mail, closed under the hips, up the neck into the gorget
    def trunk_fn(u, v):
        z = lerp(0.83, 1.59, v); p = trunk_pt(around(u), z); k = math.sqrt(min(1.0, v / 0.05))
        return Vector((p.x * k, p.y * k, z))
    out.add(weigh(sheet(trunk_fn, 36, 30, close_u=True, tag=MAIL, out_from=Vector((0, 0, 1.2))), w_trunk))
    for m in (1, -1):
        S, a, o = arm(m); L = 'L' if m > 0 else 'R'
        # the sleeve: ribbed mail from the shoulder to the elbow, leather down the forearm
        ds = [-0.065, -0.045, -0.02] + [0.004 + 0.004 * i for i in range(78)] + [0.33, 0.38, 0.44, 0.50, 0.545, 0.57]
        def sleeve(u, v, m=m, ds=ds):
            d = ds[round(v * (len(ds) - 1))]
            r = curve(ARM_R, d) + (0.0022 * sin(2 * pi * d / 0.016) * sstep(0.0, 0.03, d) * sstep(0.315, 0.29, d) if d > 0 else 0)
            return arm_pt(m, d, 2 * pi * u, r, r * (1.06 if d < 0.4 else 1.0))
        vs = [i / (len(ds) - 1) for i in range(len(ds))]
        out.add(weigh(sheet(sleeve, 16, 0, close_u=True, vs=vs, tag=lambda u, v, ds=ds: MAIL if ds[round(v * (len(ds) - 1))] < 0.318 else LEATHER, out_from=S + a * 0.25), w_arm(m)))
        # the glove: the hand's leather inside the cuff and under the back plate, and the closed fist's leather under the finger plates
        def palm(u, v, m=m):
            x = lerp(-0.03, 0.07, v); return fist_pt(m, x, 0.004 + lerp(0.024, 0.019, v) * cos(2 * pi * u), lerp(0.030, 0.041, v) * sin(2 * pi * u))
        out.add(rigid(sheet(palm, 12, 3, close_u=True, tag=LEATHER, out_from=fist_pt(m, 0.02, 0.003, 0)), 'hand' + L))
        def core(u, v, m=m):
            zz = 2 * v - 1; return uncurl(m, fist_ring(m, 2 * pi * u, FIST_W * 0.94 * zz, 0.84 * math.sqrt(max(0.0, 1 - abs(zz) ** 8))))
        out.add(rigid(sheet(core, 16, 8, close_u=True, tag=LEATHER, out_from=uncurl(m, fist_pt(m, FIST_C[0], FIST_C[1], 0))), 'fingers' + L))
        # the forearm plates' two straps
        for d in (0.372, 0.452):
            r = curve(ARM_R, d) + 0.0125
            out.add(rigid(arm_band(m, d - 0.008, d + 0.008, r, r - 0.0012, nu=16, nv=1, thick=0.004, tag=STRAP, inner=STRAP), 'foreArm' + L))
        # the leg in leather
        zs = [0.985, 0.94, 0.88, 0.80, 0.72, 0.64, 0.57, 0.53, 0.495, 0.46, 0.42, 0.36, 0.30, 0.22, 0.14, 0.08, 0.05]
        def legf(u, v, m=m, zs=zs): return leg_pt(m, zs[round(v * (len(zs) - 1))], 2 * pi * u)
        out.add(weigh(sheet(legf, 18, 0, close_u=True, vs=[i / (len(zs) - 1) for i in range(len(zs))], tag=LEATHER, out_from=Vector((m * HIP_X, 0, 0.5))), w_leg(m)))
        # the greave's two straps
        for z in (0.40, 0.205):
            out.add(rigid(leg_band(m, z + 0.009, z - 0.009, 0.0125, 0.0125, nu=20, nv=1, thick=0.004, tag=STRAP), 'shin' + L))
        # the strap behind the knee that holds the knee guard
        out.add(rigid(leg_band(m, KNEE_Z + 0.012, KNEE_Z - 0.012, 0.005, 0.005, rad(95), rad(265), nu=10, nv=1, thick=0.004, tag=STRAP), 'knee' + L))
    # the belt: thick leather, sagging a little in front, over the fauld's top
    prof = [(0.0, -0.024), (0.009, -0.026), (0.013, -0.02), (0.013, 0.02), (0.009, 0.026), (0.0, 0.024)]   # (out, up) round its section
    def belt(u, v):
        th = around(v); o_, h = prof[round(u * len(prof)) % len(prof)]
        return trunk_pt(th, BELT_Z + h - 0.012 * max(0.0, cos(th)) ** 2, BELT_OFF + o_)
    out.add(rigid(sheet(belt, len(prof), 56, close_u=True, tag=BELT, out_from=Vector((0, 0, BELT_Z))), 'hips'))
    return out
BELT_Z, BELT_OFF = 1.068, 0.027

# ================================================================ plate: rigid pieces, one bone each
def build_plate():
    out = Part(); C0 = Vector((0, 0, 1.3))
    # ---- the breastplate and backplate: one shell with arm holes, a keel down the front, a rune band along its lower rim
    def cuirass_off(th, z):
        a = abs(th)
        return 0.016 + 0.024 * math.exp(-((z - 1.372) / 0.085) ** 2) * max(0.0, cos(th)) ** 1.3 + 0.013 * max(0.0, 1 - a / rad(24)) * sstep(1.53, 1.44, z)
    def cuirass_top(th):
        a = abs(th)
        return 1.405 + (0.132 * (1 - sstep(rad(40), rad(74), a)) if a < pi / 2 else 0.122 * sstep(rad(106), rad(140), a)) - 0.03 * (1 - sstep(0, rad(26), a))
    def cuirass(u, v):
        th = around(u); a = abs(th)
        bot = 1.222 + 0.036 * min(1.0, a / rad(62))                      # its lower rim comes to a point in front
        z = lerp(bot, bot + 0.03, v / 0.15) if v < 0.15 else lerp(bot + 0.03, cuirass_top(th), (v - 0.15) / 0.85)
        return trunk_pt(th, z, cuirass_off(th, z) + 0.005 * sstep(0.10, 0.0, v))
    breast = sheet(cuirass, 64, 0, close_u=True, thick=THICK, inner=T_DARK, q=band_lo(0.15), vs=vrows(12, 0.075, 0.15), out_from=C0)
    out.add(rigid(breast, 'chest'))
    # a second plate over the upper chest, its lower edge a V
    def chest2(u, v):
        th = lerp(-rad(78), rad(78), u); a = abs(th)
        z = lerp(1.385 + 0.058 * min(1.0, a / rad(70)), cuirass_top(th) - 0.004, v)
        return trunk_pt(th, z, cuirass_off(th, z) + 0.0075 - 0.002 * v)
    upper = sheet(chest2, 32, 5, thick=THICK, inner=T_DARK, out_from=C0)
    out.add(rigid(upper, 'chest'))
    # the sun: a gold relief (lib.py `sun`) laid on the chest's front, from the rune band up to under the gorget's point; its upper rays
    # lie on the upper plate. It rides the chest as the plates do
    both = Part().add(breast).add(upper)
    front = BVHTree.FromPolygons([tuple(v) for v in both.v], both.f)
    def on_chest(a, b, h):
        at, n, _, _ = front.ray_cast(Vector((a, -1, SUN_AT + b)), BK)
        return at + n * h
    out.add(rigid(sun(on_chest, SUN_R, T_GOLD, lift=SUN_LIFT), 'chest'))
    for s_ in (1, -1):
        for u, v in ((0.5 + s_ * 0.215, 0.24), (0.5 + s_ * 0.235, 0.46)): out.add(rigid(stud(cuirass, u, v, C0), 'chest'))
        for u in (0.5 + s_ * 0.16, 0.5 + s_ * 0.36): out.add(rigid(stud(chest2, u, 0.12, C0, 0.0038), 'chest'))
    # ---- two angular belly plates on the spine, each a chevron that points up; the upper lies over the lower
    def belly(z0, z1, off, peak):
        def fn(u, v):
            th = around(u); ch = max(0.0, 1 - abs(th) / rad(62))
            return trunk_pt(th, lerp(z0 - peak * ch, z1 - peak * 0.4 * ch, v), off + 0.006 * (1 - v))
        return fn
    for z0, z1, off, peak in ((1.172, 1.262, 0.012, 0.034), (1.092, 1.192, 0.008, 0.024)):
        f = belly(z0, z1, off, peak)
        out.add(rigid(sheet(f, 56, 2, close_u=True, thick=THICK, inner=T_DARK, out_from=C0), 'spine'))
        for s in (1, -1): out.add(rigid(stud(f, 0.5 + s * 0.2, 0.42, C0, 0.0036), 'spine'))
    # ---- the fauld: three hoops on the hips, each flaring over the next
    def fauld(k):
        z1 = (1.100, 1.048, 0.996); z0 = (1.035, 0.983, 0.925)
        def fn(u, v):
            th = around(u); a = abs(th); notch = 0.032 * max(0.0, 1 - a / rad(22)) if k == 2 else 0.0
            return trunk_pt(th, lerp(z1[k], z0[k] + notch, v), 0.006 + 0.005 * k + (0.009 + 0.002 * k) * v)
        return fn
    for k in range(3):
        f = fauld(k)
        out.add(rigid(sheet(f, 56, 2, close_u=True, thick=THICK, inner=T_DARK, out_from=Vector((0, 0, 1.0))), 'hips'))
        if k:
            for s in (1, -1):
                for du in (0.11, 0.26): out.add(rigid(stud(f, 0.5 + s * du, 0.5, Vector((0, 0, 1.0)), 0.0036), 'hips'))
    # the belt's buckle: a square iron frame
    bc = trunk_pt(rad(-14), BELT_Z - 0.008, BELT_OFF + 0.013); bn = Vector((bc.x * 0.5, bc.y, 0)).normalized(); bu = UP.cross(bn).normalized()
    def buckle(u, v):
        a = 2 * pi * u + pi / 4; b = 2 * pi * v + pi / 4
        return bc + (bu * cos(a) + UP * sin(a)) * (0.03 + 0.0055 * cos(b)) + bn * (0.0055 * sin(b))
    out.add(rigid(sheet(buckle, 4, 4, close_u=True, vs=[0, 0.25, 0.5, 0.75, 1.0], tag=T_DARK, out_from=bc + bu * 0.03), 'hips'))
    # ---- the gorget: a collar plate over the chest and shoulders (rune band on its rim), two rings up the neck
    GC = Vector((0, -0.004, 1.52))
    def ring(z0, z1, r0, r1, dip=0.0, lip=0.0, point=0.0, bow=0.8):
        def fn(u, v):
            th = around(u); c = cos(th); s = sin(th); t = v ** bow
            rx, rf, rb = (lerp(r0[i], r1[i], t) + lip * sstep(0.6, 1.0, v) for i in range(3))
            pt = max(0.0, 1 - abs(th) / rad(42)) * (1 - v)
            z = lerp(z0, z1, v) - dip * max(0.0, c) ** 2 * v - point * pt
            return Vector((rx * s, GC.y - (rf if c > 0 else rb) * c * (1 + 0.5 * point / 0.03 * pt * 0.1), z))
        return fn
    out.add(rigid(sheet(ring(1.468, 1.552, (0.240, 0.160, 0.144), (0.094, 0.098, 0.090), point=0.035, bow=1.3), 48, 0, close_u=True, thick=THICK, inner=T_DARK,
                        q=band_lo(0.3), vs=vrows(5, 0.15, 0.3), out_from=GC), 'chest'))
    out.add(rigid(sheet(ring(1.528, 1.568, (0.096, 0.100, 0.092), (0.087, 0.092, 0.084), lip=0.003), 40, 2, close_u=True, thick=THICK, inner=T_DARK, out_from=GC), 'chest'))
    out.add(rigid(sheet(ring(1.557, 1.594, (0.088, 0.093, 0.085), (0.083, 0.089, 0.081), dip=0.024, lip=0.004), 40, 3, close_u=True, thick=THICK, inner=T_DARK, out_from=GC), 'chest'))
    for i in range(6):
        f = ring(1.528, 1.568, (0.096, 0.100, 0.092), (0.087, 0.092, 0.084)); out.add(rigid(stud(f, (i + 0.5) / 6, 0.5, GC, 0.0034), 'chest'))

    # ---- the left pauldron: large and round, a dome over the shoulder and three lames down the arm, a rune band on each layer's rim, a boss in front
    S, a, o = arm(1); c = S + Vector((0.020, 0, -0.012)); ap = Vector((sin(rad(55)), 0, -cos(rad(55)))); op = Vector((cos(rad(55)), 0, sin(rad(55))))
    dome, dome_fn = cap(c, -ap, op, BK, 0.114, 0.126, 0.142, rad(4), rad(124), -rad(136), rad(136), nu=30, nv=0, lip=0.035, q=band_hi(0.13), vs=vrows(10, 0.87, 0.935))
    out.add(rigid(dome, 'pauldronL'))
    for k, (d, R) in enumerate(((0.070, 0.106), (0.124, 0.097), (0.174, 0.089))):
        ck = S + a * d + o * 0.012
        lame, lame_fn = cap(ck, -a, o, BK, R, R, R * 1.12, rad(74), rad(119), -rad(124 - 3 * k), rad(124 - 3 * k), nu=24, nv=0, lip=0.04, q=band_hi(0.34), vs=[0, 0.33, 0.66, 0.83, 1.0])
        out.add(rigid(lame, 'pauldronL'))
        for u in (0.1, 0.9): out.add(rigid(stud(lame_fn, u, 0.5, ck, 0.004), 'pauldronL'))
    bp = dome_fn(0.2, 0.66); out.add(rigid(boss(bp, normal_of(dome_fn, 0.2, 0.66, out_from=c), 0.042), 'pauldronL'))
    # ---- the right pauldron: small and angular, a roof-ridged plate in flat facets and one pointed lame, its own smaller boss
    S, a, o = arm(-1); c = S + Vector((-0.006, 0, -0.008)); ap = Vector((-sin(rad(50)), 0, -cos(rad(50)))); op = Vector((-cos(rad(50)), 0, sin(rad(50))))
    dome, dome_fn = cap(c, -ap, op, BK, 0.084, 0.080, 0.100, rad(14), rad(100), -rad(118), rad(118), nu=6, nv=2, ridge=0.2, lip=0.03, peak=rad(26))
    out.add(rigid(dome, 'pauldronR'))
    out.add(rigid(arm_band(-1, 0.050, 0.104, 0.080, 0.085, -rad(104), rad(104), fb=1.12, nu=6, nv=1, point=0.03), 'pauldronR'))
    bp = dome_fn(0.25, 0.7); out.add(rigid(boss(bp - normal_of(dome_fn, 0.25, 0.7, out_from=c) * 0.004, normal_of(dome_fn, 0.25, 0.7, out_from=c), 0.026, rivets=6), 'pauldronR'))

    for m in (1, -1):
        L = 'L' if m > 0 else 'R'; S, a, o = arm(m); E = S + a * ELBOW
        # ---- the elbow guard: a pointed cup behind the joint, a round wing in the bend, a lame above and below
        pole = (BK * 0.85 + o * 0.5).normalized(); e2 = pole.cross(a).normalized()
        cup, _ = cap(E, pole, a, e2, 0.071, 0.077, 0.069, 0, rad(86), nu=12, nv=4, spike=0.22)
        out.add(rigid(cup, 'elbow' + L))
        wn = (FR * 0.92 + o * 0.38).normalized()
        out.add(rigid(revolve([(-0.003, 0.036), (0.002, 0.036), (0.004, 0.030), (0.009, 0.012), (0.012, 0.004)], E + FR * 0.057 + o * 0.012, wn, 8, [T_STEEL] * 5, cap_end=True), 'elbow' + L))
        out.add(rigid(_dome(E + FR * 0.057 + o * 0.012 + wn * 0.012, wn, 0.0045, 0.003, T_RIV, 6), 'elbow' + L))
        out.add(rigid(arm_band(m, 0.252, 0.288, 0.070, 0.073, -rad(38), rad(158), nu=10, nv=1), 'elbow' + L))
        out.add(rigid(arm_band(m, 0.350, 0.314, 0.071, 0.073, -rad(38), rad(158), nu=10, nv=1), 'elbow' + L))
        # ---- the forearm: three bands, each over the next towards the wrist
        for d0, d1, r0, r1 in ((0.336, 0.424, 0.076, 0.068), (0.408, 0.494, 0.069, 0.059), (0.478, 0.548, 0.060, 0.051)):
            out.add(rigid(arm_band(m, d0, d1, r0, r1, nu=16, nv=2, lip=0.003), 'foreArm' + L))
        # ---- the gauntlet, a closed fist: a flared cuff, the plate over the back of the hand with its knuckle domes, three finger lames
        # wrapped round the grip (each over the next towards the tips, a groove between the fingers), the thumb laid over the fingertips
        out.add(rigid(arm_band(m, 0.500, 0.574, 0.071, 0.048, nu=16, nv=3), 'hand' + L))
        def back(u, v, m=m):
            phi = lerp(-rad(108), rad(108), u); r = lerp(0.0325, 0.031, v) + 0.002 * sstep(0.55, 1.0, v)
            return fist_pt(m, lerp(-0.008, 0.092, v), 0.001 - cos(phi) * r, sin(phi) * r * 1.72)
        out.add(rigid(sheet(back, 12, 2, thick=THICK, tag=T_STEEL, inner=T_DARK, out_from=fist_pt(m, 0.04, 0.01, 0)), 'hand' + L))
        for z in (-0.039, -0.013, 0.013, 0.039):
            phi = math.asin(z / (0.031 * 1.72)); n = (fist_pt(m, 0, -cos(phi), sin(phi) / 1.72) - fist_pt(m, 0, 0, 0)).normalized()
            out.add(rigid(_dome(fist_pt(m, 0.086, 0.001 - cos(phi) * 0.032, z), n, 0.0058, 0.005, T_STEEL, 6), 'hand' + L))
        for p0, p1, k in ((25, 98, 1.0), (88, 165, 0.95), (155, 208, 0.90)):
            def lame(u, v, m=m, p0=p0, p1=p1, k=k):
                i = round(u * 16); kk = k * (1 - 0.10 * abs(2 * u - 1) ** 3) * (0.975 if i % 4 == 0 and 0 < i < 16 else 1.0)
                return uncurl(m, fist_ring(m, rad(lerp(p0, p1, v)), lerp(-FIST_W, FIST_W, u), kk))
            out.add(rigid(sheet(lame, 16, 4, thick=THICK, tag=T_STEEL, inner=T_DARK, out_from=uncurl(m, fist_pt(m, FIST_C[0], FIST_C[1], 0))), 'fingers' + L))
        out.add(rigid(tube(m, [(0.004, 0.006, 0.034), (0.016, 0.032, 0.038), (0.032, 0.054, 0.034), (0.052, 0.064, 0.020)], 0.0165, 0.0135), 'hand' + L))

        # ---- the thigh plate with its keel, and a lame towards the knee
        out.add(rigid(leg_band(m, 0.835, 0.588, 0.014, 0.012, -rad(82), rad(152), nu=20, nv=5, ridge=0.008, ridge_at=rad(8), lip=0.003), 'thigh' + L))
        out.add(rigid(leg_band(m, 0.612, 0.548, 0.009, 0.011, -rad(88), rad(128), nu=16, nv=1), 'thigh' + L))
        # ---- the knee guard: a pointed cup and a wing on the outside (the left knee's larger), a lame below
        k = 1.16 if m > 0 else 1.0; K = Vector((m * HIP_X, -0.010, KNEE_Z))
        cup, _ = cap(K, FR, X * m, UP, 0.081 * k, 0.077 * k, 0.081 * k, 0, rad(86), nu=14, nv=4, spike=0.14, keel=0.10)
        out.add(rigid(cup, 'knee' + L))
        wc = K + X * (m * 0.073 * k) + BK * 0.016
        out.add(rigid(revolve([(-0.004, 0.040 * k), (0.002, 0.040 * k), (0.004, 0.034 * k), (0.011, 0.012 * k), (0.015, 0.004)], wc, X * m, 8, [T_STEEL] * 5, cap_end=True), 'knee' + L))
        out.add(rigid(_dome(wc + X * (m * 0.015), X * m, 0.0048, 0.003, T_RIV, 6), 'knee' + L))
        kz = lambda z: KNEE_Z + (z - KNEE_Z) * k
        out.add(rigid(leg_band(m, kz(0.452), kz(0.405), 0.020, 0.016, -rad(95), rad(95), nu=12, nv=1), 'knee' + L))
        out.add(rigid(leg_band(m, kz(0.535), kz(0.578), 0.016, 0.020, -rad(95), rad(100), nu=12, nv=1), 'knee' + L))
        # ---- the greave: closed round the shin, a sharp crest down the front, flared over the ankle; a rune band under its top rim
        out.add(rigid(leg_band(m, 0.462, 0.092, 0.013, 0.011, nu=24, nv=0, ridge=0.007, ridge_w=rad(48), lip=0.009, lip_from=0.86, q=band_lo(0.09), vs=vrows(11, 0.045, 0.09, 0.86, 0.93)), 'shin' + L))
        # ---- the sabaton: a heel piece and two lames on the foot, two on the toes, the last drawn out to a point; iron soles
        cx = m * HIP_X
        def arch(f0, f1, w, h, lift=(0, 0), nu=10, nv=3, m=m, cx=cx):
            def fn(u, v):
                f = lerp(f0, f1, v); ww = curve(w, f); hh = curve(h, f); a_ = pi * u
                return Vector((cx + m * ww * spow(cos(a_), 0.85), -f, lerp(lift[0], lift[1], v) + hh * abs(sin(a_)) ** 0.8))
            return sheet(fn, nu, nv, thick=0.004, inner=T_DARK, out_from=Vector((cx, -(f0 + f1) / 2, 0.0)))
        W = [(-0.084, 0.0), (-0.074, 0.036), (-0.04, 0.051), (0.03, 0.056), (0.075, 0.059), (0.13, 0.060), (0.19, 0.047), (0.222, 0.028), (0.252, 0.003)]
        H = [(-0.084, -0.006), (-0.074, 0.07), (-0.04, 0.104), (0.0, 0.106), (0.03, 0.092), (0.075, 0.072), (0.13, 0.054), (0.19, 0.040), (0.222, 0.027), (0.252, 0.008)]
        grow = lambda t, e: [(x, y + e) for x, y in t]
        out.add(rigid(arch(-0.084, 0.032, grow(W, 0.006), grow(H, 0.006), nv=6), 'foot' + L))
        out.add(rigid(arch(0.016, 0.078, grow(W, 0.003), grow(H, 0.004), nv=2), 'foot' + L))
        out.add(rigid(arch(0.062, 0.132, W, grow(H, 0.002), nv=2), 'foot' + L))
        out.add(rigid(arch(0.116, 0.192, grow(W, 0.003), grow(H, 0.004), nv=2), 'toe' + L))
        out.add(rigid(arch(0.176, 0.252, W, H, lift=(0.0, 0.010), nv=5), 'toe' + L))
        for f0, f1, bone in ((-0.084, BALL, 'foot'), (BALL, 0.250, 'toe')):
            def sole(u, v, f0=f0, f1=f1, m=m, cx=cx):
                f = lerp(f0, f1, v); return Vector((cx + m * max(0.0, curve(W, f) - 0.001) * (2 * u - 1), -f, 0.003 + 0.010 * clamp((f - 0.176) / 0.076)))
            out.add(rigid(sheet(sole, 2, 6, tag=T_DARK, out_from=Vector((cx, 0, 0.1))), bone + L))
    # ---- the tassets: three lames each over the hip and the thigh's front, hung from the fauld; the lowest ends in a point
    for m in (1, -1):
        L = 'L' if m > 0 else 'R'
        for k, (zt, zb) in enumerate(((0.952, 0.862), (0.874, 0.786), (0.798, 0.704))):
            def fn(u, v, k=k, zt=zt, zb=zb, m=m):
                th = m * lerp(rad(9), rad(82), u); z = lerp(zt, zb, v) - (0.04 * (1 - abs(2 * u - 1)) ** 0.8 * v if k == 2 else 0)
                off = -0.005 + 0.011 * v - 0.004 * k
                return Vector(((0.222 + off) * sin(th), -(0.150 + off) * cos(th), z))
            out.add(rigid(sheet(fn, 12, 2, thick=THICK, inner=T_DARK, out_from=Vector((0, 0, 0.85))), 'tasset' + L))
            for u in (0.14, 0.86): out.add(rigid(stud(fn, u, 0.35, Vector((0, 0, 0.85)), 0.0038), 'tasset' + L))
    return out

# ================================================================ cloth: the tabard and the three rear panels
def w_chain(name, top=1.05):
    zs = [BONE[name + str(r)].z for r in range(8) if name + str(r) in BONE]
    def fn(z):
        w = {}; rest = 1.0
        for r in range(len(zs) - 1, 0, -1):
            x = rest * sstep(zs[r] + 0.05, zs[r] - 0.05, z); w[name + str(r)] = x; rest -= x
        h = sstep(top - 0.03, top + 0.01, z); w[name + '0'] = rest * (1 - h); w['hips'] = rest * h
        return w
    return fn
DRAPE = {}      # per piece: the drape's displacement numbers, printed with the build
def build_cloth(mail, plate):
    out = Part(); under = [mail, plate]   # the rows above the belt held, the mail and the plate under them
    # held: down to the belt's lower edge (z 0.96), so the cloth leaves it over the belt as built, not under it
    def drape(name, fn, nu, nv, held): DRAPE[name] = {}; return draped(fn, nu, nv, under, lambda u, v: v < held, report=DRAPE[name])
    lining = lambda q: (0, q[1], 0)
    # the tabard: tucked under the belt, over the fauld, hanging to the knee in soft folds; its hem a little uneven
    def tab0(u, v):
        s = 2 * u - 1; hem = 0.505 + 0.012 * noise(u * 5, 3) + 0.01 * s * s
        z = lerp(1.07, hem, v); x = s * lerp(0.088, 0.124, sstep(0.0, 0.9, v))
        rx, rf, rb = trunk(z)
        f = curve([(hem, 0.158), (0.80, 0.174), (0.93, rf + 0.057), (0.99, rf + 0.048), (1.03, rf + 0.019), (1.07, rf + 0.017)], z) - 0.55 * x * x
        g = sstep(0.12, 0.85, v)
        f += g * (0.011 * sin(2 * pi * 2.5 * u + 0.6) + 0.006 * sin(2 * pi * 4 * u + 2.0)) + 0.006 * g * noise(v * 3, 5)
        return Vector((x + 0.006 * g * sin(2 * pi * 1.5 * v + 1), -f, z))
    tab = drape('tabard', tab0, 24, 32, 0.2)
    wl = w_chain('tabard0'); wr = w_chain('tabard1'); x0 = BONE['tabard00'].x
    def w_tab(p):
        a = clamp(0.5 + 0.5 * p.x / x0); w = {}
        for n, x in wl(p.z).items(): w[n] = w.get(n, 0) + x * a
        for n, x in wr(p.z).items(): w[n] = w.get(n, 0) + x * (1 - a)
        return w
    out.add(weigh(sheet(tab, 20, 26, thick=0.006, tag=TABARD, q=lambda u, v: (0, v, 1), inner_q=lining, out_from=Vector((0, 0, 0.8))), w_tab))
    # the rear panels: long, split, worn; from the belt to the lower calf, flaring a little, their hems torn
    for k, (t0, t1) in enumerate(((rad(85), rad(149)), (rad(153), rad(207)), (rad(211), rad(275)))):
        def panel0(u, v, k=k, t0=t0, t1=t1):
            th = lerp(t0, t1, u)
            hem = 0.225 + 0.035 * noise(u * 4 + k * 7, 11) + 0.02 * noise(u * 13 + k, 4) + (0.13 * max(0.0, 1 - abs(u - 0.42) / 0.07) if k == 1 else 0) \
                + (0.07 * max(0.0, 1 - abs(u - (0.7 if k == 0 else 0.3)) / 0.05) if k != 1 else 0)
            z = lerp(1.07, hem, v); rx, rf, rb = trunk(max(z, 0.93)); t = clamp((0.93 - z) / 0.7)
            off = curve([(0.93, 0.056), (0.99, 0.050), (1.03, 0.019), (1.07, 0.017)], z)
            Rx = rx + off + 0.045 * t; Rb = rb + off + 0.075 * t
            g = sstep(0.1, 0.8, v); fold = g * (0.014 * sin(2 * pi * 2.2 * u + k * 1.9) + 0.008 * sin(2 * pi * 4.3 * u + k)) + 0.008 * g * noise(v * 4 + k, 8)
            c = cos(th)
            return Vector(((Rx + fold) * sin(th), -((Rb + fold) * c if c < 0 else (rf + off + 0.04 * t + fold) * c), z))
        panel = drape('rear%d' % k, panel0, 20, 40, 0.14)
        # two chains a panel, near its edges (rear<2k> and rear<2k+1>): blended across by the angle round the body
        wa = w_chain('rear' + str(2 * k)); wb = w_chain('rear' + str(2 * k + 1)); ta, tb = ((88, 142), (160, 200), (218, 272))[k]
        def w_panel(p, wa=wa, wb=wb, ta=ta, tb=tb):
            a = clamp((math.degrees(math.atan2(p.x, -p.y)) % 360 - ta) / (tb - ta)); w = {}
            for n, x in wa(p.z).items(): w[n] = w.get(n, 0) + x * (1 - a)
            for n, x in wb(p.z).items(): w[n] = w.get(n, 0) + x * a
            return w
        out.add(weigh(sheet(panel, 16, 34, thick=0.006, tag=REAR, q=lambda u, v: (0, v, 1), inner_q=lining, out_from=Vector((0, 0, 0.6))), w_panel))
    return out

# ================================================================ the helmet (helm.py's, fitted to the head) and the plume
HELM_S = 0.92; HELM_AT = Vector((0, 0.004, 1.817 - 0.1992 * HELM_S))
def helm_pt(p): return Vector(p) * HELM_S + HELM_AT
def build_helm():
    ns = {'__file__': os.path.join(HERE, 'helm.py'), '__name__': 'helm'}
    exec(open(ns['__file__']).read(), ns)
    h = ns['helm']; old = bpy.data.objects.get('helm'); me = old.data; bpy.data.objects.remove(old); bpy.data.meshes.remove(me)
    tags = {ns['STEEL']: T_STEEL, ns['DARK']: T_DARK, ns['RIVET']: T_RIV, ns['SLIT']: T_SLIT, ns['RED']: T_DARK}
    p = Part(); p.v = [helm_pt(v) for v in h.v]; p.t = [tags[t] for t in h.t]; p.f = list(h.f)
    return rigid(p, 'head'), [tuple(helm_pt(c)) for c in ns['CREASE']], ns
def build_plume(ns):
    out = Part(); lining = lambda q: (0, q[1], 0)
    base = ns['base']; ax = ns['ax']; mouth = helm_pt(base + ax * 0.033)      # the holder's mouth
    for k, (yaw, length, seed, tear) in enumerate(((0.44, 0.86, 1, 0.3), (0.0, 1.0, 2, -0.35), (-0.42, 0.74, 3, 0.1))):
        pts = [Vector((0, -0.012, -0.016)), Vector((0, 0.024, 0.034)), Vector((0, 0.074, 0.060)), Vector((0, 0.13, 0.048)), Vector((0, 0.178, -0.004)),
               Vector((0, 0.204, -0.085)), Vector((0, 0.214, -0.185)), Vector((0, 0.218, -0.29)), Vector((0, 0.214, -0.35))]
        def strip(u, v, yaw=yaw, length=length, seed=seed, tear=tear, pts=pts):
            s = 2 * u - 1   # the strip's end is torn: uneven, with one deep tear
            t = v * length * (1 - 0.13 * (0.5 + 0.5 * noise(u * 3.1, seed * 5)) - 0.24 * max(0.0, 1 - abs(s - tear) / 0.3))
            c = spline(pts, t); tan = (spline(pts, min(1, t + 0.01)) - spline(pts, max(0, t - 0.01))).normalized()
            g = sstep(0.05, 0.5, t); ya = yaw * g; side = Vector((cos(ya * 0.6), sin(ya * 0.6), 0.3 * sin(seed + 5 * t) * g)).normalized()
            nrm = tan.cross(side).normalized(); w = lerp(0.010, 0.046, sstep(0.02, 0.36, t)) * (1 - 0.08 * sstep(0.85, 1.0, v))
            p = c + Vector((sin(ya) * c.y * 0.95 + 0.014 * yaw * g, 0, -0.016 * (abs(yaw) > 0) * g + 0.008 * (abs(yaw) > 0) * g * (seed - 2)))
            return mouth + p + side * (s * w) + nrm * (g * (0.009 * sin(8 * t + seed * 2 + 1.5 * s) + 0.004 * s * s))
        name = 'plume' + str(k)
        def w_pl(p, name=name):
            b = sstep(-0.045, 0.045, (p - BONE[name + '1']).y)
            return {name + '0': 1 - b, name + '1': b}
        out.add(weigh(sheet(strip, 6, 26, thick=0.004, tag=0, q=lambda u, v: (0, v, 1), inner_q=lining, out_from=mouth + Vector((0, 0.1, -0.2))), w_pl))
    return out

# ================================================================ the bare head and its hair
HC = (0.0, 0.012, 1.700)                       # the centre the head's surface is cast from
def G(x, up, front): return (x, -front, up)
def Gr(rx, rup, rfront): return (rx, rfront, rup)
EYE = G(0.039, 1.683, 0.094); MOUTH_Z = 1.627
def head_prims():
    b = lambda c, r, k, cut=False: ('ball', (c, r), k, cut)
    c = lambda a, b_, ra, rb, k, cut=False: ('cone', (a, b_, ra, rb), k, cut)
    ps = [
        # a compact skull, the face's broad mass in front of it, a wide jaw down to a square chin
        b(G(0, 1.700, -0.013), Gr(0.077, 0.084, 0.087), 0.04), b(G(0, 1.662, 0.027), Gr(0.0645, 0.068, 0.065), 0.04),
        c(G(0, 1.641, 0.036), G(0, 1.608, 0.048), 0.049, 0.035, 0.03), b(G(0, 1.598, 0.065), Gr(0.027, 0.014, 0.016), 0.018),
        # a strong neck, down into the gorget, and the throat
        c(G(0, 1.61, -0.016), G(0, 1.48, -0.020), 0.053, 0.060, 0.035), c(G(0, 1.582, 0.022), G(0, 1.535, 0.020), 0.014, 0.012, 0.02),
        # a straight nose, the lips' mound
        c(G(0, 1.696, 0.084), G(0, 1.658, 0.104), 0.009, 0.011, 0.014), b(G(0, 1.654, 0.102), Gr(0.015, 0.0095, 0.011), 0.008),
        b(G(0, 1.622, 0.083), Gr(0.024, 0.013, 0.012), 0.02)]
    for s in (1, -1):
        ps += [
            # the jaw's line from a strong corner to the chin, the cheekbone, a heavy level brow
            c(G(s * 0.056, 1.634, 0.0), G(s * 0.025, 1.602, 0.048), 0.016, 0.015, 0.03), b(G(s * 0.048, 1.664, 0.055), Gr(0.018, 0.011, 0.015), 0.022),
            c(G(s * 0.006, 1.6975, 0.082), G(s * 0.058, 1.6985, 0.064), 0.0105, 0.0095, 0.016),
            # the ear
            b(G(s * 0.0745, 1.664, -0.012), Gr(0.0065, 0.021, 0.013), 0.008),
            # the eye's socket under the brow
            b((s * EYE[0], EYE[1], EYE[2]), Gr(0.016, 0.0085, 0.0135), 0.016, True)]
    ps.append(c(G(-0.020, MOUTH_Z, 0.0985), G(0.020, MOUTH_Z, 0.0985), 0.0035, 0.0035, 0.006, True))   # the mouth: a firm straight line
    return ps
HAIR_THIN = (0.0075, 0.05)                    # how much thinner the hair is at the hairline, and how far above it that ends
def hairline(p): return (p[:, 2] - (1.684 - 0.55 * p[:, 1])) / 1.14                   # how far above the hairline over the ears and down the nape
def hair_field(p):
    b = lambda c, r, k, cut=False: ('ball', (c, r), k, cut)
    # short and thick: a cap that stands well off the skull, fuller over the brow and the crown
    ps = [b(G(0, 1.703, -0.014), Gr(0.0805, 0.0935, 0.0955), 0.01), b(G(0.008, 1.750, 0.030), Gr(0.058, 0.038, 0.054), 0.03), b(G(-0.004, 1.757, -0.03), Gr(0.062, 0.038, 0.062), 0.03)]
    d = field(ps, p)
    # uneven: broad shallow clumps under the locks
    d = d - 0.0024 * np.sin(62 * p[:, 0] + 33 * p[:, 2] + 0.8) * np.sin(51 * p[:, 1] - 38 * p[:, 0] + 2.0) - 0.0012 * np.sin(120 * p[:, 1] + 90 * p[:, 2])
    face = sd_ball(p, G(0, 1.656, 0.090), Gr(0.078, 0.106, 0.075))                    # the face
    line = hairline(p)
    d = d + HAIR_THIN[0] * (1 - np.clip(line / HAIR_THIN[1], 0, 1)) ** 2             # cut close towards the ears and the nape: no shelf
    return -smin(-d, smin(face, line, 0.012), 0.012)
# The locks (the user, 2026-12-04: not sleek; strands hang over the forehead): leaves with a ridge, laid on the cap from the crown
# outward like roof tiles, each curling its own way; those at the front hang past the hairline over the forehead.
LOCKS = dict(n=290, seed=11, crown=G(0.012, 1.0, -0.30), length=(0.046, 0.074), width=(0.0085, 0.0135), lift=(0.0042, 0.0080), turn=0.45, curl=1.1, sweep=0.28, hang=0.22,
             over=0.007, fringe=(0.014, 0.046), brow=1.706, rows=6, across=((-1.0, None), (-0.55, 0.78), (0.0, 1.0), (0.55, 0.78), (1.0, None)), sink=0.0018, R=0.09)
def _unit(a): return a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-9)
def _turned(t, d, a): return t * np.cos(a)[:, None] + np.cross(d, t) * np.sin(a)[:, None]
def lock_paths(root, length, turn, curl, K):
    """Each lock's middle line as K + 1 directions from the head's centre, and its heading at each: away from the crown, turned, curling, sagging."""
    L = LOCKS; crown = _unit(np.array(L['crown'])); d = root.copy()
    t = d - crown; t = t - d * (t * d).sum(1)[:, None]; weak = np.linalg.norm(t, axis=1) < 1e-3; t[weak] = np.cross(d[weak], (1.0, 0, 0)); t = _turned(_unit(t), d, turn)
    ds = [d]; ts = [t]
    for _ in range(K):
        a = (length / K / L['R'])[:, None]
        d, t = _unit(d * np.cos(a) + t * np.sin(a)), _unit(t * np.cos(a) - d * np.sin(a))
        down = np.array((0, 0, -1.0)) - d * -d[:, 2:3]; t = _turned(_unit(t + L['hang'] / K * 3 * down), d, curl / K)
        ds.append(d); ts.append(t)
    return np.stack(ds, 1), np.stack(ts, 1)
def build_locks(cap, skin):
    """cap(dirs), skin(dirs): the hair cap's and the head's reach along directions from HC (the cap's 0 where there is no hair)."""
    L = LOCKS; rng = np.random.RandomState(L['seed']); n = L['n']; K = 14
    i = np.arange(n) + 0.5; z = 1 - 1.75 * i / n; a = i * pi * (3 - math.sqrt(5)); rr = np.sqrt(np.maximum(0, 1 - z * z))
    root = np.stack([rr * np.cos(a), rr * np.sin(a), z], 1)
    root = root[cap(root) > skin(root) + 0.004]; n = len(root); U = lambda lo, hi: lo + (hi - lo) * rng.rand(n)
    front = np.clip((-root[:, 1] - 0.25) / 0.4, 0, 1) * np.clip(1 - np.abs(root[:, 0]) / 0.75, 0, 1)      # how much a root lies over the brow
    length = U(*L['length']) + 0.012 * front; turn = L['turn'] * (2 * rng.rand(n) - 1) + L['sweep'] * front; curl = L['curl'] * (2 * rng.rand(n) - 1)
    over = np.where(front > 0.3, L['fringe'][0] + (L['fringe'][1] - L['fringe'][0]) * rng.rand(n) ** 1.3, L['over'])
    # how long each may be: no further past the hairline than `over`, and never down into the brows
    d, _ = lock_paths(root, length, turn, curl, K); flat = d.reshape(-1, 3); rc = cap(flat).reshape(n, K + 1); rs = skin(flat).reshape(n, K + 1)
    bare = rc <= rs + 0.0008; height = HC[2] + d[:, :, 2] * np.maximum(rc, rs)
    past = np.cumsum(bare[:, 1:], 1) * (length / K)[:, None]; stop = (past > over[:, None]) | ((height[:, 1:] < L['brow']) & (d[:, 1:, 1] < 0))
    length = length * np.where(stop.any(1), np.argmax(stop, 1), K) / K
    keep = length > 0.02; root, length, turn, curl, n = root[keep], length[keep], turn[keep], curl[keep], int(keep.sum())
    width = L['width'][0] + (L['width'][1] - L['width'][0]) * rng.rand(n); lift = (L['lift'][0] + (L['lift'][1] - L['lift'][0]) * rng.rand(n)) * (0.2 + 0.8 * np.clip(hairline(np.array(HC) + root * L['R']) / HAIR_THIN[1], 0, 1)) * (0.6 + 0.4 * np.clip(root[:, 2] / 0.5, 0, 1))   # flatter towards the hairline and on the sides
    R = L['rows']; d, t = lock_paths(root, length, turn, curl, R); side = np.cross(d, t)
    u = np.arange(R + 1) / R; wide = (1 - u ** 2.4) ** 0.6 * (0.55 + 0.45 * np.clip(u / 0.3, 0, 1)); high = np.sin(pi * u ** 0.75) ** 0.6
    X = np.array([x for x, _ in L['across']]); dirs = _unit(d[:, :, None, :] + side[:, :, None, :] * (X[None, None, :, None] * (width[:, None] * wide[None, :])[:, :, None, None] / L['R']))
    flat = dirs.reshape(-1, 3); base = np.maximum(cap(flat), skin(flat)).reshape(n, R + 1, len(X))
    H = np.array([0.0 if h is None else h for _, h in L['across']]); edge = np.array([h is None for _, h in L['across']])
    r = base + np.where(edge[None, None, :] | (u[None, :, None] == 0), -L['sink'], (lift[:, None] * high[None, :])[:, :, None] * H[None, None, :] + 0.0006)
    r[:, R, :] = base[:, R, :] + 0.0012                                                # the tip: one point just off the surface
    p = Part(); C = len(X); c0 = Vector(HC)
    for k in range(n):
        o = len(p.v)
        for j in range(R):
            for x in range(C): p.v.append(c0 + Vector(dirs[k, j, x].tolist()) * float(r[k, j, x])); p.q.append((0, max(0.03, j / R), (X[x] + 1) / 2))   # info: along, across (paintHair)
        p.v.append(c0 + Vector(d[k, R].tolist()) * float(r[k, R, C // 2])); p.q.append((0, 1, 0.5)); tip = o + R * C
        for j in range(R - 1):
            for x in range(C - 1): p.f.append((o + j * C + x, o + j * C + x + 1, o + (j + 1) * C + x + 1, o + (j + 1) * C + x))
        for x in range(C - 1): p.f.append((o + (R - 1) * C + x, o + (R - 1) * C + x + 1, tip))
    p.t = [0] * len(p.v)
    # every leaf faces away from the head
    out = []
    for f in p.f:
        m = sum((p.v[i] for i in f), Vector((0, 0, 0))) / len(f)
        out.append(f if _face_n(p, f).dot(m - c0) > 0 else tuple(reversed(f)))
    p.f = out
    return p
def ico(sub, warp):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0); bm.verts.index_update()
    d = np.array([v.co[:] for v in bm.verts]); faces = [tuple(v.index for v in f.verts) for f in bm.faces]; bm.free()
    d = d + np.array(warp); return d / np.linalg.norm(d, axis=1)[:, None], faces
def outward(p, c):
    if sum(_face_n(p, f).dot(sum((p.v[i] for i in f), Vector((0, 0, 0))) / 3 - c) for f in p.f) < 0: p.f = [tuple(reversed(f)) for f in p.f]
    return p
def build_head():
    prims = head_prims(); f = lambda p: np.maximum(field(prims, p), 1.49 - p[:, 2])
    dirs, faces = ico(6, (0, -0.42, -0.06)); r = project(dirs, HC, f)
    under = project(dirs, HC, hair_field) > r + 0.004                                 # the scalp well under the hair is never seen: left out
    faces = [fc for fc in faces if not all(under[i] for i in fc)]; used = sorted({i for fc in faces for i in fc}); at = {i: k for k, i in enumerate(used)}
    p = Part(); p.v = [Vector(HC) + Vector(dirs[i].tolist()) * float(r[i]) for i in used]; p.t = [0] * len(p.v); p.f = [tuple(at[i] for i in fc) for fc in faces]; outward(p, Vector(HC))
    weigh(p, lambda v: {'head': sstep(1.585, 1.625, v.z), 'chest': sstep(1.56, 1.53, v.z), 'neck': max(0.0, 1 - sstep(1.585, 1.625, v.z) - sstep(1.56, 1.53, v.z))})
    # the hair: where it stands off the scalp
    hd, hf = ico(5, (0, 0.15, 0.3)); rh = project(hd, HC, hair_field); rs = project(hd, HC, f)
    keep = rh > rs + 0.0005; rr = np.where(rh > 0, rh, np.maximum(rs - 0.004, 0.0))
    h = Part(); used = {}
    for fc in hf:
        if any(keep[i] for i in fc):
            for i in fc:
                if i not in used: used[i] = len(h.v); h.v.append(Vector(HC) + Vector(hd[i].tolist()) * float(rr[i])); h.t.append(0)
            h.f.append(tuple(used[i] for i in fc))
    outward(h, Vector(HC)); h.q = [(0, 0, 0.5)] * len(h.v)
    h.add(build_locks(lambda d: project(d, HC, hair_field), lambda d: project(d, HC, f))); rigid(h, 'head')
    one = lambda d: (Vector(HC) + Vector(d).normalized() * float(project(np.array([Vector(d).normalized()[:]]), HC, f)[0]))
    marks = {'eyeL': one(Vector(EYE) - Vector(HC)), 'mouth': one(Vector(G(0, MOUTH_Z, 0.097)) - Vector(HC))}
    return p, h, marks

# ================================================================ the file
bpy.ops.wm.read_factory_settings(use_empty=True)
coll = setup_scene()
exec(open(os.path.join(HERE, '..', 'load-rig.py')).read(), {'RIG_JSON': RIG_FILE, '__name__': 'rig'})
helm, crease, helm_ns = build_helm()
head, hair, marks = build_head()
MAIL, PLATE = build_mail(), build_plate()
PARTS = {'mail': MAIL, 'plate': PLATE, 'cloth': build_cloth(MAIL, PLATE), 'helm': helm, 'plume': build_plume(helm_ns), 'head': head, 'hair': hair}
VIEW = {'mail': [(0.30, 0.10, 0.10, 1), (0.22, 0.13, 0.08, 1), (0.36, 0.33, 0.16, 1), (0.16, 0.10, 0.07, 1)],
        'plate': {0: (0.62, 0.64, 0.67, 1), 1: (0.22, 0.23, 0.26, 1), 2: (0.80, 0.80, 0.78, 1), 3: (0.30, 0.31, 0.34, 1), 3.5: (0.83, 0.62, 0.18, 1), 4: (0.02, 0.02, 0.02, 1)},
        'cloth': [(0.85, 0.80, 0.66, 1), (0.62, 0.58, 0.50, 1)], 'plume': [(0.6, 0.07, 0.07, 1)], 'head': [(0.80, 0.60, 0.48, 1)], 'hair': [(0.16, 0.10, 0.06, 1)]}
VIEW['helm'] = VIEW['plate']
SHARP = {'mail': 50, 'plate': 28, 'cloth': 60, 'helm': 24, 'plume': 60, 'head': 180, 'hair': 180}
for name, part in PARTS.items():
    make_object(name, part, coll, uv=True if name in ('cloth', 'plume') else None, sharp_deg=SHARP[name], crease=crease if name == 'helm' else (), scale=SCALE, viewcol=VIEW[name])
bpy.context.preferences.filepaths.save_version = 0   # no body.blend1 beside it
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ASSETS, 'body.blend'))
g = lambda v: [round(v.x, 4), round(v.z, 4), round(-v.y, 4)]   # game axes
print('drape (blender units):', DRAPE)
print('paladin body:', {k: len(p.v) for k, p in PARTS.items()}, 'points')
print('FACE (game axes): eyeL', g(marks['eyeL']), 'mouth', g(marks['mouth']), 'slit', g(helm_pt((0, 0.006 - 0.1475, 0.081))))
for k, p in PARTS.items(): print(' ', k, 'y', round(min(v.z for v in p.v), 3), round(max(v.z for v in p.v), 3), 'x', round(min(v.x for v in p.v), 3), round(max(v.x for v in p.v), 3))
