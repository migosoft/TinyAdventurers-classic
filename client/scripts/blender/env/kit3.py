# Spike #518, v3: the lean, stackable dungeon kit, modelled in Blender (the user, 2026-12-04: measure the cost in the game; wear and
# tear; irregular cave walls). Walls are whole storeys of 2 tiles (the server's walls are 2 and 12 tiles: 1 and 6 storeys).
# Every stone is a lean face (envlib.pframe: a chamfered front, no hidden back), so a storey of wall is ~200 triangles, not ~2200.
# Game axes, pieces in their own frames (the layout turns them by quarter turns and lifts them by 2 a storey):
#   foot_a..d  the lowest storey of a wall edge (x -0.5..0.5, wall cell behind z < 0, face at z = 0): plinth + courses; c chipped, d chipped and fractured
#   mid_a..c   a storey above it (c chipped); cornice: the band at the top of the top storey (y 1.80..2.0)
#   outer_foot, outer_mid, outer_cornice   a convex vertex (wall cell in x < 0, z < 0): quoins, plinth and cornice wrapped round
#   inner_foot, inner_mid, inner_top        a concave vertex (floor in x > 0, z > 0): a column (base, shaft, capital)
#   door       a door cell (the way along z): jambs, a pointed arch, walling over it on both faces, plinth (one storey)
#   cap        a wall cell's top: four flagstones
#   rock_a..c, rock_mid, rock_outer, rock_cap   cave walls: clusters of faceted boulders overlapping past the edge, so the grid does not show
#   moss_a, moss_b, moss_top, vine_a, vine_b, rubble_a, rubble_b   wear: separate overlays the layout scatters on the pieces
# Tags: 0 brown, 1 grey, 2 sandstone, 3 mortar, 4 cap stone, 5 dressed, 6 rock dark, 7 rock light, 8 moss, 9 leaf.
import bpy, math, os, sys
from mathutils import Vector
exec(open(os.path.join(os.path.dirname(os.path.abspath(globals().get('SRC') or __file__)), 'envlib.py')).read())

BROWN, GREY, SAND, MORTAR, CAPT, DRESSED, ROCKD, ROCKL, MOSS, LEAF = range(10)
FOOT_ROWS = [0.24, 0.52, 0.76, 1.08, 1.34, 1.58, 1.82, 2.0]
MID_ROWS = [0.0, 0.26, 0.52, 0.76, 1.08, 1.34, 1.58, 1.82, 2.0]
PLINTH, PL_OUT = 0.24, 0.06
CORN = [(1.80, 1.88, 0.04), (1.88, 2.0, 0.08)]
J = 0.012
coll = fresh_scene()


def tag_of(r):
    x = r.random()
    return BROWN if x < 0.45 else GREY if x < 0.75 else SAND


def mortar(b, x0, x1, y0, y1, z=-0.075):
    b.quad((x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z), MORTAR)


def courses(b, rows, x0=-0.5, x1=0.5, chips=0, fracture=False, skip=None):
    r = b.rnd
    blocks = []
    for y0, y1 in zip(rows, rows[1:]):
        xs = [x0]
        x = x0 + 0.15 + 0.35 * r.random()
        while x < x1 - 0.15:
            xs.append(x); x += 0.28 + 0.36 * r.random()
        xs.append(x1)
        blocks += [(a, c, y0, y1) for a, c in zip(xs, xs[1:]) if not (skip and skip(a, c, y0, y1))]
    chipped = set(r.sample(range(len(blocks)), min(chips, len(blocks))))
    broken = r.randrange(len(blocks)) if fracture else -1
    for i, (a, c, y0, y1) in enumerate(blocks):
        zf = -0.03 + r.choice((-1, 0, 0, 1)) * 0.018
        lean = (r.random() * 2 - 1) * 0.012
        t = tag_of(r)
        a2, c2, y2, y3 = a + J, c - J, y0 + J, y1 - J
        if i == broken:
            # fractured: two parts with a slanted break, one a little sunk and turned
            m0, m1 = a2 + (c2 - a2) * (0.35 + 0.3 * r.random()), a2 + (c2 - a2) * (0.35 + 0.3 * r.random())
            b.pframe([(a2, y2), (m0 - 0.008, y2), (m1 - 0.008, y3), (a2, y3)], zf, t, lean=lean)
            b.pframe([(m0 + 0.008, y2), (c2, y2), (c2, y3), (m1 + 0.008, y3)], zf - 0.015, t, lean=-lean)
        else:
            chip = (r.randrange(4), 0.05 + 0.05 * r.random()) if i in chipped else None
            b.pframe(rect(a2, c2, y2, y3, chip), zf, t, lean=lean)


def ledge_band(b, x0, x1, y0, y1, out, tf=None):
    """A projecting band (plinth or cornice) along x0..x1: dressed faces at z = out, a flat top back to the wall."""
    r = b.rnd
    xs = [x0]
    while xs[-1] < x1 - 0.3:
        xs.append(xs[-1] + 0.45 + 0.3 * r.random())
    xs[-1] = x1
    t = tf or (lambda q: q)
    for a, c in zip(xs, xs[1:]):
        b.pframe(rect(a + J, c - J, y0 + 0.008, y1 - 0.008), out, DRESSED, ch=0.02, tf=tf)
    b.quad(t((x0, y1 - 0.008, out - 0.02)), t((x1, y1 - 0.008, out - 0.02)), t((x1, y1 - 0.008, -0.06)), t((x0, y1 - 0.008, -0.06)), DRESSED)


def foot(name, seed, chips=0, fracture=False):
    b = Builder(seed=seed)
    ledge_band(b, -0.5, 0.5, 0.0, PLINTH, PL_OUT)
    courses(b, FOOT_ROWS, chips=chips, fracture=fracture)
    mortar(b, -0.5, 0.5, 0.0, 2.0)
    return b.finish(name, coll, recalc=False)


def mid(name, seed, chips=0):
    b = Builder(seed=seed)
    courses(b, MID_ROWS, chips=chips)
    mortar(b, -0.5, 0.5, 0.0, 2.0)
    return b.finish(name, coll, recalc=False)


def cornice():
    b = Builder(seed=30)
    for y0, y1, out in CORN:
        ledge_band(b, -0.5, 0.5, y0, y1, out)
    return b.finish('cornice', coll, recalc=False)


def outer_storey(name, rows, seed, bands):
    """Quoins at a convex vertex: per course a dressed stone, alternately long on the front face (z = 0, x < 0) and on the side face
    (x = 0, z < 0), 0.03 proud of both; `bands`: (y0, y1, out) wrapped round the corner."""
    b = Builder(seed=seed)
    for k, (y0, y1) in enumerate(zip(rows, rows[1:])):
        lf, ls = (0.44, 0.22) if k % 2 == 0 else (0.22, 0.44)
        b.pframe(rect(-lf, 0.03, y0 + J, y1 - J), 0.03, DRESSED, ch=0.03)
        b.pframe(rect(-0.03, ls, y0 + J, y1 - J), 0.03, DRESSED, ch=0.03, tf=FACE_X)
    for y0, y1, out in bands:
        ledge_band(b, -0.5, out, y0, y1, out)
        ledge_band(b, -out, 0.5, y0, y1, out, tf=FACE_X)
    return b.finish(name, coll, recalc=False)


def inner_piece(name, y0, y1, base=False, top=False):
    b = Builder(seed=40)
    c, R = 0.05, 0.1
    if base:
        b.log((c, 0.0, c), (c, PLINTH + 0.06, c), R + 0.06, DRESSED, 8, DRESSED, cap_a=False)
        b.log((c, PLINTH + 0.06, c), (c, y1, c), R, DRESSED, 10, DRESSED, cap_a=False, cap_b=False)
    elif top:
        b.log((c, 1.62, c), (c, 1.80, c), R, DRESSED, 10, DRESSED, cap_a=False, cap_b=False)
        b.log((c, 1.70, c), (c, 1.80, c), R + 0.05, DRESSED, 8, DRESSED, cap_a=False)
    else:
        b.log((c, y0, c), (c, y1, c), R, DRESSED, 10, DRESSED, cap_a=False, cap_b=False)
    return b.finish(name, coll)


def door():
    """One storey: chamfered jambs, a pointed arch (voussoirs and a keystone through the cell), walling over it and a plinth on both faces."""
    b = Builder(seed=50)
    O, SPRING, VT = 0.32, 1.0, 0.14
    RA = 2 * O
    apex = SPRING + math.sqrt(RA * RA - O * O)

    def arch_x(y):
        if y <= SPRING:
            return O + VT
        h, rr = y - SPRING, RA + VT
        return max(0.0, math.sqrt(rr * rr - h * h) - O) if h < rr else 0.0

    for side in (-1, 1):
        for k, (y0, y1) in enumerate(zip(FOOT_ROWS, FOOT_ROWS[1:])):
            if y0 >= SPRING:
                break
            w = 0.2 if k % 2 == 0 else 0.15
            b.box((side * (O + w / 2), (y0 + min(y1, SPRING)) / 2, 0), (w / 2 - J, 0, 0), (0, (min(y1, SPRING) - y0) / 2 - J, 0), (0, 0, 0.52), DRESSED)
        b.box((side * (O + 0.1), PLINTH / 2, 0), (0.1 - J, 0, 0), (0, PLINTH / 2 - J, 0), (0, 0, 0.5 + PL_OUT), DRESSED)
    for side in (-1, 1):
        cx = -side * O
        a0 = math.pi if side < 0 else 0.0
        a_top = math.acos(O / RA) if side > 0 else math.pi - math.acos(O / RA)
        sg = 1 if a_top > a0 else -1
        for i in range(4):
            t0, t1 = a0 + (a_top - a0) * i / 4 + 0.01 * sg, a0 + (a_top - a0) * (i + 1) / 4 - 0.01 * sg
            ring = lambda t, rr, zz: (cx + math.cos(t) * rr, SPRING + math.sin(t) * rr, zz)
            A = [ring(t0, RA, -0.52), ring(t1, RA, -0.52), ring(t1, RA + VT, -0.52), ring(t0, RA + VT, -0.52)]
            Bq = [(p[0], p[1], 0.52) for p in A]
            sd = b.rnd.random()
            for f in ([A[0], A[1], A[2], A[3]], [Bq[3], Bq[2], Bq[1], Bq[0]], [A[0], Bq[0], Bq[1], A[1]], [A[1], Bq[1], Bq[2], A[2]], [A[2], Bq[2], Bq[3], A[3]], [A[3], Bq[3], Bq[0], A[0]]):
                b._face(f, DRESSED, sd, (0, 0, 1))
    b.box((0, apex + 0.06, 0), (0.07, 0, 0), (0, 0.12, 0), (0, 0, 0.53), DRESSED)
    for zf, flip in ((0.5, False), (-0.5, True)):
        # the faces in the wall piece's frame (face at z = 0 looking +z), moved to z = +-0.5 (the back one turned half round)
        tf = (lambda q, zf=zf: (q[0], q[1], q[2] + zf)) if not flip else (lambda q, zf=zf: (-q[0], q[1], -q[2] + zf))
        def skip(a, c, y0, y1):
            hw = max(arch_x(y0), arch_x((y0 + y1) / 2), arch_x(y1)) if y1 > SPRING else O + 0.2
            return hw > 0 and not (c <= -hw or a >= hw)
        sub = Builder(seed=51 if flip else 52)
        courses(sub, FOOT_ROWS, skip=skip, chips=1)
        ledge_band(sub, -0.5, -O - 0.2, 0.0, PLINTH, PL_OUT); ledge_band(sub, O + 0.2, 0.5, 0.0, PLINTH, PL_OUT)
        # move sub's faces into b
        sub.bm.verts.ensure_lookup_table()
        for f in list(sub.bm.faces):
            pts = []
            for l in f.loops:
                p = l.vert.co
                g = (p.x, p.z, -p.y)            # back to game axes
                pts.append(tf(g))
            info = f.loops[0][sub.info]
            b._face(pts, round(info[0] * 10), info[1], (1, 0, 0))
        sub.bm.free()
    b.box((0, (apex + 2.0) / 2, 0), (0.5, 0, 0), (0, (2.0 - apex) / 2 + 0.06, 0), (0, 0, 0.42), MORTAR)
    return b.finish('door', coll, recalc=False)


def cap():
    b = Builder(seed=60)
    r = b.rnd
    zs = [-0.5, -0.5 + 0.4 + 0.2 * r.random(), 0.5]
    for z0, z1 in zip(zs, zs[1:]):
        xs = [-0.5, -0.5 + 0.35 + 0.3 * r.random(), 0.5]
        for a, c in zip(xs, xs[1:]):
            # local y runs toward -z in FACE_UP: v = -z
            b.pframe(rect(a + J, c - J, -z1 + J, -z0 - J), 2.0 + 0.01 * r.random(), CAPT, ch=0.02, tf=FACE_UP)
    b.quad((-0.5, 1.985, 0.5), (0.5, 1.985, 0.5), (0.5, 1.985, -0.5), (-0.5, 1.985, -0.5), MORTAR)
    return b.finish('cap', coll, recalc=False)


def boulder(b, c, rad, tag, sub=2):
    """A faceted boulder: an icosphere of 80 faces, squashed and jittered."""
    r = b.rnd
    bm2 = bmesh.new()
    bmesh.ops.create_icosphere(bm2, subdivisions=sub, radius=1.0)
    sx, sy, sz = rad[0], rad[1], rad[2]
    for v in bm2.verts:
        j = 1 + (r.random() * 2 - 1) * 0.22
        v.co = Vector((v.co.x * sx * j, v.co.y * sy * j, v.co.z * sz * j))
    sd = r.random()
    tl = [tag if r.random() < 0.75 else (ROCKL if tag == ROCKD else ROCKD) for _ in bm2.faces]
    for f, t in zip(bm2.faces, tl):
        pts = [(c[0] + l.vert.co.x, c[1] + l.vert.co.z, c[2] - l.vert.co.y) for l in f.loops]
        b._face(pts, t, sd, (1, 0, 0))
    bm2.free()


def rock(name, seed, y_lo=0.0):
    """A cave wall edge: big boulders at the foot, smaller ones above, overlapping 0.15 past the edge's ends and up to 0.18 into the
    floor, so neighbours interlock and the tile grid does not show."""
    b = Builder(seed=seed)
    r = b.rnd
    for x in (-0.42, 0.0, 0.42):
        b.boulder((x + (r.random() - 0.5) * 0.15, y_lo + 0.38 + 0.1 * r.random(), -0.2 + 0.08 * r.random()), (0.36 + 0.1 * r.random(), 0.45 + 0.12 * r.random(), 0.36), ROCKD)
    for x in (-0.3, 0.3):
        b.boulder((x + (r.random() - 0.5) * 0.2, y_lo + 1.15 + 0.15 * r.random(), -0.24 + 0.06 * r.random()), (0.38, 0.42, 0.3), ROCKD if r.random() < 0.5 else ROCKL)
    b.boulder(((r.random() - 0.5) * 0.4, y_lo + 1.72, -0.3), (0.5, 0.3, 0.3), ROCKL)
    return b.finish(name, coll)


def rock_outer():
    b = Builder(seed=70)
    b.boulder((-0.12, 0.5, -0.12), (0.34, 0.55, 0.34), ROCKD)
    b.boulder((-0.15, 1.35, -0.15), (0.3, 0.45, 0.3), ROCKL)
    return b.finish('rock_outer', coll)


def rock_cap():
    """A lumpy rock top over a cell: a 4 x 4 grid of jittered heights."""
    b = Builder(seed=71)
    r = b.rnd
    n = 4
    h = [[1.95 + 0.12 * r.random() for _ in range(n + 1)] for _ in range(n + 1)]
    P = lambda i, k: (-0.5 + i / n + (0 if i in (0, n) else (r.random() - 0.5) * 0.08), h[i][k], -0.5 + k / n)
    pts = [[P(i, k) for k in range(n + 1)] for i in range(n + 1)]
    for i in range(n):
        for k in range(n):
            t = ROCKD if r.random() < 0.6 else ROCKL
            b._face([pts[i][k + 1], pts[i + 1][k + 1], pts[i + 1][k]], t, 0.3, (1, 0, 0))
            b._face([pts[i][k + 1], pts[i + 1][k], pts[i][k]], t, 0.3, (1, 0, 0))
    return b.finish('rock_cap', coll, recalc=False)


def moss(name, seed, w, h, up=False):
    """A patch of moss: an irregular low dome, 12 rim points round a raised middle, laid on a face (z = 0) or on a top (y = 0)."""
    b = Builder(seed=seed)
    r = b.rnd
    rim = []
    for k in range(12):
        t = k * math.pi / 6
        rr = 0.75 + 0.35 * r.random()
        rim.append((math.cos(t) * w / 2 * rr, math.sin(t) * h / 2 * rr, 0.004))
    mid = (0, 0, 0.03)
    tf = FACE_UP if up else (lambda q: q)
    for k in range(12):
        b._face([tf(rim[k]), tf(rim[(k + 1) % 12]), tf(mid)], MOSS if r.random() < 0.7 else LEAF, r.random(), (1, 0, 0))
    return b.finish(name, coll, recalc=False)


def vines(name, seed):
    """Three or four strands hanging from the top of a face (y = 2) down the wall, leaves as small diamonds on alternate sides."""
    b = Builder(seed=seed)
    r = b.rnd
    for s_ in range(3 + r.randrange(2)):
        x = -0.4 + 0.8 * r.random()
        length = 0.6 + 0.8 * r.random()
        steps = 8
        prev = (x, 2.0)
        for k in range(1, steps + 1):
            y = 2.0 - length * k / steps
            nx = x + math.sin(k * 1.3 + s_) * 0.04
            z = 0.015
            b.quad((prev[0] - 0.012, prev[1], z), (nx - 0.012, y, z), (nx + 0.012, y, z), (prev[0] + 0.012, prev[1], z), LEAF)
            if k % 2 == 0 or r.random() < 0.4:
                sx = 1 if k % 2 else -1
                lx, ly = nx + sx * 0.05, y + 0.02
                b._face([(nx, y, 0.02), (lx, ly - 0.035, 0.03), (lx + sx * 0.05, ly, 0.035), (lx, ly + 0.035, 0.03)][::sx], LEAF if r.random() < 0.7 else MOSS, r.random(), (1, 0, 0))
            prev = (nx, y)
    return b.finish(name, coll, recalc=False)


def rubble(name, seed):
    """Fallen bits at the foot of a wall: five small faceted stones on the floor in front of the face (z 0..0.35)."""
    b = Builder(seed=seed)
    r = b.rnd
    for _ in range(5):
        s = 0.06 + 0.07 * r.random()
        c = (-0.4 + 0.8 * r.random(), s * 0.6, 0.05 + 0.3 * r.random())
        b.boulder(c, (s, s * 0.7, s), tag_of(r), sub=1)
    return b.finish(name, coll)


Builder.boulder = boulder
objs = [foot('foot_a', 1), foot('foot_b', 2), foot('foot_c', 3, chips=3), foot('foot_d', 4, chips=2, fracture=True),
        mid('mid_a', 5), mid('mid_b', 6), mid('mid_c', 7, chips=3), cornice(),
        outer_storey('outer_foot', FOOT_ROWS, 10, [(0.0, PLINTH, PL_OUT)]), outer_storey('outer_mid', MID_ROWS, 11, []), outer_storey('outer_cornice', [1.8], 12, CORN),
        inner_piece('inner_foot', 0.0, 2.0, base=True), inner_piece('inner_mid', 0.0, 2.0), inner_piece('inner_top', 0, 0, top=True),
        door(), cap(), rock('rock_a', 20), rock('rock_b', 21), rock('rock_c', 22), rock('rock_mid', 23), rock_outer(), rock_cap(),
        moss('moss_a', 80, 0.55, 0.3), moss('moss_b', 81, 0.35, 0.22), moss('moss_top', 82, 0.5, 0.4, up=True), vines('vine_a', 83), vines('vine_b', 84),
        rubble('rubble_a', 85), rubble('rubble_b', 86)]
SAVE = (sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else globals().get('SAVE'))
if SAVE:
    bpy.ops.wm.save_as_mainfile(filepath=SAVE)
bpy.context.view_layer.update()
result = {o.name: len(o.data.polygons) for o in objs}
