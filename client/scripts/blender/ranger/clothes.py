# The Blender source of the Elven Ranger's clothes (#486), six parts over the body of body.py: `cloth` (the green tunic, the dark
# pointed front panel and the two embroidered side panels under the belt), `leather` (the belt with its gem buckle and pouches, the
# chest strap with its gem pendant, the bracers, the tall boots, the shin guards with a gem and a feather fringe each), `mantle`
# (the short shoulder mantle of feathers, a round clasp on each shoulder), `cloak` (to the ankles, behind the arms), `hood` (worn up:
# close on the skull, the ears through slits in its sides) and `hoodDown` (folded back on the nape and the mantle). Run headless:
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

def thicken(p, thick, inner=None, inner_q=lambda q: (0, q[1], 0)):
    """The sheet p gets an inner face `thick` inside (tag `inner`, a lining's info) and the rim between them (fig.py's `sheet` does the same on a whole grid)."""
    p.pad(); n = normals(p); m = len(p.v)
    p.v += [p.v[i] - n[i] * thick for i in range(m)]; p.t += [p.t[i] if inner is None else inner for i in range(m)]
    p.q += [inner_q(p.q[i]) for i in range(m)]; p.uv += p.uv[:m]; p.b += p.b[:m]
    edges = set()
    for f in p.f:
        for a, b in zip(f, f[1:] + f[:1]): edges.add((a, b))
    rim = [(b, a, a + m, b + m) for (a, b) in edges if (b, a) not in edges]
    p.f += [tuple(i + m for i in reversed(f)) for f in p.f] + rim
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
def feather(centre, normal, L, W, tag, lift=0.0, rows=(0.0, 0.1, 0.3, 0.55, 0.8, 1.0), thick=0.003):
    """A feather as geometry: centre(s), normal(s) along it (s 0 root .. 1 tip), L long, W wide; a leaf with a keel along its shaft,
    its tip lifted `lift` off the surface. info B root to tip; uv: u across, v along (m)."""
    wid = lambda s: W / 2 * curve([(0.0, 0.3), (0.12, 0.78), (0.4, 1.0), (0.75, 0.68), (1.0, 0.0)], s)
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
        z = lerp(1.008, 1.074, v); e = min(v, 1 - v); return trunk_pt(around(u), z, 0.016 if e > 0.1 else 0.011)
    b = sheet(belt, 28, 0, close_u=True, vs=[0.0, 0.12, 0.5, 0.88, 1.0], tag=LEATHER, q=lambda u, v: (1.0 if 0.1 < v < 0.9 else 0.0, u, 1.0 if 0.1 < v < 0.9 else 0.6), out_from=Vector((0, 0, 1.04)))
    metric(b, lambda u, v, P: (around(u) * R_U, P.z - 1.008)); thicken(b, 0.008, inner_q=lambda q: (0, q[1], 0))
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
    OFF = 0.014; N = 44; HALF = 0.018
    line = [trunk_pt(around(i / N), strap_z(around(i / N), OFF), OFF) for i in range(N)]
    def strap(u, v):
        i = round(u * N) % N; th = around(i / N); a, b_ = line[(i - 1) % N], line[(i + 1) % N]; d = b_ - a
        steep = abs(d.z) / max(1e-6, math.hypot(d.x, d.y)); dz = HALF * math.sqrt(1 + min(steep, 3.0) ** 2) * (2 * v - 1)
        z = min(1.53, line[i].z + dz); return trunk_pt(th, z, OFF + (0.004 if 0.1 < v < 0.9 else 0.0))
    s = sheet(strap, N, 0, close_u=True, vs=[0.0, 0.14, 0.5, 0.86, 1.0], tag=LEATHER, q=lambda u, v: (1.0 if 0.1 < v < 0.9 else 0.0, u, 1.0 if 0.1 < v < 0.9 else 0.6), out_from=Vector((0, 0, 1.3)))
    lens = [0.0]
    for i in range(N): lens.append(lens[-1] + (line[(i + 1) % N] - line[i]).length)
    metric(s, lambda u, v, P: (lens[round(u * N) % N], (v - 0.5) * 2 * HALF)); thicken(s, 0.006, inner_q=lambda q: (0, q[1], 0))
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
            return leg_pt(m, z, psi, 0.017 + 0.005 * max(0.0, cos(psi * 1.6)) - (0.004 if min(u, 1 - u) < 0.03 or v > 0.97 or v < 0.03 else 0.0))
        us = [0.0, 0.06, 0.16, 0.28, 0.4, 0.5, 0.6, 0.72, 0.84, 0.94, 1.0]
        gd = sheet(guard, 0, 0, us=us, vs=[0.0, 0.07, 0.25, 0.45, 0.65, 0.82, 0.94, 1.0], tag=LEATHER, q=lambda u, v: (1.0 if 0.05 < u < 0.95 and 0.06 < v < 0.95 else 0.0, v, 1.0), out_from=Vector((cx, 0, 0.35)))
        metric(gd, lambda u, v, P: (lerp(-HALFW, HALFW, u) * 0.06, P.z)); thicken(gd, 0.006, inner_q=lambda q: (0, q[1], 0))
        out.add(rigid(gd, 'shin' + L))
        out.add(rigid(gem(leg_pt(m, 0.405, 0.0, 0.024), FR, 0.0125), 'shin' + L))
        # the feather fringe round the boot's top: short feathers hanging from under the cuff, round the sides and the back
        for k in range(9):
            psi = rad(75 + k * 26.25) * (1 if m > 0 else -1) + 0.07 * noise(k * 1.7, 3 + m); Lf = 0.085 + 0.02 * noise(k * 2.3, 5 + m)
            root = leg_pt(m, 0.448, psi, 0.010); n = (leg_pt(m, 0.44, psi, 0.05) - leg_pt(m, 0.44, psi, 0.0)).normalized()
            way = (-UP + n * (0.30 + 0.12 * noise(k * 3.1, 8 + m))).normalized(); nn = (n + UP * 0.3).normalized()
            f = feather(lambda s, root=root, way=way, Lf=Lf: root + way * (Lf * s), lambda s, nn=nn: nn, Lf, 0.036, FEATHER_GREEN if k % 4 == 1 else FEATHER_DARK, lift=0.006)
            out.add(rigid(f, 'shin' + L))
    return out

# ================================================================ the file
BUILDERS = {'cloth': build_cloth, 'leather': build_leather}
bpy.ops.wm.read_factory_settings(use_empty=True)
coll = setup_scene()
exec(open(os.path.join(HERE, '..', 'load-rig.py')).read(), {'RIG_JSON': RIG_FILE, '__name__': 'rig'})
PARTS = {k: fn() for k, fn in BUILDERS.items()}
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
