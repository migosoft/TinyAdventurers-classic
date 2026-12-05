# The Blender source of the Elven Ranger's clothes (#486), six parts over the body of body.py: `cloth` (the green tunic, the dark
# pointed front panel and the two embroidered side panels under the belt), `leather` (the belt with its gem buckle and pouches, the
# chest strap with its gem pendant, the bracers, the tall boots, the shin guards with a gem and a feather fringe each), `mantle`
# (the short shoulder mantle of feathers, a round clasp on each shoulder), `cloak` (to the ankles, behind the arms), `hood` (worn up:
# close on the skull, the ears through small holes in its sides) and `hoodDown` (folded back on the nape and the mantle). Run headless:
#   ~/opt/blender-5.2.5-linux-x64/blender --background --python client/scripts/blender/ranger/clothes.py
# It writes client/assets-src/ranger/clothes.blend; then export:
#   ~/opt/blender-5.2.5-linux-x64/blender --background client/assets-src/ranger/clothes.blend --python client/scripts/blender/export-skin.py -- client/assets-src/ranger/clothes.json
# The body's measures, the head's field, the ears and the material ids are body.py's own (its text up to its file section is run here).
# Contract (the paint reads only this and uv): info R = material id * 0.18; G = the ornament mask (1 where a vine may run on leather,
# where knotwork may run on the tunic and the panels); B = along a piece 0..1 (cloak collar to hem, hood rim to back, a feather root
# to tip, a panel belt to hem); A = openness (1 free, lower in folds, 0 on linings). uv on every part, in metres: u along the strip or
# round the body, v across or down it (each piece says which below).
import bpy, bmesh, math, os, json
import numpy as np
from mathutils import Vector
HERE = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE, 'body.py')).read().split('# ================================================================ the file')[0])   # body.py's measures and shapes, not its build
CAPE_COLS, CAPE_ROWS = 5, 4

def thicken(p, thick, inner=None, inner_q=lambda q: (0, q[1], 0), where=None):
    """The sheet p gets an inner face `thick` inside (tag `inner`, a lining's info) and the rim between them (fig.py's `sheet` does the same
    on a whole grid). where(face) -> it gets an inner face (the others, never seen from inside, stay one sheet)."""
    p.pad(); n = normals(p); m = len(p.v)
    p.v += [p.v[i] - n[i] * thick for i in range(m)]; p.t += [p.t[i] if inner is None else inner for i in range(m)]
    p.q += [inner_q(p.q[i]) for i in range(m)]; p.uv += p.uv[:m]; p.b += p.b[:m]
    edges = set()
    for f in p.f:
        for a, b in zip(f, f[1:] + f[:1]): edges.add((a, b))
    kept = [f for f in p.f if where is None or where(f)]; mine = {e for f in kept for e in zip(f, f[1:] + f[:1])}
    rim = [(b, a, a + m, b + m) for (a, b) in edges if (b, a) not in edges and (a, b) in mine]
    p.f += [tuple(i + m for i in reversed(f)) for f in kept] + rim
    if where is not None:                                                                         # the inner points no face uses go
        used = sorted({i for f in p.f for i in f}); new = {i: k for k, i in enumerate(used)}
        for name in ('v', 't', 'q', 'uv', 'b'): setattr(p, name, [getattr(p, name)[i] for i in used])
        p.f = [tuple(new[i] for i in f) for f in p.f]
    return p
def metric(p, fn):
    """uv in metres: fn(u, v, point) of the sheet's own 0..1 uv."""
    p.uv = [fn(u, v, P) for (u, v), P in zip(p.uv, p.v)]; return p
def deg_us(degs): return [(d + 180.0) / 360.0 for d in degs]     # angles from the front (+ the figure's left) as `around`'s u
def out_n(th, z):
    """The trunk's outward way at (th, z), level."""
    return (trunk_pt(th, z, 0.05) - trunk_pt(th, z, 0.0)).normalized()
def boxy(c, ax, ay, az, tag, p=3.5, nu=10, nv=6, q=FREE):
    """A rounded box: half axes ax, ay, az (Vectors) about c."""
    def fn(u, v):
        al = 2 * pi * u; be = pi * (v - 0.5); e = 2.0 / p
        return c + (ax * spow(cos(al), e) + ay * spow(sin(al), e)) * spow(cos(be), e) + az * spow(sin(be), e)
    return sheet(fn, nu, nv, close_u=True, tag=tag, q=q, out_from=c)
def gem(pos, n, r, frame=GOLD, seg=8):
    """A gem in a metal bezel on a surface: the frame's ring, the cut stone proud of it."""
    p = revolve([(-0.002, r * 1.42), (r * 0.30, r * 1.38), (r * 0.42, r * 1.05)], pos, n, 12, [frame] * 3).pad()
    s = revolve([(r * 0.25, r * 1.02), (r * 0.62, r * 0.78), (r * 0.85, r * 0.36)], pos, n, seg, [GEM] * 3, cap_end=True).pad()
    p.add(s); p.q = [FREE] * len(p.v); return p
def feather(centre, normal, L, W, tag, lift=0.0, rows=(0.0, 0.14, 0.45, 0.8, 0.93, 1.0), thick=0.003):
    """A feather as geometry: centre(s), normal(s) along it (s 0 root .. 1 tip), L long, W wide; a leaf with a keel along its shaft,
    its tip lifted `lift` off the surface. info B root to tip; uv: u across, v along (m)."""
    wid = lambda s: W / 2 * curve([(0.0, 0.25), (0.14, 0.85), (0.45, 1.0), (0.8, 0.86), (0.93, 0.5), (1.0, 0.0)], s, smooth=False)
    def fn(u, v):
        w = 2 * u - 1; c = centre(v); n = normal(v); t = (centre(min(1.0, v + 0.05)) - centre(max(0.0, v - 0.05))).normalized(); side = t.cross(n).normalized()
        return c + n * (lift * v * v + 0.11 * W * (1 - w * w) * (1 - 0.6 * v)) + side * (w * wid(v))
    p = sheet(fn, 4, 0, vs=list(rows), tag=tag, q=lambda u, v: (0, v, 0.55 + 0.45 * (1 - abs(2 * u - 1)) * min(1.0, 3 * v + 0.4)), out_from=centre(0.5) - normal(0.5) * 0.05)
    metric(p, lambda u, v, P: ((2 * u - 1) * wid(v), v * L))
    return thicken(p, thick, inner_q=lambda q: (0, q[1], 0.35))

# ================================================================ cloth: the tunic and its panels
OFF_TUNIC = 0.008
KNOT = (17.0, 30.0)                            # the tunic's knotwork bands: between which angles from the front, on either side
def build_cloth():
    out = Part(); R_U = 0.15                   # the trunk's rough radius: uv u = the angle from the front * R_U (m), v = the height (m)
    # the tunic: a sleeveless shell on the trunk from under the belt to the neck; two knotwork bands down the chest
    zs = [0.995, 1.03, 1.065, 1.10, 1.14, 1.19, 1.24, 1.29, 1.34, 1.38, 1.42, 1.445, 1.468, 1.483, 1.50, 1.517]
    ths = [-180, -158, -135, -112, -90, -70, -50, -33, -KNOT[1], -KNOT[0], -14, -7, 0, 7, 14, KNOT[0], KNOT[1], 33, 50, 70, 90, 112, 135, 158]
    def tunic(u, v): return trunk_pt(around(u), zs[round(v * (len(zs) - 1))], OFF_TUNIC)
    def tq(u, v):
        a = abs(math.degrees(around(u))); z = zs[round(v * (len(zs) - 1))]
        return (1.0 if KNOT[0] - 0.1 <= a <= KNOT[1] + 0.1 and 1.09 <= z <= 1.43 else 0.0, 1 - v, 1.0)
    t = sheet(tunic, 0, 0, close_u=True, us=deg_us(ths), vs=[i / (len(zs) - 1) for i in range(len(zs))], tag=TUNIC, q=tq, out_from=Vector((0, 0, 1.2)))
    out.add(weigh(metric(t, lambda u, v, P: (around(u) * R_U, P.z)), w_trunk))
    lining = lambda q: (0, q[1], 0)
    # the front panel: dark, hanging from under the belt to a point over the knees; an ornament border along its edges
    def front(u, v):
        s = 2 * u - 1; hem = 0.605 + 0.085 * abs(s) ** 1.2; z = lerp(1.03, hem, v); x = s * lerp(0.050, 0.064, sstep(0.0, 0.8, v))
        rf = curve(_TR[1], max(z, 0.92)); f = curve([(0.60, 0.122), (0.86, 0.116), (0.93, rf + 0.027), (1.03, rf + 0.021)], z) - 0.6 * x * x
        return Vector((x, -f - 0.004 * sstep(0.2, 1.0, v) * sin(2 * pi * 1.5 * u + 0.5), z))
    us = [0.0, 0.14, 0.32, 0.5, 0.68, 0.86, 1.0]; vs = vrows(10, 0.86)
    fp = sheet(front, 0, 0, us=us, vs=vs, tag=DARKCLOTH, q=lambda u, v: (1.0 if (u < 0.15 or u > 0.85 or v > 0.85) and v > 0.08 else 0.0, v, 1.0), out_from=Vector((0, 0, 0.8)))
    metric(fp, lambda u, v, P: (P.x, P.z)); thicken(fp, 0.005, inner_q=lining)
    out.add(weigh(fp, lambda p: {'hips': 1 - sstep(1.0, 0.9, p.z), 'skirtF': sstep(1.0, 0.9, p.z)}))
    # the side panels: green, embroidered, from the front panel's edge round the hip to the back; long in front, shorter behind
    for m in (1, -1):
        L = 'L' if m > 0 else 'R'
        def hem_of(u): return curve([(0.0, 0.555), (0.16, 0.575), (0.34, 0.66), (0.6, 0.70), (1.0, 0.715)], u) + 0.008 * noise(u * 6, 7 + m)
        def side(u, v, m=m):
            th = lerp(rad(19), rad(167), u); z = lerp(1.03, hem_of(u), v); t = clamp((0.95 - z) / 0.4)
            rx, rf, rb = (curve(_TR[k], max(z, 0.93)) for k in range(3)); off = curve([(0.93, 0.019), (0.99, 0.016), (1.03, 0.012)], z)
            g = sstep(0.15, 0.9, v); fold = g * (0.006 * sin(7 * th + 0.8) + 0.004 * sin(12 * th + 2.0)); c = cos(th); e = 2.0 / 2.3
            Rx = rx + off + 0.012 * t + fold; Ry = (rf + off + 0.006 * t if c > 0 else rb + off + 0.016 * t) + fold
            return Vector((m * Rx * spow(sin(th), e), -Ry * spow(c, e), z))
        us = [0.0, 0.05, 0.12, 0.2, 0.29, 0.38, 0.47, 0.56, 0.65, 0.74, 0.83, 0.91, 0.96, 1.0]; vs = vrows(9, 0.06, 0.94)
        sp = sheet(side, 0, 0, us=us, vs=vs, tag=TUNIC, q=lambda u, v: (1.0 if 0.04 < u < 0.97 and 0.05 < v < 0.95 else 0.0, v, 1.0), out_from=Vector((0, 0, 0.8)))
        metric(sp, lambda u, v, P: (lerp(rad(19), rad(167), u) * 0.165, P.z)); thicken(sp, 0.005, inner_q=lining)
        def w_side(p, m=m, L=L):
            a = math.degrees(math.atan2(m * p.x, -p.y)); low = sstep(1.0, 0.9, p.z); wf = sstep(60, 20, a) * 0.45; wb = sstep(105, 160, a) * 0.75
            return {'hips': 1 - low, 'skirtF': low * wf, 'skirtB': low * wb, 'thigh' + L: low * (1 - wf - wb)}
        out.add(weigh(sp, w_side))
    return out

# ================================================================ leather: belt, strap, bracers, boots, shin guards
STRAP = (1.326, 1.46)                          # the chest strap's line: its height at the middle, how much it rises per metre to the figure's right
def strap_z(th, off):
    lo, hi = 1.0, 1.528
    for _ in range(40):
        z = (lo + hi) / 2
        if z - STRAP[0] + STRAP[1] * trunk_pt(th, z, off).x < 0: lo = z
        else: hi = z
    return (lo + hi) / 2
def build_leather():
    out = Part(); R_U = 0.16
    # the belt: wide, its edges turned in a little; the vine's band between them
    def belt(u, v):
        z = lerp(1.008, 1.074, v); e = min(v, 1 - v); return trunk_pt(around(u), z, 0.017 if e > 0.1 else 0.004)
    b = sheet(belt, 28, 0, close_u=True, vs=[0.0, 0.12, 0.5, 0.88, 1.0], tag=LEATHER, q=lambda u, v: (1.0 if 0.1 < v < 0.9 else 0.0, u, 1.0 if 0.1 < v < 0.9 else 0.6), out_from=Vector((0, 0, 1.04)))
    metric(b, lambda u, v, P: (around(u) * R_U, P.z - 1.008))
    out.add(weigh(b, w_trunk))
    # the buckle: an old-gold plate with a green gem, in front
    c = trunk_pt(0.0, 1.041, 0.019)
    out.add(rigid(gem(c, FR, 0.021), 'hips'))
    plate = boxy(c + BK * 0.002, X * 0.043, UP * 0.036, FR * 0.006, GOLD, p=5, nu=12, nv=4); out.add(rigid(plate, 'hips'))
    # two pouches hung on the belt: at the left hip and at the right in front; a flap and a stud each
    for th, wd in ((rad(62), 0.036), (rad(-48), 0.030)):
        n = out_n(th, 1.0); side = UP.cross(n).normalized(); c = trunk_pt(th, 0.985, 0.036)
        po = boxy(c, side * wd, n * 0.024, UP * 0.045, LEATHER, p=4); po.q = [(0, 0, 0.9)] * len(po.v)
        flap = boxy(c + UP * 0.022 + n * 0.004, side * (wd + 0.003), n * 0.024, UP * 0.026, BOOT, p=4, nv=4)
        stud = rivet(c + n * 0.028 + UP * 0.004, n, r=0.006, tag=GOLD).pad()
        for x in (po, flap, stud): out.add(rigid(x, 'hips'))
    # the chest strap: from over the right shoulder down to the left hip and up the back again; the vine's band along its middle
    OFF = 0.014; N = 36; HALF = 0.018
    line = [trunk_pt(around(i / N), strap_z(around(i / N), OFF), OFF) for i in range(N)]
    def strap(u, v):
        i = round(u * N) % N; th = around(i / N); a, b_ = line[(i - 1) % N], line[(i + 1) % N]; d = b_ - a
        steep = abs(d.z) / max(1e-6, math.hypot(d.x, d.y)); dz = HALF * math.sqrt(1 + min(steep, 3.0) ** 2) * (2 * v - 1)
        z = min(1.53, line[i].z + dz); return trunk_pt(th, z, OFF + 0.004 if 0.1 < v < 0.9 else 0.005)
    s = sheet(strap, N, 0, close_u=True, vs=[0.0, 0.14, 0.5, 0.86, 1.0], tag=LEATHER, q=lambda u, v: (1.0 if 0.1 < v < 0.9 else 0.0, u, 1.0 if 0.1 < v < 0.9 else 0.6), out_from=Vector((0, 0, 1.3)))
    lens = [0.0]
    for i in range(N): lens.append(lens[-1] + (line[(i + 1) % N] - line[i]).length)
    metric(s, lambda u, v, P: (lens[round(u * N) % N], (v - 0.5) * 2 * HALF))
    def w_strap(p):
        w = w_trunk(p); w['chest'] = w.get('chest', 0) + w.pop('neck', 0); return w
    out.add(weigh(s, w_strap))
    # the pendant: a green gem in old gold on the strap, over the breastbone
    z0 = strap_z(0.0, OFF); out.add(rigid(gem(trunk_pt(0.0, z0, OFF + 0.009), (FR + UP * 0.25).normalized(), 0.017), 'chest'))
    for m in (1, -1):
        L = 'L' if m > 0 else 'R'; S, a, o = arm(m); cx = m * HIP_X
        # the bracer: stiff leather on the forearm, a point up the outside of the elbow, a turned edge at the wrist
        d0, d1 = ELBOW + 0.035, WRIST - 0.02
        def bracer(u, v, m=m):
            phi = 2 * pi * u - pi; pt = 0.04 * max(0.0, cos(phi)) ** 3; d = lerp(d0 - pt, d1, v)
            return arm_ring(m, d, phi, 0.0115 + 0.004 * (1 - sstep(0.0, 0.2, v)) + (0.0025 if v > 0.9 else 0.0))
        br = sheet(bracer, 12, 0, close_u=True, vs=[0.0, 0.1, 0.3, 0.5, 0.7, 0.9, 1.0], tag=LEATHER, q=lambda u, v: (1.0 if 0.08 < v < 0.92 else 0.0, v, 1.0), out_from=S + a * 0.42)
        metric(br, lambda u, v, P: ((2 * pi * u - pi) * 0.045, lerp(d0, d1, v))); thicken(br, 0.005, inner_q=lambda q: (0, q[1], 0))
        out.add(rigid(br, 'foreArm' + L))
        # the boot's shaft: tall, to under the knee, a turned cuff at its top
        zb = [(0.05, 0.006), (0.09, 0.007), (0.14, 0.007), (0.22, 0.008), (0.30, 0.008), (0.37, 0.008), (0.425, 0.009), (0.445, 0.014), (0.462, 0.015), (0.470, 0.008), (0.466, 0.001)]
        def shaft(u, v, m=m): z, off = zb[round(v * (len(zb) - 1))]; return leg_pt(m, z, 2 * pi * u, off)
        sh = sheet(shaft, 12, 0, close_u=True, vs=[i / (len(zb) - 1) for i in range(len(zb))], tag=BOOT, q=lambda u, v: (0, v, 1.0 if v < 0.65 else 0.8), out_from=Vector((cx, 0, 0.3)))
        out.add(weigh(metric(sh, lambda u, v, P: (2 * pi * u * 0.045, P.z)), w_leg(m)))
        # the shin guard: a leather shield on the front of the shin, a point up over the knee's foot and a longer one down the shin
        HALFW = rad(104)
        def top_of(psi): return 0.452 + 0.036 * max(0.0, cos(psi * 0.9)) ** 2
        def low_of(psi): return 0.235 + 0.155 * (abs(psi) / HALFW) ** 1.15
        def guard(u, v, m=m):
            psi = lerp(-HALFW, HALFW, u); z = lerp(top_of(psi), low_of(psi), v)
            return leg_pt(m, z, psi, 0.017 + 0.005 * max(0.0, cos(psi * 1.6)) - (0.014 if min(u, 1 - u) < 0.03 or v > 0.97 or v < 0.03 else 0.0))
        us = [0.0, 0.06, 0.16, 0.28, 0.4, 0.5, 0.6, 0.72, 0.84, 0.94, 1.0]
        gd = sheet(guard, 0, 0, us=us, vs=[0.0, 0.07, 0.25, 0.45, 0.65, 0.82, 0.94, 1.0], tag=LEATHER, q=lambda u, v: (1.0 if 0.05 < u < 0.95 and 0.06 < v < 0.95 else 0.0, v, 1.0), out_from=Vector((cx, 0, 0.35)))
        metric(gd, lambda u, v, P: (lerp(-HALFW, HALFW, u) * 0.06, P.z))
        out.add(rigid(gd, 'shin' + L))
        out.add(rigid(gem(leg_pt(m, 0.405, 0.0, 0.024), FR, 0.0125), 'shin' + L))
        # the feather fringe round the boot's top: short feathers hanging from under the cuff, round the sides and the back
        for k in range(8):
            psi = rad(62 + k * 33.7) * (1 if m > 0 else -1) + 0.07 * noise(k * 1.7, 3 + m); Lf = 0.085 + 0.02 * noise(k * 2.3, 5 + m)
            root = leg_pt(m, 0.448, psi, 0.010); n = (leg_pt(m, 0.44, psi, 0.05) - leg_pt(m, 0.44, psi, 0.0)).normalized()
            way = (-UP + n * (0.30 + 0.12 * noise(k * 3.1, 8 + m))).normalized(); nn = (n + UP * 0.3).normalized()
            f = feather(lambda s, root=root, way=way, Lf=Lf: root + way * (Lf * s), lambda s, nn=nn: nn, Lf, 0.036, FEATHER_GREEN if k % 4 == 1 else FEATHER_DARK, lift=0.006)
            out.add(rigid(f, 'shin' + L))
    return out

# ================================================================ the mantle: feathers on the shoulders
# The surface the feathers lie on, round the shoulders: rows from the neck (v 0) out over the shoulder and down the upper arm (v 1):
# (half width, height, to the front, to the back), about 5 cm apart along the shoulder's line; it clears the trunk and the arms.
MH = [(0.070, 1.527, 0.060, 0.072), (0.115, 1.512, 0.082, 0.092), (0.165, 1.498, 0.100, 0.108), (0.215, 1.478, 0.114, 0.120), (0.252, 1.440, 0.124, 0.128),
      (0.283, 1.395, 0.130, 0.134), (0.318, 1.340, 0.134, 0.138), (0.350, 1.295, 0.136, 0.140), (0.384, 1.250, 0.138, 0.142)]
_MH = [[(i / (len(MH) - 1), r[k]) for i, r in enumerate(MH)] for k in range(4)]
def hull(th, v, off=0.0):
    X_, z, F, B = (curve(_MH[k], clamp(v)) for k in range(4)); c = cos(th); s = sin(th); e = 2.0 / 2.3
    p = Vector((X_ * spow(s, e), -(F if c > 0 else B) * spow(c, e), z))
    return p + hull_n(th, v) * off if off else p
def hull_n(th, v):
    a = hull(th + 0.04, v) - hull(th - 0.04, v); b = hull(th, min(1.0, v + 0.04)) - hull(th, max(0.0, v - 0.04)); n = a.cross(b).normalized()
    return n if n.dot(hull(th, v) - Vector((0, 0, 1.3))) > 0 else -n
def mantle_end(th): return 0.60 + 0.20 * sin(th) ** 2        # how far down the surface the feathers' tips reach: further on the shoulders
# the rows, the lowest first: (root, tip as a share of mantle_end, how many round, width, how far off the surface, every n-th green)
MANTLE_ROWS = [(None, 1.0, 16, 0.074, 0.004, 0), (0.20, 0.74, 13, 0.066, 0.010, 3), (0.05, 0.42, 9, 0.060, 0.015, 1)]
def w_mantle(p):
    L = 'L' if p.x > 0 else 'R'; x = abs(p.x); wa = 0.3 * sstep(0.24, 0.34, x); wc = 0.6 * sstep(0.08, 0.2, x) * (1 - wa)
    return {'chest': 1 - wa - wc, 'collar' + L: wc, 'upperArm' + L: wa}
def build_mantle():
    out = Part()
    # the bed under the feathers: what shows between them
    def bed(u, v): th = around(u); return hull(th, v * (mantle_end(th) - 0.12), -0.002)
    b = sheet(bed, 24, 4, close_u=True, tag=FEATHER_DARK, q=lambda u, v: (0, v, 0.45), out_from=Vector((0, 0, 1.3)))
    out.add(metric(b, lambda u, v, P: (around(u) * 0.2, v * 0.2)))
    for k, (root, tip, n, W, off, green) in enumerate(MANTLE_ROWS):
        for i in range(n):
            th = around((i + 0.5 * (k % 2) + 0.25 * noise(i * 1.9, 20 + k)) / n); end = mantle_end(th)
            v1 = end * tip * (1 + 0.06 * noise(i * 2.7, 30 + k)); v0 = max(0.0, v1 - 0.42) if root is None else root
            sway = 0.10 * noise(i * 3.3, 40 + k); lift = (0.010 + 0.016 * sin(th) ** 2 + 0.006 * noise(i * 4.1, 50 + k)) * (0.3 if k == 2 else 1.0)
            centre = lambda s, th=th, v0=v0, v1=v1, sway=sway, off=off: hull(th + sway * s * s, lerp(v0, v1, s), off)
            normal = lambda s, th=th, v0=v0, v1=v1: hull_n(th, lerp(v0, v1, s))
            tag = FEATHER_GREEN if green and i % green == 0 else FEATHER_DARK
            out.add(feather(centre, normal, (centre(1) - centre(0)).length, W, tag, lift=lift))
    # a round clasp on each shoulder, in front: an old-gold ring round a dark boss
    for m in (1, -1):
        th = m * rad(37); n = hull_n(th, 0.34); c = hull(th, 0.34, 0.017); r = 0.027
        cl = revolve([(-0.012, r), (0.002, r), (0.006, r * 0.86), (0.006, r * 0.62)], c, n, 14, [GOLD] * 4).pad(); cl.add(_dome(c + n * 0.004, n, r * 0.62, r * 0.42, METAL, 10).pad())
        cl.q = [FREE] * len(cl.v); out.add(cl)
    return weigh(out, w_mantle)

# ================================================================ the cloak: long, to the ankles, behind the arms
CLOAK_TOP = 1.475
def cloak_y(z): return curve([(0.1, 0.192), (0.5, 0.178), (0.9, 0.166), (1.0, 0.150), (1.3, 0.124), (CLOAK_TOP, 0.100)], z)     # its middle, behind the body
def cloak_w(z): return curve([(0.1, 0.36), (0.5, 0.31), (1.0, 0.26), (1.3, 0.215), (CLOAK_TOP, 0.17)], z)                         # its half width
def cloak_bow(z): return curve([(0.1, 0.07), (0.5, 0.055), (1.0, 0.045), (1.3, 0.05), (CLOAK_TOP, 0.06)], z)                    # how far its edges come forward
def cloak_hem(u):
    # only slightly uneven: a soft wave and three soft notches
    return 0.095 + 0.014 * noise(u * 5, 3) + sum(0.05 * math.exp(-((u - c) / 0.03) ** 2) for c in (0.19, 0.56, 0.83))
def cloak_fold(u, v):
    g = sstep(0.06, 0.6, v); return g * (0.016 * sin(2 * pi * 3.5 * u + 0.6) + 0.009 * sin(2 * pi * 5.5 * u + 2.0)), g
def w_cloak(p):
    s = clamp(p.x / cloak_w(p.z), -1.0, 1.0); c = (1 - s) * (CAPE_COLS - 1) / 2; c0 = min(CAPE_COLS - 2, int(c)); f = c - c0
    zr = [BONE['cape2%d' % r].z for r in range(CAPE_ROWS)]; rows = {}; rest = 1.0
    for r in range(CAPE_ROWS - 1, 0, -1):
        x = rest * sstep(zr[r] + 0.06, zr[r] - 0.06, p.z); rows[r] = x; rest -= x
    h = sstep(1.36, 1.44, p.z); rows[0] = rest * (1 - h); w = {'chest': rest * h}
    for r, x in rows.items():
        w['cape%d%d' % (c0, r)] = x * (1 - f); w['cape%d%d' % (c0 + 1, r)] = x * f
    return w
DRAPE = {}      # per piece: the drape's displacement numbers, printed with the build
def body_object():
    """The body of body.blend, appended for the drape's collider; build_cloak removes it again."""
    with bpy.data.libraries.load(os.path.join(ASSETS, 'body.blend')) as (src, dst): dst.objects = ['body']
    o = dst.objects[0]; bpy.context.scene.collection.objects.link(o); return o
def build_cloak(leather):
    def fn0(u, v):
        s = 2 * u - 1; z = lerp(CLOAK_TOP, cloak_hem(u), v); f, g = cloak_fold(u, v)
        return Vector((s * cloak_w(z) * (1 - 0.04 * g), cloak_y(z) - cloak_bow(z) * abs(s) ** 2.2 + f, z))
    DRAPE['cloak'] = {}
    body = body_object()
    fn = draped(fn0, 32, 30, [body, leather], lambda u, v: v < 0.04, report=DRAPE['cloak'])
    me = body.data; bpy.data.objects.remove(body); bpy.data.meshes.remove(me)   # the collar held, the body and the belt under it
    def q(u, v):
        f, g = cloak_fold(u, v); return (0, v, 1 - 0.45 * g * clamp(0.5 - f / 0.05))
    p = sheet(fn, 24, 0, vs=vrows(19, 0.03, 0.97), tag=CLOAK, q=q, out_from=Vector((0, 0, 0.8)))
    metric(p, lambda u, v, P: ((2 * u - 1) * 0.3, CLOAK_TOP - P.z)); thicken(p, 0.006, inner=LINING, inner_q=lambda q: (0, q[1], 0))
    return weigh(p, w_cloak)

# ================================================================ the hood, worn up
# Soft cloth close on the skull: the head's own surface HOOD_OFF outside it, joined softly to what hangs from the temples and the
# back of the skull down to the shoulders and spreads there on the mantle; a modest point at the back of the crown. The face's
# opening: what lies in front of HOOD_RIM (a line in the side view: (height, how far forward the rim is)). The ears pass through
# small holes: an oval opening round each ear where it crosses, with a turned hem.
HOOD_OFF = 0.0075
EAR_HOLE = 0.0055                               # the ears' holes: how far the opening stands off the ear all round (0.001: as tight as the old slits)
EAR_HEM = 0.0035                                # the hem round an ear's hole: its width
HOOD_RIM = [(1.50, 0.30), (1.536, 0.30), (1.549, 0.064), (1.60, 0.048), (1.66, 0.040), (1.705, 0.046), (1.728, 0.060), (1.742, 0.085), (1.752, 0.30)]
_RIM_Z = np.linspace(1.45, 1.80, 351); _RIM_Y = np.array([-curve(HOOD_RIM, z) for z in _RIM_Z])
HOOD_POINT = (0.034, 0.034)                     # the rim's point over the forehead's middle: how far it comes down, its half width at the rim
def hood_open(P):
    """In the face's opening: in front of HOOD_RIM, the rim's top brought down to a point in the middle of the forehead."""
    z = P[..., 2]; dip = HOOD_POINT[0] * np.clip(1 - np.abs(P[..., 0]) / HOOD_POINT[1], 0, 1) ** 1.5 * _ss(1.68, 1.70, z)
    return P[..., 1] < np.interp(z + dip, _RIM_Z, _RIM_Y)
def hood_field(p):
    d = field(PRIMS, p) - HOOD_OFF
    d = smin(d, sd_cone(p, G(0, 1.68, -0.008), G(0, 1.52, -0.008), 0.070, 0.092), 0.05)          # from the temples and the skull's back down
    d = smin(d, sd_ball(p, G(0, 1.515, -0.010), Gr(0.132, 0.045, 0.100)), 0.04)                   # lying on the shoulders, over the mantle's first feathers
    return smin(d, sd_cone(p, G(0, 1.748, -0.060), G(0, 1.770, -0.106), 0.032, 0.010), 0.045)     # the point at the back of the crown
def hull_z(x, y):
    """The mantle's bed under (x, y): its height there (low where the bed does not reach)."""
    inside = lambda v: (abs(x) / curve(_MH[0], v)) ** 2.3 + (abs(y) / curve(_MH[2 if y < 0 else 3], v)) ** 2.3 <= 1
    if inside(0.0): return MH[0][1]
    if not inside(1.0): return 1.2
    lo, hi = 0.0, 1.0
    for _ in range(18):
        mid = (lo + hi) / 2
        if inside(mid): hi = mid
        else: lo = mid
    return curve(_MH[1], hi)
def ear_frame(m):
    """body.py's ear: its root, its way, and the two ways across it (up its leaf, through its leaf to the front)."""
    root = Vector(G(m * 0.054, 1.664, -0.010)); way = Vector((m * 0.86, 0.36, 0.36)).normalized()
    upv = (UP - way * UP.dot(way)).normalized(); nrm = upv.cross(way); return root, way, upv, (nrm if nrm.dot(FR) > 0 else -nrm)
def grid_part(P, drop, tag, q, uv, centre):
    """A part of the point grid P[row][col] (closed round the columns; a row of one point is a pole); drop(face's grid places) -> leave it out."""
    p = Part(); idx = {}; g = []
    for j, row in enumerate(P):
        r = []
        for i, pt in enumerate(row):
            k = (round(pt.x, 6), round(pt.y, 6), round(pt.z, 6))
            if k not in idx: idx[k] = len(p.v); p.v.append(pt); p.t.append(tag); p.q.append(q(j, i)); p.uv.append(uv(j, i))
            r.append(idx[k])
        g.append(r)
    C_ = len(P[0])
    for j in range(len(P) - 1):
        for i in range(C_):
            i2 = (i + 1) % C_; cells = [(j, i), (j, i2), (j + 1, i2), (j + 1, i)]
            if drop(cells): continue
            f = []
            for (a, b) in cells:
                if g[a][b] not in f: f.append(g[a][b])
            if len(f) >= 3: p.f.append(tuple(f))
    # the grid winds one way everywhere: all its faces are turned together, to face away from `centre`
    if sum(_face_n(p, f).dot(sum((p.v[i] for i in f), Vector((0, 0, 0))) / len(f) - centre) for f in p.f) < 0: p.f = [tuple(reversed(f)) for f in p.f]
    used = sorted({i for f in p.f for i in f}); new = {i: k for k, i in enumerate(used)}
    p.v = [p.v[i] for i in used]; p.t = [p.t[i] for i in used]; p.q = [p.q[i] for i in used]; p.uv = [p.uv[i] for i in used]; p.f = [tuple(new[i] for i in f) for f in p.f]
    return p
def lay_rim(pts, sunk, NV, NA, par, cast1, under):
    """A clean rim for a cast skin: each sunk point next to a free one (its row, its column, then across) is laid on the line where the
    cloth ends between them. par(j, i) -> the point's two parameters (the second runs round, 2 pi over NA columns); cast1(b, a) -> the
    cloth's point there; under(point) -> it is sunk."""
    for j in range(NV):
        for i in range(NA):
            if not sunk[j * NA + i]: continue
            for dj, di in ((-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)):
                j2 = j + dj; i2 = (i + di) % NA
                if 0 <= j2 < NV and not sunk[j2 * NA + i2]:
                    b1, a1 = par(j, i); b0 = par(j2, i2)[0]; a0 = a1 + di * 2 * pi / NA; lo, hi = 0.0, 1.0
                    for _ in range(14):
                        mid = (lo + hi) / 2
                        if under(cast1(lerp(b0, b1, mid), lerp(a0, a1, mid))): hi = mid
                        else: lo = mid
                    pts[j * NA + i] = Vector(cast1(lerp(b0, b1, lo), lerp(a0, a1, lo)).tolist()); break
HOOD_HEM = 0.018                                # the hood's hem lies this far over the mantle's bed: on its first feathers
HOOD_C = (0.0, 0.0, 1.635)                       # the hood's rays start here
def hood_dirs(be, al):
    """Ways from HOOD_C: `be` off the way forward (pi: straight back), `al` round it (0 up, + over the figure's left)."""
    A_ = _unit(np.array((0.0, -1.0, -0.08))); up = _unit(np.array((0.0, 0.0, 1.0)) - A_ * A_[2]); x = np.array((1.0, 0.0, 0.0))
    return np.cos(be)[..., None] * A_ + np.sin(be)[..., None] * (np.cos(al)[..., None] * up + np.sin(al)[..., None] * x)
def hood_reach(d):
    r = project(d, HOOD_C, hood_field, rmax=0.30, steps=80); return np.where(r > 0, r, 0.30)
def build_hood():
    NA = 40; vs = [0.0, 0.035, 0.085, 0.15, 0.22, 0.30, 0.38, 0.46, 0.54, 0.62, 0.70, 0.78, 0.85, 0.91, 0.96, 1.0]; C = np.array(HOOD_C)
    al = np.arange(NA) / NA * 2 * pi; fine = np.linspace(0.02, pi, 260); B_, A_ = np.meshgrid(fine, al)
    d = hood_dirs(B_, A_).reshape(-1, 3); P = (C + d * hood_reach(d)[:, None]).reshape(NA, len(fine), 3)
    op = hood_open(P)                                          # in the face's opening
    rim = fine[(len(fine) - 1) - np.argmax(op[:, ::-1], axis=1)] + (fine[1] - fine[0])
    rim = (np.roll(rim, 1) + 2 * rim + np.roll(rim, -1)) / 4
    be = rim[None, :] + (pi - rim[None, :]) * np.array(vs)[:, None]; A2 = np.broadcast_to(al[None, :], be.shape)
    def cast(be_, al_):
        """The cloth's points along the ways (be_, al_), with its folds: soft, down what hangs from the skull to the shoulders."""
        d = hood_dirs(be_, al_).reshape(-1, 3); r = hood_reach(d); Pn = C + d * r[:, None]; az = np.arctan2(Pn[:, 0], Pn[:, 1]); low = _ss(1.70, 1.60, Pn[:, 2]) * _ss(1.52, 1.55, Pn[:, 2])                              # (none at the hem: it lies even)
        fold = low * (-0.008 * np.cos(6 * az) + 0.002 * np.sin(4 * az + 1.0)); return C + d * (r + fold)[:, None], low, fold   # (a crest at either side: clear of the earrings under it)
    Pn, low, fold = cast(be, A2); NV = len(vs)
    over = lambda p: p[2] - hull_z(p[0], p[1]) - HOOD_HEM                                        # how far a point is over the hem's surface
    pts = [Vector(x.tolist()) for x in Pn]; sunk = [over(x) < 0 for x in Pn]
    lay_rim(pts, sunk, NV, NA, lambda j, i: (float(be[j, i]), float(al[i])), lambda b_, a_: cast(np.array([b_]), np.array([a_]))[0][0], lambda x: over(x) < 0)
    # the ears' holes: a small oval opening round each ear where it crosses the cloth, EAR_HOLE off the ear all round. It follows the
    # ear's leaf (long up its rising line, bent with its bowl); its edge is a turned hem with the cloth's thickness in the lining's colour.
    Pg = [[pts[j * NA + i] for i in range(NA)] for j in range(NV)]; at = lambda c: c[0] * NA + c[1]
    ears = {m: ear(m)[0] for m in (1, -1)}; holes = {}; gone = set()
    for m in (1, -1):
        root, way, upv, nrm = ear_frame(m); loc = lambda p, root=root, way=way, upv=upv, nrm=nrm: ((p - root).dot(way), (p - root).dot(upv), (p - root).dot(nrm))
        near = np.array([loc(p) for p in pts if abs(loc(p)[1]) < 0.03 and abs(loc(p)[2]) < 0.02 and 0 < loc(p)[0] < 0.08])
        lie = np.linalg.lstsq(np.stack([np.ones(len(near)), near[:, 1], near[:, 2]], 1), near[:, 0], rcond=None)[0]; t0 = float(lie[0])   # the cloth there, as a plane across the ear
        E = np.array([loc(v) for v in ears[m].v]); off = E[:, 0] - lie[0] - lie[1] * E[:, 1] - lie[2] * E[:, 2]; sec = []
        for f in ears[m].f:                                                                       # the ear's outline where it crosses the cloth
            for x, y in zip(f, f[1:] + f[:1]):
                if ears[m].t[x] == SKIN and ears[m].t[y] == SKIN and off[x] * off[y] < 0: sec.append(E[x] + (E[y] - E[x]) * (off[x] / (off[x] - off[y])))
        sec = np.array(sec)
        ac = (sec[:, 1].min() + sec[:, 1].max()) / 2; HA = (sec[:, 1].max() - sec[:, 1].min()) / 2 + EAR_HOLE
        bend = np.polyfit(sec[:, 1] - ac, sec[:, 2], 2); HB = float(np.abs(sec[:, 2] - np.polyval(bend, sec[:, 1] - ac)).max()) + EAR_HOLE
        def inside(p, grow=0.0, loc=loc, t0=t0, ac=ac, HA=HA, HB=HB, bend=bend):
            t, a, b = loc(p); a -= ac
            return abs(t - t0) < 0.04 and abs(a) < HA + grow and abs(b - np.polyval(bend, a)) < (HB + grow) * (1 - (a / (HA + grow)) ** 2) ** 0.35
        print('  check: ear hole', 'L' if m > 0 else 'R', 'at', round(t0, 4), 'along the ear; long', round(2 * HA, 4), 'wide', round(2 * HB, 4))
        touch = [(j, i) for j in range(NV - 1) for i in range(NA - 1)                               # the grid's cells the opening and its hem touch
                 if any(inside(Pg[j][i].lerp(Pg[j][i + 1], u).lerp(Pg[j + 1][i].lerp(Pg[j + 1][i + 1], u), v), EAR_HEM + 0.003) for u in np.linspace(0, 1, 6) for v in np.linspace(0, 1, 6))]
        holes[m] = (loc, t0, ac, HA, HB, bend, min(j for j, _ in touch), max(j for j, _ in touch) + 1, min(i for _, i in touch), max(i for _, i in touch) + 1)
        j0, j1, i0, i1 = holes[m][6:]; assert j0 > 0 and not any(sunk[j * NA + i] for j in range(j0, j1 + 1) for i in range(i0, i1 + 1))
        gone |= {(j, i) for j in range(j0, j1) for i in range(i0, i1)}                            # a block of cells: laid anew round the opening, below
    def drop(cells): return all(sunk[at(c)] for c in cells) or cells[0] in gone
    def q(j, i):
        k = j * NA + i; return (0, vs[j], float(1 - 0.5 * low[k] * np.clip(0.5 - fold[k] / 0.02, 0, 1)))
    p = grid_part(Pg, drop, CLOAK, q, lambda j, i: (float(al[i] if al[i] <= pi else al[i] - 2 * pi) * 0.085, float((be[j, i] - rim[i]) * 0.1)), Vector(HOOD_C))
    key = lambda v: (round(v.x, 6), round(v.y, 6), round(v.z, 6)); idx = {key(v): k for k, v in enumerate(p.v)}; C_ = Vector(HOOD_C); grid_n = len(p.v)
    AX = _unit(np.array((0.0, -1.0, -0.08))); UPh = _unit(np.array((0.0, 0.0, 1.0)) - AX * AX[2])
    for m in (1, -1):
        loc, t0, ac, HA, HB, bend, j0, j1, i0, i1 = holes[m]; root, way, upv, nrm = ear_frame(m)
        def lay(b_, a_, lift=0.0, tag=CLOAK, dark=False):
            """A new point of the cloth at the hood's own (be, al), with its info and uv; returns its index."""
            Pc, lw, fd = cast(np.array([b_]), np.array([a_])); r_ = float(np.interp(a_ % (2 * pi), np.append(al, 2 * pi), np.append(rim, rim[0])))
            p.v.append(Vector(Pc[0].tolist()) + way * lift); p.t.append(tag); p.uv.append((float(a_ if a_ <= pi else a_ - 2 * pi) * 0.085, float((b_ - r_) * 0.1)))
            p.q.append((0, float((b_ - r_) / (pi - r_)), 0.0 if dark else float(1 - 0.5 * lw[0] * np.clip(0.5 - fd[0] / 0.02, 0, 1)))); return len(p.v) - 1
        def on_oval(ph, grow):
            """The hood's (be, al) of the point at `ph` round the opening, `grow` outside its edge."""
            a = (HA + grow) * cos(ph); b = float(np.polyval(bend, a)) + (HB + grow) * abs(sin(ph)) ** 0.7 * (1 if sin(ph) >= 0 else -1)
            X = root + way * t0 + upv * (ac + a) + nrm * b
            for _ in range(12):
                d = _unit(np.array((X - C_)[:])); b_ = math.acos(float(d.dot(AX))); a_ = math.atan2(float(d[0]), float(d.dot(UPh))) % (2 * pi)
                Pc = Vector(cast(np.array([b_]), np.array([a_]))[0][0].tolist()); _, a1, b1 = loc(Pc); X = Pc + upv * (ac + a - a1) + nrm * (b - b1)
            return b_, a_
        # the block's edge (the grid's own points) and, between each two, a point more: the rings inside it have twice as many
        edge = [(j0, i) for i in range(i0, i1)] + [(j, i1) for j in range(j0, j1)] + [(j1, i) for i in range(i1, i0, -1)] + [(j, i0) for j in range(j1, j0, -1)]; K = len(edge)
        par = [(float(be[j, i]), float(al[i])) for j, i in edge]; par2 = []
        for k in range(K): par2 += [par[k], ((par[k][0] + par[(k + 1) % K][0]) / 2, (par[k][1] + par[(k + 1) % K][1]) / 2)]
        ang = lambda v: math.atan2((loc(v)[2] - float(np.polyval(bend, clamp(loc(v)[1] - ac, -HA, HA)))) / HB, (loc(v)[1] - ac) / HA)   # round the opening, in its own measure
        phs = [ang(Vector(cast(np.array([b_]), np.array([a_]))[0][0].tolist())) for b_, a_ in par2]
        turn = [(phs[(k + 1) % (2 * K)] - phs[k] + pi) % (2 * pi) - pi for k in range(2 * K)]
        assert all(t > 0 for t in turn) or all(t < 0 for t in turn), ('the block round an ear hole does not go round it', (j0, j1, i0, i1), [round(t, 2) for t in turn])
        hem_at = [on_oval(ph, EAR_HEM) for ph in phs]; rim_at = [on_oval(ph, 0.0) for ph in phs]
        B = [idx[key(Pg[j][i])] for j, i in edge]
        mid = [lay(lerp(par2[k][0], hem_at[k][0], 0.5), lerp(par2[k][1], hem_at[k][1], 0.5)) for k in range(2 * K)]
        hem = [lay(*x) for x in hem_at]; lip = [lay(*x, lift=0.0012) for x in rim_at]
        top = [lay(*x, lift=0.0012, tag=LINING, dark=True) for x in rim_at]; deep = [lay(*x, lift=-0.0038, tag=LINING, dark=True) for x in rim_at]
        new = []; n2 = 2 * K
        for r0, r1 in ((top, deep), (mid, hem), (hem, lip)): new += [(r0[k], r0[(k + 1) % n2], r1[(k + 1) % n2], r1[k]) for k in range(n2)]
        for k in range(K):
            x, y = B[k], B[(k + 1) % K]; e = mid
            new += [(x, e[2 * k], e[2 * k + 1]), (x, e[2 * k + 1], y), (y, e[2 * k + 1], e[(2 * k + 2) % n2])]
        mid_ = root + way * t0 + upv * ac
        for k, f in enumerate(new):                                                               # the cloth faces out, the hem's inside faces the ear
            cen = sum((p.v[i_] for i_ in f), Vector((0, 0, 0))) / len(f)
            p.f.append(f if _face_n(p, f).dot((mid_ - cen) if k < n2 else (cen - C_)) > 0 else tuple(reversed(f)))
    lined = [k < grid_n and x[1] <= 0.31 for k, x in enumerate(p.q)]                                                           # the lining: only round the face, where one looks into the hood
    thicken(p, 0.003, inner=LINING, inner_q=lambda q: (0, q[1], 0), where=lambda f: all(lined[i] for i in f))
    return weigh(p, lambda v: {'head': sstep(1.55, 1.62, v.z), 'neck': 1 - sstep(1.55, 1.62, v.z)})

# ================================================================ the hood, folded back
# The same hood down, a thin cloth fallen back: its face opening lies open behind the neck. Two sheets that meet in the rim: the
# inside (the lining, facing up) from the neck out over the mantle's feathers, a loose flat collar round the back and the sides of the
# neck that narrows to nothing under the chin; and behind, from the rim, the crown hanging down the upper back over the mantle in
# broad folds that run to its modest point. Angles are from the back (+ the figure's left), about the neck's axis.
DOWN_AX = 0.018                                  # the neck's axis: this far behind the figure's middle
DOWN_R = 0.102                                   # the rim's distance from it
DOWN_BAG = rad(80)                               # the crown hangs between these angles
DOWN_TIP = 1.372                                 # its point's height
DOWN_FOLDS = (0.2, 0.4, 0.012)                   # the folds' creases: the first (share of DOWN_BAG), their spacing, their depth
DOWN_AS = [-150, -136, -122, -108, -94] + [8 * i for i in range(-10, 11)] + [94, 108, 122, 136, 150]
def bed_y(x, z):
    """The mantle's bed behind the figure at (x, z): how far back it is."""
    lo, hi = 0.0, 1.0
    for _ in range(16):
        mid = (lo + hi) / 2
        if curve(_MH[1], mid) > z: lo = mid
        else: hi = mid
    X_ = curve(_MH[0], lo); return curve(_MH[3], lo) * max(0.0, 1 - (abs(x) / X_) ** 2.3) ** (1 / 2.3)
def down_fold(th):
    """(how far the cloth stands out in a fold at th: 0 in a crease, 1 on a ridge; how much of the crown is there)."""
    a = th / DOWN_BAG; return 0.5 - 0.5 * cos(2 * pi * (a - DOWN_FOLDS[0]) / DOWN_FOLDS[1]), sstep(1.0, 0.8, abs(a))
def down_over(x, y):
    """The height that clears the mantle's feathers at (x, y)."""
    near = _DOWN_ALL[np.hypot(_DOWN_ALL[:, 0] - x, _DOWN_ALL[:, 1] - y) < 0.016]; return float(near[:, 2].max()) + 0.004 if len(near) else 0.0
def down_rim(th):
    w = sstep(rad(150), rad(100), abs(th)); c, bag = down_fold(th)
    r = lerp(0.056, DOWN_R + 0.006 * sstep(rad(60), 0.0, abs(th)), w) + 0.3 * DOWN_FOLDS[2] * (c - 0.5) * bag; x = r * sin(th); y = DOWN_AX + r * cos(th)
    z = hull_z(x, y) + lerp(0.022, 0.046, w) + 0.004 * noise(th * 2.2, 7) * w
    near = _DOWN_ON[(np.abs(_DOWN_ON[:, 0] - x) < 0.02) & (_DOWN_ON[:, 2] > z - 0.02)] if bag > 0 else []           # behind, the rim clears the feathers' tips
    y = max(y, float(near[:, 1].max()) + 0.004) if len(near) else y; return Vector((x, y, max(z, down_over(x, y) if abs(th) < rad(100) else 0)))
def down_inside(th, s):
    """From the neck (s 0) out to the rim (s 1): it dips onto the feathers between them."""
    R = down_rim(th); w = sstep(rad(150), rad(100), abs(th)); r0 = 0.045
    n = Vector((r0 * sin(th), DOWN_AX + r0 * cos(th), lerp(1.537, 1.562, w * (0.6 + 0.4 * cos(th)))))
    if s >= 1: return R
    p = n.lerp(R, s); p = p - UP * (lerp(n.z, R.z, s) - max(hull_z(p.x, p.y) + 0.038, lerp(n.z, R.z, s) - 0.012 * w)) * sin(pi * s) ** 2
    p.z = max(p.z, down_over(p.x, p.y)); return p
def down_outside(th, t):
    """From the rim (t 0) down the back to the crown's fold (t 1); beside the crown only the rim's turn under."""
    R = down_rim(th); c, bag = down_fold(th); a = min(1.0, abs(th) / DOWN_BAG); d = Vector((sin(th), cos(th), 0))
    turn = R - d * 0.010 * t - UP * 0.007 * sin(pi / 2 * t)
    if bag <= 0: return turn
    E = Vector((R.x * (0.45 + 0.55 * a * a) + 0.006 * (1 - a), 0, lerp(DOWN_TIP, R.z - 0.012, a ** 2.2)))
    tt = min(1.0, t / 0.9); x = lerp(R.x, E.x, tt ** 1.3); z = lerp(R.z, E.z, tt)
    y = bed_y(x, max(z, 1.41)) + lerp(0.024, 0.029, sstep(1.44, 1.48, z)) - 0.25 * max(0.0, 1.41 - z) + DOWN_FOLDS[2] * (c - 0.5) * lerp(0.3, 1.0, sstep(0.0, 0.3, t)) * (1 - 0.5 * sstep(0.7, 0.9, t))
    near = _DOWN_ON[(np.abs(_DOWN_ON[:, 0] - x) < 0.02) & (np.abs(_DOWN_ON[:, 2] - z) < 0.02)]                # the feathers under it there: it lies on them
    y = lerp(R.y, max(y, R.y - 0.004), sstep(0.0, 0.35, t))
    if len(near) and t > 0: y = max(y, float(near[:, 1].max()) + 0.005)
    y -= 0.012 * sstep(0.9, 1.0, t)                   # (its last row: the fold at the crown's bottom, turned in)
    return turn.lerp(Vector((x, y, z + 0.006 * sstep(0.9, 1.0, t))), bag)
def build_hood_down():
    global _DOWN_ON, _DOWN_ALL
    m = build_mantle(); _DOWN_ON = np.array([tuple(v) for v in m.v] + [tuple(sum((m.v[i] for i in f), Vector((0, 0, 0))) / len(f)) for f in m.f]); _DOWN_ALL = _DOWN_ON; _DOWN_ON = _DOWN_ON[_DOWN_ON[:, 1] > 0.05]
    us = [(a + 150) / 300 for a in DOWN_AS]; th_of = lambda u: rad(lerp(-150, 150, u)); far = Vector((0, 0.05, 1.3))
    ins = sheet(lambda u, v: down_inside(th_of(u), v), 0, 0, us=us, vs=[0, 0.3, 0.6, 0.85, 1], tag=LINING, q=lambda u, v: (0, 0, 0), out_from=far)
    metric(ins, lambda u, v, P: (th_of(u) * DOWN_R, -(1 - v) * 0.06))
    def q(u, v):
        c, bag = down_fold(th_of(u)); return (0, v, 1 - 0.55 * bag * (1 - c) * sstep(0.0, 0.3, v))
    out = sheet(lambda u, v: down_outside(th_of(u), v), 0, 0, us=us, vs=[0, 0.1, 0.25, 0.42, 0.6, 0.76, 0.9, 1], tag=CLOAK, q=q, out_from=far)
    metric(out, lambda u, v, P: (th_of(u) * DOWN_R, v * 0.15))
    ins.add(out)
    return weigh(ins, lambda v: {'neck': 0.5 * sstep(0.075, 0.05, math.hypot(v.x, v.y - DOWN_AX)), 'chest': 1 - 0.5 * sstep(0.075, 0.05, math.hypot(v.x, v.y - DOWN_AX))})

# ================================================================ the file
BUILDERS = {'cloth': build_cloth, 'leather': build_leather, 'mantle': build_mantle, 'hood': build_hood, 'hoodDown': build_hood_down}
bpy.ops.wm.read_factory_settings(use_empty=True)
coll = setup_scene()
exec(open(os.path.join(HERE, '..', 'load-rig.py')).read(), {'RIG_JSON': RIG_FILE, '__name__': 'rig'})
PARTS = {k: fn() for k, fn in BUILDERS.items()}
PARTS['cloak'] = build_cloak(PARTS['leather'])
PARTS = {k: PARTS[k] for k in ('cloth', 'leather', 'mantle', 'cloak', 'hood', 'hoodDown')}
print('drape (blender units):', DRAPE)
for name, part in PARTS.items():
    make_object(name, part, coll, uv=True, sharp_deg=50, scale=TAG, viewcol=VIEW)
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ASSETS, 'clothes.blend'))

# ---------------------------------------------------------------- the self-check
ALLOWED = {
    'cloth': {'hips', 'spine', 'chest', 'neck', 'skirtF', 'skirtB', 'thighL', 'thighR'},
    'leather': {'hips', 'spine', 'chest', 'foreArmL', 'foreArmR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR'},
    'mantle': {'chest', 'collarL', 'collarR', 'upperArmL', 'upperArmR'},
    'cloak': {'chest'} | {'cape%d%d' % (c, r) for c in range(CAPE_COLS) for r in range(CAPE_ROWS)},
    'hood': {'head', 'neck'}, 'hoodDown': {'neck', 'chest', 'head'}}
print('ranger clothes:', {k: (len(p.v), sum(len(f) - 2 for f in p.f)) for k, p in PARTS.items()}, '(points, triangles)')
for k, p in PARTS.items():
    print(' ', k, 'y', round(min(v.z for v in p.v), 3), round(max(v.z for v in p.v), 3), 'x', round(min(v.x for v in p.v), 3), round(max(v.x for v in p.v), 3), 'bones', sorted({n for w in p.b for n in w}))
    assert min(v.z for v in p.v) >= -0.01, k
    assert len(p.uv) == len(p.v) and any(abs(u) + abs(v) > 0 for u, v in p.uv), k
    for w in p.b: assert w and abs(sum(w.values()) - 1) < 1e-6 and set(w) <= ALLOWED[k], (k, w)
    for t, q in zip(p.t, p.q): assert 0 <= t <= 16 and all(-1e-6 <= x <= 1 + 1e-6 for x in q), (k, t, q)

# the hood lies over the head and `hairUp`: nothing of them stands through it (outside the face's opening)
HAIR_UP = json.load(open(os.path.join(ASSETS, 'body.json')))['parts']['hairUp']['position']
H = np.array(HAIR_UP).reshape(-1, 3); H = np.stack([H[:, 0], -H[:, 2], H[:, 1]], 1); dH = H - np.array(HOOD_C); rH = np.linalg.norm(dH, axis=1); dH = dH / rH[:, None]
rhood = hood_reach(dH); Ph = np.array(HOOD_C) + dH * rhood[:, None]; covered = ~hood_open(Ph)
gap = (rhood - rH)[covered]
print('  check: hairUp under the hood:', int(covered.sum()), 'of', len(H), 'points covered; the cloth is', round(float(gap.min()), 4), 'to', round(float(gap.max()), 4), 'outside them')
assert gap.min() > 0.0005, gap.min()

# the hood folded back lies on the mantle, not in it: how far its points are from the mantle's
M = np.array([tuple(v) for v in PARTS['mantle'].v]); D = np.array([tuple(v) for v in PARTS['hoodDown'].v]); near = np.sqrt(((D[:, None, :] - M[None, :, :]) ** 2).sum(-1)).min(1)
print('  check: hoodDown', sum(len(f) - 2 for f in PARTS['hoodDown'].f), 'triangles; its points are', round(float(near.min()), 4), 'to', round(float(near.max()), 4), 'from the mantle\'s')
assert sum(len(f) - 2 for f in PARTS['hoodDown'].f) <= 1000
