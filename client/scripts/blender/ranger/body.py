# The Blender source of the Elven Ranger's figure (#486), its first four parts: `body` (the trunk, arms, legs and feet under the
# clothes, the bare hands), `head` (the head and neck, the ears, the eyes, the earrings), `hair` (the hood folded back) and `hairUp`
# (under the hood: the last ring's locks at the front and the temples, flat on the skull). Run headless from anywhere:
#   ~/opt/blender-5.2.5-linux-x64/blender --background --python client/scripts/blender/ranger/body.py
# It writes client/assets-src/ranger/body.blend; then export:
#   ~/opt/blender-5.2.5-linux-x64/blender --background client/assets-src/ranger/body.blend --python client/scripts/blender/export-skin.py -- client/assets-src/ranger/body.json
# The bones' places come from client/assets-src/ranger/rig.json (cd client && npx tsx scripts/blender/rig-json.ts ranger assets-src/ranger/rig.json).
# Blender axes: +x the figure's left, -y its front, +z up; 1 m is 1 builder unit. The bind pose is the skeleton's A-pose (arms 35 degrees out).
# Contract: info R = material id * 0.18 (the ids below), G = 0 (no ornament here), B along a piece (hair: root to tip; the brows 0),
# A openness (1 free, lower in creases). uv only on the eyes: 0..1 across each eyeball's opening, the iris's middle at (0.5, 0.5),
# u towards the figure's left, v up, EYE_UV builder units wide and high. The body under the clothes is dark cloth (id 6) down to the
# wrists and ankles, the feet are the boots' feet (id 10); the hands, the neck and the head are skin.
import bpy, bmesh, math, os, json
import numpy as np
from mathutils import Vector
HERE = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE, '..', 'lib.py')).read())
exec(open(os.path.join(HERE, '..', 'fig.py')).read())
ASSETS = os.path.normpath(os.path.join(HERE, '..', '..', '..', 'assets-src', 'ranger'))
RIG_FILE = os.path.join(ASSETS, 'rig.json')
RIG_BONES = json.load(open(RIG_FILE))['bones']
BONE = {b['name']: Vector((b['head'][0], -b['head'][2], b['head'][1])) for b in RIG_BONES}

# the material ids (info R / 0.18)
SKIN, LIP, WHITE, IRIS, HAIR, TUNIC, DARKCLOTH, CLOAK, LINING, LEATHER, BOOT, GOLD, METAL, GEM, FEATHER_DARK, FEATHER_GREEN, EARRING = range(17)
VIEW = [(0.86, 0.66, 0.55, 1), (0.72, 0.42, 0.40, 1), (0.92, 0.92, 0.90, 1), (0.25, 0.55, 0.22, 1), (0.86, 0.72, 0.42, 1), (0.2, 0.4, 0.2, 1), (0.13, 0.14, 0.16, 1), (0.15, 0.3, 0.15, 1),
        (0.1, 0.2, 0.1, 1), (0.3, 0.2, 0.1, 1), (0.25, 0.16, 0.10, 1), (0.75, 0.6, 0.25, 1), (0.2, 0.2, 0.22, 1), (0.1, 0.7, 0.3, 1), (0.2, 0.15, 0.1, 1), (0.2, 0.4, 0.25, 1), (0.15, 0.25, 0.75, 1)]
BK = Vector((0, 1, 0)); FR = Vector((0, -1, 0)); UP = Vector((0, 0, 1)); X = Vector((1, 0, 0))
SIN, COS = sin(rad(35)), cos(rad(35))         # HUMAN.armOut
FREE = (0, 0, 1)                              # info (G, B, A) of a plain point in the open
def G(x, up, front): return (x, -front, up)   # a point given the game's way: across, up, to the front
def Gr(rx, rup, rfront): return (rx, rfront, rup)

# ================================================================ the body's measures: slender, long in the leg
# the trunk's half widths by height: across, to the front, to the back
TR = [(0.86, 0.118, 0.075, 0.085), (0.92, 0.156, 0.086, 0.098), (1.00, 0.153, 0.084, 0.092), (1.08, 0.128, 0.078, 0.074), (1.14, 0.123, 0.077, 0.072), (1.24, 0.142, 0.090, 0.082),
      (1.34, 0.166, 0.104, 0.092), (1.42, 0.178, 0.098, 0.096), (1.468, 0.168, 0.084, 0.090), (1.492, 0.126, 0.064, 0.076), (1.515, 0.068, 0.050, 0.060), (1.535, 0.050, 0.046, 0.052)]
_TR = [[(r[0], r[k]) for r in TR] for k in (1, 2, 3)]
def trunk_pt(th, z, off=0.0, p=2.3):
    """A point of the trunk's surface `off` outside it; th: the angle round the body from the front, + towards the figure's left."""
    rx, rf, rb = curve(_TR[0], z), curve(_TR[1], z), curve(_TR[2], z); c = cos(th); s = sin(th); e = 2.0 / p
    return Vector(((rx + off) * spow(s, e), -((rf if c > 0 else rb) + off) * spow(c, e), z))
def around(u): return 2 * pi * u - pi          # u 0..1 round the body, the seam at the back

def arm(m):
    """The arm's frame on the side m (+1 left): the shoulder joint, the way down the arm, the way out of the body."""
    return BONE['upperArmL' if m > 0 else 'upperArmR'], Vector((m * SIN, 0, -COS)), Vector((m * COS, 0, SIN))
def arm_pt(m, d, phi, ro, rf=None):
    """d down the arm from the shoulder; phi round it: 0 out, 90 deg back, -90 front, 180 towards the body."""
    S, a, o = arm(m)
    return S + a * d + o * (cos(phi) * ro) + BK * (sin(phi) * (ro if rf is None else rf))
ELBOW = (BONE['foreArmL'] - BONE['upperArmL']).length; WRIST = (BONE['handL'] - BONE['upperArmL']).length; KNUCKLE = (BONE['fingersL'] - BONE['upperArmL']).length
ARM_R = [(-0.032, 0.0), (-0.02, 0.026), (0.0, 0.042), (0.06, 0.049), (0.14, 0.047), (0.24, 0.041), (ELBOW, 0.038), (0.34, 0.042), (0.42, 0.037), (0.50, 0.028), (WRIST, 0.0235), (WRIST + 0.02, 0.023)]
def arm_ring(m, d, phi, grow=0.0):
    """The arm's skin: round above the elbow, flatter towards the wrist (wide front to back, as the palm lies towards the thigh)."""
    r = curve(ARM_R, d) + grow; fb = lerp(1.0, 1.32, sstep(0.38, WRIST, d))
    return arm_pt(m, d, phi, r / math.sqrt(fb), r * math.sqrt(fb))

# the leg's half widths by height: sideways, to the front, to the back
LEG = [(0.04, 0.029, 0.031, 0.033), (0.09, 0.028, 0.030, 0.032), (0.16, 0.033, 0.032, 0.041), (0.30, 0.047, 0.037, 0.060), (0.40, 0.046, 0.041, 0.052), (0.47, 0.044, 0.047, 0.044),
       (0.50, 0.046, 0.050, 0.043), (0.54, 0.048, 0.049, 0.047), (0.66, 0.059, 0.058, 0.060), (0.80, 0.068, 0.066, 0.072), (0.90, 0.071, 0.070, 0.080), (0.975, 0.066, 0.068, 0.080)]
_LEG = [[(r[0], r[k]) for r in LEG] for k in (1, 2, 3)]
HIP_X = BONE['thighL'].x; KNEE_Z = BONE['shinL'].z; ANKLE_Z = BONE['footL'].z; BALL = -BONE['toeL'].y
def leg_pt(m, z, psi, off=0.0):
    """psi round the leg: 0 front, + outward."""
    rs, rf, rb = curve(_LEG[0], z), curve(_LEG[1], z), curve(_LEG[2], z); c = cos(psi)
    return Vector((m * (HIP_X + (rs + off) * sin(psi)), -((rf if c > 0 else rb) + off) * c, z))

# ---- the hands: bare and slender. The hand's frame: x along the hand from the wrist, y the palm's way (towards the thigh in the bind
# pose), z to the thumb's side (the front). The palm and the thumb ride `hand`; the four fingers ride `fingers`, which the poses turn
# about the knuckles' hinge by the curl (0.15 open, 0.5 standing, 1.3 on the string, 1.35 round the bow). A finger is modelled bent
# at its two joints (FINGER_BEND), so the curl alone closes it round a grip (the self-check at the end holds the fingers to GRIP).
HAND = WRIST and (KNUCKLE - WRIST) / 0.45      # wrist to fingertips (the skeleton's knuckle share is 0.45)
KN = KNUCKLE - WRIST                           # the hinge along the hand
FINGERS = [(0.0260, 0.930, 0.0088), (0.0088, 1.0, 0.0092), (-0.0085, 0.945, 0.0088), (-0.0250, 0.77, 0.0078)]   # index to little: z, its length (a share), its radius
FINGER_BEND = (0.10, 1.12, 0.6)                # rad: at the knuckle in the bind pose, at the middle joint, at the last
GRIP = (0.045, 0.03); GRIP_R = 0.014           # what the hand closes on: a rod along z at (x, y) (ranger/body.ts `GRIP`), about this thick
def hand_pt(m, x, y, z):
    S, a, o = arm(m); return S + a * (WRIST + x) - o * y + FR * z
def finger_joints(k):
    z, ln, r = FINGERS[k]; L = (HAND - KN) * ln; x0 = KN - 0.002 - 0.004 * abs(k - 1.2); p = Vector((x0, 0.001, z)); ang = 0.0; out = [p]
    for share, bend in zip((0.45, 0.31, 0.24), FINGER_BEND):
        ang += bend; p = p + Vector((cos(ang), sin(ang), -0.10 * z / 0.026 * 0.01)) * (L * share); out.append(p)
    return out
def tube(m, pts, r0, r1, nu=6, tag=SKIN, flat=0.9, q=FREE):
    """A round finger along the spline through pts (hand frame), its end closed; a little flatter palm to back than wide."""
    P = [Vector(p) for p in pts]
    def mid(v): return spline(P, min(v, 1.0))
    def fn(u, v):
        c = mid(v); t = (mid(v + 0.02) - mid(max(v - 0.02, 0.0))).normalized() if v < 0.99 else (mid(1.0) - mid(0.96)).normalized()
        n1 = t.cross(Vector((0, 0, 1))).normalized(); n2 = t.cross(n1)
        e = max(0.0, (v - 0.8) / 0.2); r = lerp(r0, r1, v) * math.sqrt(max(0.0, 1 - (0.995 * e) ** 2)); p = c + t * (r1 * 0.9 * e) + (n1 * (cos(2 * pi * u) * flat) + n2 * sin(2 * pi * u)) * r
        return hand_pt(m, p.x, p.y, p.z)
    c = mid(0.5); return sheet(fn, nu, 0, close_u=True, tag=tag, q=q, out_from=hand_pt(m, c.x, c.y, c.z), vs=[0, 0.17, 0.34, 0.48, 0.62, 0.74, 0.84, 0.92, 0.97, 1.0])

# ================================================================ weights
def w_trunk(v):
    hs = sstep(1.06, 1.16, v.z); sc = sstep(1.24, 1.33, v.z); cn = sstep(1.49, 1.54, v.z)
    return {'hips': 1 - hs, 'spine': hs * (1 - sc), 'chest': sc * (1 - cn), 'neck': cn}
def w_arm(m):
    S, a, o = arm(m); L = 'L' if m > 0 else 'R'
    def fn(v):
        d = (v - S).dot(a); u = sstep(-0.05, 0.04, d); f = sstep(ELBOW - 0.04, ELBOW + 0.04, d); h = sstep(WRIST - 0.018, WRIST + 0.018, d)
        return {'collar' + L: 1 - u, 'upperArm' + L: u * (1 - f), 'foreArm' + L: f * (1 - h), 'hand' + L: h}
    return fn
def w_leg(m):
    L = 'L' if m > 0 else 'R'
    def fn(v):
        t = sstep(0.98, 0.87, v.z); s = sstep(KNEE_Z + 0.045, KNEE_Z - 0.045, v.z); f = sstep(0.105, 0.06, v.z)
        return {'hips': 1 - t, 'thigh' + L: t * (1 - s), 'shin' + L: s * (1 - f), 'foot' + L: f}
    return fn

# ================================================================ the body
def build_body():
    out = Part()
    # the trunk, closed under the hips, open at the neck (the head's part brings the neck)
    zs = [0.86, 0.868, 0.885, 0.92, 0.96, 1.00, 1.04, 1.08, 1.14, 1.19, 1.24, 1.29, 1.34, 1.38, 1.42, 1.445, 1.468, 1.483, 1.50, 1.518, 1.535]
    def trunk_fn(u, v):
        z = zs[round(v * (len(zs) - 1))]; p = trunk_pt(around(u), z); k = math.sqrt(min(1.0, (z - 0.86) / 0.05))
        return Vector((p.x * k, p.y * k, z))
    out.add(weigh(sheet(trunk_fn, 20, 0, close_u=True, vs=[i / (len(zs) - 1) for i in range(len(zs))], tag=DARKCLOTH, q=FREE, out_from=Vector((0, 0, 1.2))), w_trunk))
    for m in (1, -1):
        S, a, o = arm(m); L = 'L' if m > 0 else 'R'; cx = m * HIP_X
        # the sleeve to the wrist, then the wrist's skin out of it
        ds = [-0.032, -0.02, -0.008, 0.02, 0.07, 0.13, 0.19, 0.24, 0.27, ELBOW, 0.31, 0.34, 0.39, 0.45, 0.495, WRIST - 0.012]
        def sleeve(u, v, m=m, ds=ds): return arm_ring(m, ds[round(v * (len(ds) - 1))], 2 * pi * u, 0.0045)
        out.add(weigh(sheet(sleeve, 10, 0, close_u=True, vs=[i / (len(ds) - 1) for i in range(len(ds))], tag=DARKCLOTH, q=FREE, out_from=S + a * 0.25), w_arm(m)))
        # the hand: the wrist and the palm, wider towards the knuckles and closed round them; the ball of the thumb
        xs = [-0.03, -0.012, 0.004, 0.022, 0.042, 0.062, KN - 0.006, KN + 0.001, KN + 0.004]
        def palm(u, v, m=m, xs=xs):
            x = xs[round(v * (len(xs) - 1))]; t = sstep(-0.01, 0.05, x); e = clamp((x - (KN - 0.006)) / 0.0102)
            k = math.sqrt(max(0.0, 1 - e * e)); a_ = 2 * pi * u; wr = curve(ARM_R, WRIST + min(x, 0.0))
            half_y = lerp(wr / math.sqrt(1.32), 0.0118, t) * (0.25 + 0.75 * k); half_z = lerp(wr * math.sqrt(1.32), 0.0365, t) * (0.985 if e > 0 else 1) * (0.9 + 0.1 * k)
            thenar = 0.006 * math.exp(-((x - 0.026) / 0.022) ** 2) * max(0.0, sin(a_ - 0.5)) ** 2
            return hand_pt(m, x, 0.0012 * t + (half_y + thenar) * spow(cos(a_), 0.8), (half_z + thenar * 0.4) * spow(sin(a_), 0.8))
        out.add(weigh(sheet(palm, 12, 0, close_u=True, vs=[i / (len(xs) - 1) for i in range(len(xs))], tag=SKIN, q=FREE, out_from=hand_pt(m, 0.03, 0, 0)), w_arm(m)))
        # the thumb: from the heel of the hand forward and round to the palm's side, clear of what the hand holds
        out.add(rigid(tube(m, [(0.006, 0.004, 0.027), (0.018, 0.020, 0.039), (0.028, 0.037, 0.041), (0.041, 0.050, 0.034)], 0.0118, 0.0082, nu=6), 'hand' + L))
        for k in range(4):
            out.add(rigid(tube(m, finger_joints(k), FINGERS[k][2], FINGERS[k][2] * 0.8), 'fingers' + L))
        # the leg in the trousers' dark cloth, to the ankle
        zl = [0.975, 0.94, 0.88, 0.80, 0.72, 0.64, 0.57, 0.53, 0.50, 0.47, 0.42, 0.36, 0.30, 0.22, 0.14, 0.09, 0.045]
        def legf(u, v, m=m, zl=zl): return leg_pt(m, zl[round(v * (len(zl) - 1))], 2 * pi * u)
        out.add(weigh(sheet(legf, 12, 0, close_u=True, vs=[i / (len(zl) - 1) for i in range(len(zl))], tag=DARKCLOTH, q=FREE, out_from=Vector((cx, 0, 0.5))), w_leg(m)))
        # the foot, as the boot's foot: a low arch from the heel to the toes, a flat sole
        W = [(-0.0625, 0.004), (-0.055, 0.025), (-0.03, 0.032), (0.03, 0.035), (0.09, 0.042), (0.13, 0.043), (0.165, 0.034), (0.182, 0.020), (0.1875, 0.004)]
        H = [(-0.0625, 0.012), (-0.055, 0.055), (-0.035, 0.088), (0.0, 0.092), (0.03, 0.080), (0.07, 0.056), (0.11, 0.042), (0.15, 0.033), (0.18, 0.021), (0.1875, 0.008)]
        fs = [-0.0625, -0.055, -0.035, -0.01, 0.02, 0.05, 0.08, BALL - 0.012, BALL + 0.012, 0.15, 0.172, 0.1875]
        def w_foot(v, L=L):
            t = sstep(BALL - 0.02, BALL + 0.02, -v.y); return {'foot' + L: 1 - t, 'toe' + L: t}
        def arch(u, v, m=m, cx=cx):
            f = fs[round(v * (len(fs) - 1))]; a_ = pi * u
            return Vector((cx + m * curve(W, f) * spow(cos(a_), 0.85), -f, curve(H, f) * abs(sin(a_)) ** 0.8))
        def sole(u, v, m=m, cx=cx):
            f = fs[round(v * (len(fs) - 1))]; return Vector((cx + m * curve(W, f) * (1 - 2 * u), -f, 0.0))
        vf = [i / (len(fs) - 1) for i in range(len(fs))]
        out.add(weigh(sheet(arch, 8, 0, vs=vf, tag=BOOT, q=FREE, out_from=Vector((cx, -0.05, 0.0))), w_foot))
        out.add(weigh(sheet(sole, 2, 0, vs=vf, tag=BOOT, q=(0, 0, 0.6), out_from=Vector((cx, -0.05, 0.1))), w_foot))
    return out

# ================================================================ the head
HC = (0.0, 0.012, 1.690)                       # the centre the head's surface is cast from
EYE_X, EYE_Z, EYE_R, EYE_UV = 0.0325, 1.667, 0.021, 0.037   # the eyeballs: across, up, their radius; the uv square's size
EYE_C = G(EYE_X, EYE_Z, 0.0597)                # the left eyeball's middle
MOUTH_Z = 1.6065
NECK_CUT = 1.47
JAW_LINE = (1.602, 0.5, 0.04)                  # the jaw's underside: its height at the neck's axis, its fall per unit forward; the blend's depth below it
def head_prims():
    b = lambda c, r, k, cut=False: ('ball', (c, r), k, cut)
    c = lambda a, b_, ra, rb, k, cut=False: ('cone', (a, b_, ra, rb), k, cut)
    ps = [
        # a narrow skull, the face's mass in front of it, a slim jaw down to a narrow chin that neither juts nor falls back
        b(G(0, 1.690, -0.012), Gr(0.0665, 0.085, 0.090), 0.04), b(G(0, 1.652, 0.028), Gr(0.0525, 0.066, 0.060), 0.04),
        c(G(0, 1.632, 0.040), G(0, 1.600, 0.053), 0.034, 0.0175, 0.03), b(G(0, 1.5790, 0.0630), Gr(0.0110, 0.0115, 0.0135), 0.02),
        # a slender neck and the throat
        c(G(0, 1.61, -0.016), G(0, 1.45, -0.020), 0.034, 0.043, 0.03), c(G(0, 1.560, 0.012), G(0, 1.520, 0.014), 0.009, 0.009, 0.02),
        # a straight nose: the bridge, the tip; the lips' mound
        c(G(0, 1.680, 0.0765), G(0, 1.643, 0.0960), 0.0052, 0.0062, 0.011), b(G(0, 1.6385, 0.0968), Gr(0.0072, 0.0060, 0.0074), 0.006),
        b(G(0, MOUTH_Z, 0.0735), Gr(0.019, 0.012, 0.0090), 0.04)]
    for s in (1, -1):
        ps += [
            # the jaw's line tapering gently to the chin, the cheekbone, a straight low brow, the nose's wing
            c(G(s * 0.040, 1.627, -0.002), G(s * 0.005, 1.5795, 0.053), 0.0105, 0.008, 0.025), b(G(s * 0.037, 1.648, 0.050), Gr(0.015, 0.010, 0.013), 0.035),
            b(G(s * 0.022, 1.626, 0.042), Gr(0.013, 0.020, 0.017), 0.04),
            c(G(s * 0.007, 1.6845, 0.0780), G(s * 0.046, 1.6858, 0.064), 0.0078, 0.0055, 0.013), b(G(s * 0.0072, 1.6355, 0.0885), Gr(0.0046, 0.0042, 0.0054), 0.005),
            # the eye's opening: an almond, its outer corner a little higher
            b(G(s * (EYE_X - 0.0055), EYE_Z - 0.0006, 0.081), Gr(0.0125, 0.0072, 0.0105), 0.006, True), b(G(s * (EYE_X + 0.0060), EYE_Z + 0.0010, 0.0805), Gr(0.0120, 0.0064, 0.0100), 0.006, True),
            # the upper lid: low over the eye
            c(G(s * (EYE_X - 0.0165), EYE_Z + 0.0060, 0.0790), G(s * (EYE_X + 0.0175), EYE_Z + 0.0072, 0.0735), 0.0027, 0.0025, 0.005)]
    ps += [
        # the lips: a full upper and a fuller lower one, meeting in a level, firm line
        b(G(0, MOUTH_Z + 0.0036, 0.0835), Gr(0.0140, 0.0040, 0.0056), 0.003), b(G(0, MOUTH_Z - 0.0046, 0.0820), Gr(0.0118, 0.0049, 0.0062), 0.003),
        # the hollow under the jaw, between the chin and the throat
        b(G(0, 1.531, 0.058), Gr(0.042, 0.031, 0.041), 0.014, True)]
    return ps
PRIMS = head_prims()
def head_field(p): return np.maximum(field(PRIMS, p), NECK_CUT - p[:, 2])
# The face's marks are thin sheets laid on the skin (LAY off it), so their outlines are their own and no id blends into another:
# the lips, the brows (straight, low over the eyes) and the lash line along the upper lid. Each is (x, up) -> the two edges' heights.
LAY = 0.0006
def mouth_line(x): return MOUTH_Z - 0.0003 - 0.0013 * (x / 0.0185) ** 2
def lip_top(x): return MOUTH_Z - 0.0003 + 0.0066 * max(0.0, 1 - (x / 0.0185) ** 2) ** 0.6 - 0.0012 * math.exp(-(x / 0.0035) ** 2)
def lip_low(x): return MOUTH_Z - 0.0003 - 0.0076 * max(0.0, 1 - (x / 0.0160) ** 2) ** 0.7
def brow_mid(x): return 1.6838 + 0.0006 * (abs(x) - 0.03) / 0.022
def brow_half(x): return float(np.interp(abs(x), [0.0065, 0.011, 0.038, 0.0515], [0.0005, 0.0036, 0.0030, 0.0004]))
def lash_mid(x, s):
    t = (x * s - EYE_X - 0.0003) / 0.0186; return EYE_Z + 0.0004 + 0.0056 * math.sqrt(max(0.0, 1 - t * t)) + 0.0009 * t
def on_face(x, up, lay=LAY):
    d = np.array([(Vector(G(x, up, 0.088)) - Vector(HC)).normalized()[:]]); P = np.array(HC) + d * project(d, HC, head_field, rmax=0.26, steps=64)[0]
    n = grad(head_field, P)[0]; return Vector((P[0] + n * lay).tolist()), Vector(n.tolist())
def mark(x0, x1, lo, hi, nx, nv, tag, q, lay=LAY):
    """A sheet on the face between the heights lo(x) and hi(x); returns the part and its points' normals (the skin's)."""
    N = {}
    def fn(u, v):
        x = lerp(x0, x1, u); P, n = on_face(x, lerp(lo(x), hi(x), v), lay(u, v) if callable(lay) else lay); N[(round(P.x, 6), round(P.y, 6), round(P.z, 6))] = n; return P
    p = sheet(fn, nx, nv, tag=tag, q=q, out_from=Vector(HC))
    return p, [N[(round(v.x, 6), round(v.y, 6), round(v.z, 6))] for v in p.v]

def ico(sub, warp):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0); bm.verts.index_update()
    d = np.array([v.co[:] for v in bm.verts]); faces = [tuple(v.index for v in f.verts) for f in bm.faces]; bm.free()
    d = d + np.array(warp); return d / np.linalg.norm(d, axis=1)[:, None], faces
def outward(p, c):
    if sum(_face_n(p, f).dot(sum((p.v[i] for i in f), Vector((0, 0, 0))) / 3 - c) for f in p.f) < 0: p.f = [tuple(reversed(f)) for f in p.f]
    return p
def decimated(p, tris, keep):
    """p with about `tris` triangles (Blender's collapse); keep(points) -> 0..1: where the mesh stays fine."""
    me = bpy.data.meshes.new('tmp'); me.from_pydata([tuple(v) for v in p.v], [], p.f); o = bpy.data.objects.new('tmp', me); bpy.context.scene.collection.objects.link(o)
    g = o.vertex_groups.new(name='coarse'); k = keep(np.array([v[:] for v in p.v]))
    for i in range(len(p.v)): g.add([i], float(1 - k[i]), 'REPLACE')
    md = o.modifiers.new('d', 'DECIMATE'); md.ratio = tris / len(p.f); md.vertex_group = 'coarse'; md.vertex_group_factor = 12.0
    ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); em = ev.to_mesh()
    q = Part(); q.v = [v.co.copy() for v in em.vertices]; q.f = [tuple(f.vertices) for f in em.polygons]; q.t = [SKIN] * len(q.v)
    ev.to_mesh_clear(); bpy.data.objects.remove(o); bpy.data.meshes.remove(me)
    return q
def grad(f, P, e=0.0006):
    n = np.stack([f(P + np.eye(3)[a] * e) - f(P - np.eye(3)[a] * e) for a in range(3)], 1)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)

# the ear's section, from its lower edge over the front to the upper edge and back behind: (across -1..1, the side: 1 front, -1 back)
EAR_SEC = [(-1.0, 1), (-0.82, 1), (-0.45, 1), (0.0, 1), (0.42, 1), (0.66, 1), (0.84, 1), (0.96, 1), (1.0, -1), (0.72, -1), (0.2, -1), (-0.4, -1), (-0.85, -1)]
def ear(m):
    """A long elf ear: a leaf that stands out sideways, a little back and clearly up, curving up to its point. It has thickness, a
    rolled rim along its upper edge, a shallow bowl open to the front and a lobe below at the root (the earring's). Returns the part and its tip."""
    root = Vector(G(m * 0.054, 1.664, -0.010)); way = Vector((m * 0.86, 0.36, 0.36)).normalized(); L = 0.100
    upv = (UP - way * UP.dot(way)).normalized(); nrm = upv.cross(way); nrm = nrm if nrm.dot(FR) > 0 else -nrm
    ts = [0.0, 0.08, 0.16, 0.25, 0.35, 0.47, 0.6, 0.72, 0.83, 0.92, 1.0]
    top = lambda t: curve([(0.0, 0.019), (0.14, 0.0235), (0.4, 0.017), (0.75, 0.0075), (1.0, 0.0)], t)
    bot = lambda t: -curve([(0.0, 0.026), (0.13, 0.030), (0.3, 0.017), (0.6, 0.0075), (1.0, 0.0)], t)
    def fn(u, v):
        t = ts[round(v * (len(ts) - 1))]; w, side = EAR_SEC[round(u * len(EAR_SEC)) % len(EAR_SEC)]
        th = lerp(0.0048, 0.0016, t) * (1 - t ** 6); cup = 0.0075 * (1 - 0.55 * t) * sin(pi * min(1.0, 0.35 + t)) ** 0.5
        helix = 0.0042 * (1 - t) ** 0.6 * math.exp(-((w - 0.80) / 0.17) ** 2) + 0.0015 * (1 - t) * math.exp(-((w + 0.85) / 0.2) ** 2)
        off = cup * (w * w - 0.45) + side * th * math.sqrt(max(0.0, 1 - w * w)) + (helix if side > 0 else 0.0)
        return root + way * (L * t) + upv * (0.010 * t * t + (top(t) + bot(t)) / 2 + (top(t) - bot(t)) / 2 * w) + nrm * (off - 0.004 * t * t)
    def q(u, v):
        w, side = EAR_SEC[round(u * len(EAR_SEC)) % len(EAR_SEC)]; return (0, v, 1 - (0.5 * (1 - v) * max(0.0, 1 - (w / 0.7) ** 2) if side > 0 else 0.0))
    p = sheet(fn, len(EAR_SEC), 0, close_u=True, vs=[i / (len(ts) - 1) for i in range(len(ts))], tag=SKIN, q=q, out_from=root + way * (L * 0.4) - nrm * 0.001)
    # the earring: a fine gold wire from the ear's lower edge, a small blue drop
    hook = fn(0.0, 0.2) + UP * 0.003; wire = 0.020
    p.add(revolve([(0.0, 0.0011), (wire, 0.0011)], hook, -UP, 4, [GOLD] * 2).pad())
    drop = revolve([(0.0, 0.0012), (0.004, 0.0024), (0.011, 0.0046), (0.016, 0.0040), (0.020, 0.0016)], hook - UP * wire, -UP, 6, [EARRING] * 5, cap_end=True).pad()
    p.add(drop); p.q = [x if t == SKIN else FREE for x, t in zip(p.q, p.t)]
    return p, fn(0, 1)
def eyeball(m):
    """The eyeball's front: the iris as its own cap, the white round it. uv: across the opening (see the header)."""
    c = Vector((m * EYE_C[0], EYE_C[1], EYE_C[2])); g = (FR + X * (m * 0.02)).normalized(); e1 = g.cross(UP).normalized(); e2 = e1.cross(g)
    def cap(b0, b1, nv, tag, a_):
        def fn(u, v):
            be = lerp(b0, b1, v); ph = 2 * pi * u
            return c + (g * cos(be) + (e1 * cos(ph) + e2 * sin(ph)) * sin(be)) * EYE_R
        return sheet(fn, 12, nv, close_u=True, tag=tag, q=(0, 0, a_), out_from=c)
    p = cap(0.0, 0.38, 2, IRIS, 1.0).add(cap(0.38, 1.12, 3, WHITE, 0.8))
    front = c + g * EYE_R
    p.uv = [(0.5 + (v.x - front.x) / EYE_UV, 0.5 + (v.z - front.z) / EYE_UV) for v in p.v]
    return p, front

def build_head():
    f = head_field
    dirs, faces = ico(6, (0, -0.5, -0.1)); r = project(dirs, HC, f, rmax=0.26, steps=64)
    p = Part(); p.v = [Vector(HC) + Vector(dirs[i].tolist()) * float(r[i]) for i in range(len(dirs))]; p.t = [SKIN] * len(p.v); p.f = faces; outward(p, Vector(HC))
    def keep(P):   # fine where the face's features are
        front = np.clip((-P[:, 1] - 0.035) / 0.03, 0, 1) * np.clip((0.062 - np.abs(P[:, 0])) / 0.02, 0, 1) * np.clip((P[:, 2] - 1.572) / 0.015, 0, 1) * np.clip((1.705 - P[:, 2]) / 0.015, 0, 1)
        fine = np.maximum(np.exp(-(((np.abs(P[:, 0]) - EYE_X) / 0.024) ** 2 + ((P[:, 2] - EYE_Z) / 0.014) ** 2)), np.exp(-((P[:, 0] / 0.026) ** 2 + ((P[:, 2] - MOUTH_Z) / 0.013) ** 2)))
        return front * (0.5 + 0.5 * fine)
    p = decimated(p, HEAD_TRIS, keep)
    D = _unit(np.array([v[:] for v in p.v]) - np.array(HC)); r = project(D, HC, f, rmax=0.26, steps=64)   # the collapse moved them off it
    p.v = [Vector(HC) + Vector(D[i].tolist()) * float(r[i]) for i in range(len(p.v))]
    # the neck's lower edge: the faces in the cut's plane go, their points left on the neck stand on its rim
    low = [v.z < NECK_CUT + 1e-4 for v in p.v]; p.f = [fc for fc in p.f if not all(low[i] for i in fc)]
    used = sorted({i for fc in p.f for i in fc}); new = {i: k for k, i in enumerate(used)}
    p.v = [p.v[i] for i in used]; p.t = [SKIN] * len(used); p.f = [tuple(new[i] for i in fc) for fc in p.f]
    rim = [i for i, v in enumerate(p.v) if v.z < NECK_CUT + 1e-4]; mid = (0.0, 0.0195, NECK_CUT + 0.0005)
    out = _unit(np.array([(p.v[i].x - mid[0], p.v[i].y - mid[1], 0.0) for i in rim])); rr = project(out, mid, lambda q: field(PRIMS, q), rmax=0.1)
    for k, i in enumerate(rim): p.v[i] = Vector((mid[0] + out[k, 0] * rr[k], mid[1] + out[k, 1] * rr[k], NECK_CUT))
    P = np.array([v[:] for v in p.v]); N = grad(f, P)
    ao = np.clip(f(P + N * 0.012) / 0.012, 0.15, 1.0)
    p.q = [(0, 0, float(a)) for a in ao]; p.uv = [(0, 0)] * len(p.v)
    # the face, the jaw and the chin are all the head's: the blend to the neck runs only below the jaw's line (JAW_LINE: it falls
    # from the nape to the chin's underside) and behind the throat's front, so a turning head bends the neck, never the face
    def head_w(v):
        line = JAW_LINE[0] + JAW_LINE[1] * v.y
        return max(sstep(line - JAW_LINE[2], line, v.z), sstep(0.016, 0.030, -v.y) * sstep(1.535, 1.555, v.z))
    weigh(p, lambda v: {'head': head_w(v), 'chest': sstep(1.52, 1.485, v.z), 'neck': max(0.0, 1 - head_w(v) - sstep(1.52, 1.485, v.z))})
    assert not any('neck' in w for v, w in zip(p.v, p.b) if -v.y > 0.03 and v.z > 1.555)   # no neck in the jaw or the chin
    normals_ = [Vector(n.tolist()) for n in N]; marks = {}
    # the lips swell off the skin (the lower one fuller) and meet in the mouth's line; their normals are their own
    swell = lambda h: lambda u, v: 0.0004 + h * sin(pi * min(1.0, v) ** 0.75) ** 0.8 * (1 - (2 * u - 1) ** 4)
    lips = [mark(-0.0185, 0.0185, mouth_line, lip_top, 16, 4, LIP, lambda u, v: (0, 0, 0.3 + 0.7 * min(1.0, 2 * v)), swell(0.0022)),
            mark(-0.0160, 0.0160, mouth_line, lip_low, 14, 4, LIP, lambda u, v: (0, 0, 0.3 + 0.7 * min(1.0, 2 * v)), swell(0.0034))]
    lays = [(part, normals(part)) for part, _ in lips]
    for s_ in (1, -1):
        lays.append(mark(s_ * 0.0065, s_ * 0.0515, lambda x: brow_mid(x) - brow_half(x), lambda x: brow_mid(x) + brow_half(x), 10, 2, HAIR, (0, 0, 1)))
        lays.append(mark(s_ * (EYE_X - 0.0178), s_ * (EYE_X + 0.0184), lambda x, s_=s_: lash_mid(x, s_) - 0.0009, lambda x, s_=s_: lash_mid(x, s_) + 0.0011, 10, 1, HAIR, (0, 0, 0.7)))
    for part, ns in lays:
        part.pad(); rigid(part, 'head'); normals_ += ns; p.add(part)
    for m in (1, -1):
        e, tip = ear(m); eb, front = eyeball(m)
        for extra in (e, eb):
            extra.pad(); rigid(extra, 'head'); normals_ += normals(extra); p.add(extra)
        marks['eye' + ('L' if m > 0 else 'R')] = front; marks['ear' + ('L' if m > 0 else 'R')] = tip
    one = lambda d: (Vector(HC) + Vector(d).normalized() * float(project(np.array([Vector(d).normalized()[:]]), HC, f)[0]))
    marks['mouth'] = one(Vector(G(0, MOUTH_Z, 0.09)) - Vector(HC))
    return p, normals_, marks

# ================================================================ the hair: short, tousled and spiky, falling over the forehead
HAIR_THIN = (0.0075, 0.045)                   # how much thinner the hair is at the hairline, and how far above it that ends
def hairline(p): return (p[:, 2] - (1.676 - 0.70 * p[:, 1])) / 1.22                   # how far above the hairline over the ears and down the nape
def hair_field(p):
    b = lambda c, r, k, cut=False: ('ball', (c, r), k, cut)
    # a cap that follows the skull, a little fuller over the brow
    ps = [b(G(0, 1.692, -0.014), Gr(0.0730, 0.0925, 0.0965), 0.01), b(G(0.004, 1.738, 0.036), Gr(0.052, 0.040, 0.050), 0.03)]
    d = field(ps, p)
    face = sd_ball(p, G(0, 1.640, 0.088), Gr(0.066, 0.100, 0.070))                    # the face
    line = hairline(p)
    d = d + HAIR_THIN[0] * (1 - np.clip(line / HAIR_THIN[1], 0, 1)) ** 2             # cut close towards the ears and the nape: no shelf
    return -smin(-d, smin(face, line, 0.012), 0.012)
# The hairdo: a young man's tousled hair. Pointed locks in rings round the crown: each rises from under the ring before it, is a
# half-round across and tapers to a free point that flicks up and out. They are uneven: in width, in length, in the way they lean and
# hook, in how high they lie (some over their neighbours) and in their wave; thin strands lie over them and break the outline. The
# crown's ring starts in one point and turns: the whorl. The mesh follows the flow (rows along a lock). The `bangs` ring hangs past
# the hairline: over the forehead (parted left of the middle, down to just above the brows), a little over the temples and the nape.
# Angles: `th` from the crown, `ph` round it (0 the front, + the figure's left).
# rings: (from, to: shares of the way from the crown to the hair's end; locks; width: 1 the locks lie side by side, less: thin strands)
HAIRDO = dict(seed=5, crown=G(0.012, 1.0, -0.30), rings=((0.012, 0.52, 9, 1.0), (0.26, 0.80, 13, 1.0), (0.50, 1.0, 17, 1.0), (0.10, 0.62, 7, 0.38), (0.45, 0.98, 9, 0.34)), bangs=2,
              rows=9, across=(-1.0, -0.6, 0.0, 0.6, 1.0), lift=(0.0055, 0.0095), sink=0.004, top=0.0042, over_=0.0035,
              flick=(0.003, 0.014), back=0.10, lean=0.22, length=0.24, hook=0.8,   # the mess: a tip's lift off the head, how far it turns back up, a lock's lean, the lengths' spread, the tip's hook
              swirl=0.32, whorl=0.7, wave=0.009, wavelength=0.085, over=0.019, fringe=0.058, brow=1.6935, part=0.30, sweep=0.20,
              stand=0.0035, up_flat=0.3, up_flick=0.002, R=0.09)
def _unit(a): return a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-9)
def _ss(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def build_hairdo(cap, skin, up=False):
    """cap(dirs), skin(dirs): the hair cap's and the head's reach along directions from HC (the cap's 0 where there is no hair).
    up: only the last ring's locks at the front and the temples, laid flat on the skull (for under the hood)."""
    L = HAIRDO; rng = np.random.RandomState(L['seed']); R = L['R']
    c = _unit(np.array(L['crown'])); e1 = _unit(np.array(FR[:]) - c * c.dot(np.array(FR[:]))); e2 = np.cross(c, e1)
    def way(th, ph): return np.cos(th)[..., None] * c + np.sin(th)[..., None] * (np.cos(ph)[..., None] * e1 + np.sin(ph)[..., None] * e2)
    # where the hair ends, round the head: the hairline and how far past it, never into the brows
    PH = np.linspace(-pi, pi, 72, endpoint=False); TH = np.radians(np.arange(3.0, 150.0)); th_, ph_ = np.meshgrid(TH, PH)
    d = way(th_, ph_).reshape(-1, 3); rc = cap(d).reshape(th_.shape); rs = skin(d).reshape(th_.shape)
    line = TH[np.argmin(rc > rs + 0.0005, axis=1)]
    low = (HC[2] + d[:, 2].reshape(th_.shape) * np.maximum(rc, rs) < L['brow']) & (d[:, 1].reshape(th_.shape) < -0.3)
    lim = np.where(low.any(1), TH[np.argmax(low, axis=1)], 9.0)
    front = _ss(1.35, 0.75, np.abs(PH))
    end = np.minimum(line + (L['over'] + (L['fringe'] - L['over']) * front) / R, lim)
    end = sum(np.roll(end, k) for k in (-1, 0, 1)) / 3
    end_at = lambda ph: np.interp((ph + pi) % (2 * pi) - pi, np.append(PH, pi), np.append(end, end[0]))
    wave = lambda th, ph, at: L['wave'] / (R * np.maximum(np.sin(th), 0.4)) * np.sin(2 * pi * th * R / L['wavelength'] + 2.2 * np.sin(ph + 0.7) + 1.3 * np.sin(2 * ph) + at)
    X_ = np.array(L['across']); C = len(X_); NR = 6 if up else L['rows']; u = np.arange(NR + 1) / NR; prof = np.sqrt(1 - X_ ** 2)
    p = Part(); c0 = Vector(HC); bangs = L['bangs']
    for k, (s0, s1, N, wd) in enumerate(L['rings']):
        w = 0.6 + 0.8 * rng.rand(N); edge = np.cumsum(w) / w.sum() * 2 * pi; edge = edge - edge[-1] + (L['part'] if k == bangs else rng.rand() * 2 * pi)   # the bangs part at `part`
        for i in range(N):
            hi = edge[i]; lo = edge[i - 1] - (2 * pi if i == 0 else 0); mid = (lo + hi) / 2; half = (hi - lo) / 2 * wd
            midw = (mid - L['part'] + pi) % (2 * pi) - pi                                   # from the parting
            jit = rng.rand(10); thin = wd < 1
            if up and (k != bangs or abs((mid + pi) % (2 * pi) - pi) > 1.9): continue
            a0 = s0 + (0.06 * (jit[0] - 0.5) if k else 0.0); a1 = (1.0 - 0.2 * jit[1] ** 1.5) if up else (0.97 - L['length'] * jit[1] ** 1.5) if k == bangs else min(s1 + L['length'] * (jit[1] - 0.5), 0.9 if thin else 9.0)
            split = (0.36 + 0.2 * jit[2]) if up else 0.15 + 0.3 * jit[2]; t = np.clip((u - split) / (1 - split), 0, 1)
            wide = (1 - t ** 2) ** 0.7 if up else (1 - t) ** 0.8                              # a long taper: a spike (under the hood the bangs lie flat and full)
            th = float(end_at(mid)) * (a0 + (a1 - a0) * u) - (0.0 if up else L['back'] * jit[7] ** 2 * t ** 2)   # along the lock; the tip turns back up
            hook = L['hook'] * (2 * jit[3] - 1) * t ** 2 * half; lean = L['lean'] * (2 * jit[6] - 1) * u
            sweep = L['sweep'] * np.sign(midw) * math.exp(-(midw / 1.1) ** 2) * _ss(0.0, 1.0, u) if k == bangs else 0.0 * u
            base_ph = mid + half * X_[None, :] * wide[:, None] + hook[:, None]             # (rows, across)
            TH_ = np.broadcast_to(th[:, None], base_ph.shape)
            ph = base_ph + (L['whorl'] if k == 0 else L['swirl']) * TH_ + wave(TH_, base_ph, pi * jit[8]) + (lean + sweep)[:, None]
            dirs = way(TH_, ph).reshape(-1, 3); rsk = skin(dirs).reshape(base_ph.shape); rcp = cap(dirs).reshape(base_ph.shape)
            flat = L['up_flat'] if up else 1.0
            base = rsk + 0.0012 if up else np.maximum(rcp, rsk + L['stand'] * _ss(0.0, 0.5, u)[:, None])
            lift = (L['lift'][0] + (L['lift'][1] - L['lift'][0]) * jit[4]) * flat * (0.6 if thin else 1.0)
            flick = L['up_flick'] if up else (L['flick'][0] + (L['flick'][1] - L['flick'][0]) * jit[5] ** 1.5) * (1.25 if k == 0 or thin else 1.0)
            # (the crown's locks start on top of the cap, in one point: sunk under it like the others' roots they left the dark cap bare, a patch on the crown)
            lay = ((0.0008 + L['top'] * _ss(0.0, 0.3, u)) if k == 0 else (-L['sink'] + (L['sink'] + L['top']) * _ss(0.0, 0.7, u))) * (flat if up else 1.0)
            if not up: lay = lay + ((0.003 if thin else L['over_'] * jit[9]) * _ss(0.1, 0.5, u))          # some lie over their neighbours, the strands over all
            rise = _ss(0.12 if k == 0 else 0.3, 0.5 if k == 0 else 0.8, u) * (1 - 0.7 * _ss(split, 1.0, u))
            r = base + lay[:, None] + lift * rise[:, None] * prof[None, :] + (flick * t ** 2)[:, None]
            o = len(p.v); P = dirs.reshape(NR + 1, C, 3) * r[:, :, None]
            for j in range(NR):
                for x in range(C): p.v.append(c0 + Vector(P[j, x].tolist())); p.q.append((0, j / NR, (0.45 + 0.55 * prof[x]) * (1.0 if k == 0 else 0.75 + 0.25 * float(_ss(0.0, 0.4, u[j])))))   # info: along, openness
            p.v.append(c0 + Vector(P[NR, C // 2].tolist())); p.q.append((0, 1, 1)); tip = o + NR * C
            for j in range(NR - 1):
                for x in range(C - 1): p.f.append((o + j * C + x, o + j * C + x + 1, o + (j + 1) * C + x + 1, o + (j + 1) * C + x))
            for x in range(C - 1): p.f.append((o + (NR - 1) * C + x, o + (NR - 1) * C + x + 1, tip))
    p.t = [HAIR] * len(p.v)
    out = []                                                                                # every lock faces away from the head
    for f in p.f:
        m = sum((p.v[i] for i in f), Vector((0, 0, 0))) / len(f)
        out.append(f if _face_n(p, f).dot(m - c0) > 0 else tuple(reversed(f)))
    p.f = out
    return p
def build_hair():
    f = head_field; cap = lambda d: project(d, HC, hair_field, rmax=0.26, steps=64); skin = lambda d: project(d, HC, f, rmax=0.26, steps=64)
    hd, hf = ico(4, (0, 0.1, 0.25)); rh = cap(hd); rs = skin(hd)
    keep = rh > rs + 0.0005; rr = np.where(rh > 0, rh, np.maximum(rs - 0.004, 0.0))
    h = Part(); used = {}
    for fc in hf:
        if any(keep[i] for i in fc):
            for i in fc:
                if i not in used: used[i] = len(h.v); h.v.append(Vector(HC) + Vector(hd[i].tolist()) * float(rr[i])); h.t.append(HAIR)
            h.f.append(tuple(used[i] for i in fc))
    outward(h, Vector(HC)); h.q = [(0, 0, 0.5)] * len(h.v)   # (the cap shows between the tousled locks: a shade, not a dark patch)
    h.add(build_hairdo(cap, skin)); rigid(h, 'head')
    return h, rigid(build_hairdo(cap, skin, up=True), 'head')

# ================================================================ the file
HEAD_TRIS = 5900
bpy.ops.wm.read_factory_settings(use_empty=True)
coll = setup_scene()
exec(open(os.path.join(HERE, '..', 'load-rig.py')).read(), {'RIG_JSON': RIG_FILE, '__name__': 'rig'})
head, head_normals, marks = build_head()
hair, hair_up = build_hair()
PARTS = {'body': build_body(), 'head': head, 'hair': hair, 'hairUp': hair_up}
for name, part in PARTS.items():
    o = make_object(name, part, coll, uv=True if name == 'head' else None, sharp_deg=180, scale=TAG, viewcol=VIEW)
    if name == 'head': o.data.normals_split_custom_set_from_vertices([tuple(n) for n in head_normals])   # the field's own normals: smooth over the split tags
bpy.context.preferences.filepaths.save_version = 0   # no body.blend1 beside it
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ASSETS, 'body.blend'))

# ---------------------------------------------------------------- the self-check
g = lambda v: [round(v.x, 4), round(v.z, 4), round(-v.y, 4)]   # game axes
print('ranger body:', {k: (len(p.v), sum(len(f) - 2 for f in p.f)) for k, p in PARTS.items()}, '(points, triangles)')
print('FACE (game axes): eyeL', g(marks['eyeL']), 'mouth', g(marks['mouth']), 'ear tip L', g(marks['earL']))
for k, p in PARTS.items(): print(' ', k, 'y', round(min(v.z for v in p.v), 3), round(max(v.z for v in p.v), 3), 'x', round(min(v.x for v in p.v), 3), round(max(v.x for v in p.v), 3))
lo = min(v.z for v in PARTS['body'].v); top = max(v.z for v in PARTS['hair'].v)
assert -0.01 <= lo <= 0.02, lo
assert 1.785 <= top <= 1.815, top
assert max(v.z for v in PARTS['hairUp'].v) < top - 0.005
assert abs(marks['earL'].x) > 0.125 and marks['earL'].z > 1.70   # the ear's tip: well outside the head, above its root
SLOTS = {b['name'] for b in RIG_BONES[RIG_BONES.index(next(b for b in RIG_BONES if b['name'] == 'bowGrip')):]}
for k, p in PARTS.items():
    for w in p.b:
        assert w and abs(sum(w.values()) - 1) < 1e-6 and not (set(w) & SLOTS) and all(n in BONE for n in w), (k, w)
# the fingers at the bow hand's curl close round the grip: nearest to it within a finger's thickness, none through it
c_, s_ = cos(1.35), sin(1.35); near = []
for k in range(4):
    P = [Vector(q) for q in finger_joints(k)]; best = 9
    for i in range(41):
        q = spline(P, i / 40); rx, ry = q.x - KN, q.y; x, y = KN + rx * c_ - ry * s_, ry * c_ + rx * s_
        best = min(best, math.hypot(x - GRIP[0], y - GRIP[1]) - FINGERS[k][2])
    near.append(round(best, 4))
print('fingers round the grip (gap to a rod of', GRIP_R, '):', [round(b - GRIP_R, 4) for b in near])
assert all(-0.004 <= b - GRIP_R <= 0.012 for b in near[:3]), near
