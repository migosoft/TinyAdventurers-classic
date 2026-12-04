# Spike #518, v2 (the user, 2026-12-04: "completely free to design these new"): a modular kit for the dungeon's laid-stone walls,
# modelled in Blender. Fixed by the game: the tile grid (1 unit = 1 tile) and the ordinary wall, 2 tiles tall. Design: old dressed
# masonry with a stepped plinth at the foot and a moulded cornice at the top; between them six courses of rough ashlar (fixed heights, so
# every piece and variant meets its neighbours on the same lines), blocks of uneven length, each sunk, flush or proud and a little tilted,
# all edges worn (two-segment bevel). Game axes, every piece in its own frame (the layout code turns it by quarter turns):
#   wall, wall2, wall3   one cell edge, three variants: x -0.5..0.5, the wall cell behind (z < 0), the floor in front (z > 0), face at z = 0.
#   outer   a convex vertex at the origin: the wall cell in x < 0, z < 0. Big chamfered quoins, plinth and cornice wrapped round.
#   inner   a concave vertex at the origin: the floor in x > 0, z > 0. An engaged round column with a base and a capital.
#   door    a door cell centred on the origin, the way along z: chamfered jambs, a pointed arch of voussoirs with a keystone,
#           walling over it on both faces, plinth and cornice across.
#   cap     a wall cell's top: flagstones at y = 2.
# Tags: 0 brown, 1 grey, 2 sandstone, 3 mortar (the dark behind the joints), 4 cap stone, 5 dressed sandstone (plinth, cornice,
# quoins, arch, column).
import bpy, math, os, sys
exec(open(os.path.join(os.path.dirname(os.path.abspath(globals().get('SRC') or __file__)), 'envlib.py')).read())

BROWN, GREY, SAND, MORTAR, CAPT, DRESSED = range(6)
H = 2.0
PLINTH = (0.0, 0.24, 0.07)              # foot, top, how far it stands out
CORNICE = [(1.80, 1.88, 0.04), (1.88, 2.0, 0.08)]   # two steps: (y0, y1, out)
ROWS = [0.24, 0.52, 0.76, 1.08, 1.34, 1.58, 1.80]   # the course lines between plinth and cornice
J = 0.011           # half a joint
DEEP = 0.3
coll = fresh_scene()


def stone_tag(r):
    x = r.random()
    return BROWN if x < 0.45 else GREY if x < 0.75 else SAND


def blk(b, x0, x1, y0, y1, front, tag, tilt=0.0, deep=DEEP):
    """A block with its face at z = front (facing +z) reaching `deep` back, joints taken off its sides."""
    b.box(((x0 + x1) / 2, (y0 + y1) / 2, front - deep / 2), ((x1 - x0) / 2 - J, 0, 0), (0, (y1 - y0) / 2 - J, tilt), (0, 0, deep / 2), tag)


def bands(b, x0, x1):
    """Plinth and cornice along x0..x1 (face at z = 0) in long dressed stones."""
    r = b.rnd
    for y0, y1, out in [PLINTH] + CORNICE:
        xs = [x0]
        while xs[-1] < x1 - 0.3:
            xs.append(xs[-1] + 0.45 + 0.3 * r.random())
        xs[-1] = x1
        for a, c in zip(xs, xs[1:]):
            blk(b, a, c, y0, y1, out, DRESSED, deep=DEEP + out)


def ashlar(b, segs_of, zf, turn, deep):
    """Courses of rough blocks between plinth and cornice; `segs_of(y0, y1)` gives the x spans each course fills; the face at zf looks
    along +z (turn 1) or -z (turn -1)."""
    r = b.rnd
    for y0, y1 in zip(ROWS, ROWS[1:]):
        for s0, s1 in segs_of(y0, y1):
            if s1 - s0 < 0.06:
                continue
            xs = [s0]
            x = s0 + 0.15 + 0.35 * r.random()
            while x < s1 - 0.15:
                xs.append(x); x += 0.28 + 0.36 * r.random()
            xs.append(s1)
            for a, c in zip(xs, xs[1:]):
                front = zf + turn * (-0.035 + r.choice((-1, 0, 0, 1)) * 0.02)
                tilt = (r.random() * 2 - 1) * 0.012
                b.box(((a + c) / 2, (y0 + y1) / 2, front - turn * deep / 2 + tilt), ((c - a) / 2 - J, 0, 0), (0, (y1 - y0) / 2 - J, tilt), (0, 0, deep / 2), stone_tag(r))


def wall(name, seed):
    b = Builder(seed=seed)
    bands(b, -0.5, 0.5)
    ashlar(b, lambda y0, y1: [(-0.5, 0.5)], 0.0, 1, DEEP)
    b.box((0, H / 2, -0.07 - 0.2), (0.5, 0, 0), (0, H / 2 - 0.01, 0), (0, 0, 0.2), MORTAR)
    return b.finish(name, coll, bevel=0.014, seg=2)


def outer():
    """Quoins: per course a big dressed block, alternately long on the front face (z = 0) and on the side face (x = 0), standing 0.03
    proud of both and chamfered on the arris (bevel); the plinth and the cornice wrap the corner."""
    b = Builder(seed=12)
    for k, (y0, y1) in enumerate(zip(ROWS, ROWS[1:])):
        lo, sh, out = 0.46, 0.26, 0.03
        x0, z0 = (-lo, -sh) if k % 2 == 0 else (-sh, -lo)
        b.box(((x0 + out) / 2, (y0 + y1) / 2, (z0 + out) / 2), ((out - x0) / 2 - J, 0, 0), (0, (y1 - y0) / 2 - J, 0), (0, 0, (out - z0) / 2 - J), DRESSED)
    for y0, y1, o in [PLINTH] + CORNICE:
        b.box(((-0.5 + o) / 2, (y0 + y1) / 2, (-0.5 + o) / 2), ((o + 0.5) / 2 - J, 0, 0), (0, (y1 - y0) / 2 - J, 0), (0, 0, (o + 0.5) / 2 - J), DRESSED)
    return b.finish('outer', coll, bevel=0.03, seg=2)


def inner():
    """An engaged round column in the concave corner (twelve sides), with a square base on the plinth and a capital under the cornice."""
    b = Builder(seed=13)
    c, R = 0.04, 0.11
    b.log((c, PLINTH[1], c), (c, CORNICE[0][0] - 0.1, c), R, DRESSED, 12, DRESSED)
    b.box((0.08, PLINTH[1] / 2 + 0.03, 0.08), (0.16, 0, 0), (0, PLINTH[1] / 2 + 0.03, 0), (0, 0, 0.16), DRESSED)            # base
    b.box((0.06, PLINTH[1] + 0.03, 0.06), (0.13, 0, 0), (0, 0.03, 0), (0, 0, 0.13), DRESSED)                              # torus step
    b.log((c, CORNICE[0][0] - 0.1, c), (c, CORNICE[0][0] - 0.04, c), R + 0.02, DRESSED, 12, DRESSED)                     # necking
    b.box((0.08, CORNICE[0][0] - 0.02, 0.08), (0.16, 0, 0), (0, 0.04, 0), (0, 0, 0.16), DRESSED)                          # abacus
    return b.finish('inner', coll, bevel=0.012, seg=2)


def door():
    b = Builder(seed=14)
    O = 0.32                      # the opening's half width
    SPRING = 1.0                  # where the arch springs
    VT = 0.14                     # the voussoirs' depth (radially)
    RA = 2 * O                    # an equilateral pointed arch: each arc's radius is the span, its centre the other springing point
    apex = SPRING + math.sqrt(RA * RA - O * O)

    def arch_x(y):
        """half width of the arch's outer edge at height y (0 above it)"""
        if y <= SPRING:
            return O + VT
        h, rr = y - SPRING, RA + VT
        return max(0.0, math.sqrt(rr * rr - h * h) - O) if h < rr else 0.0

    # jambs: dressed blocks through the cell, chamfered by the bevel, from the plinth to the springing; plinth blocks beside them
    for side in (-1, 1):
        for k, (y0, y1) in enumerate(zip(ROWS, ROWS[1:])):
            if y0 >= SPRING:
                break
            ya, yb, wide = y0, min(y1, SPRING), 0.2 if k % 2 == 0 else 0.15
            b.box((side * (O + wide / 2), (ya + yb) / 2, 0), (wide / 2 - J, 0, 0), (0, (yb - ya) / 2 - J, 0), (0, 0, 0.51), DRESSED)
        b.box((side * (O + 0.09), PLINTH[1] / 2, 0), (0.09 - J, 0, 0), (0, PLINTH[1] / 2 - J, 0), (0, 0, 0.5 + PLINTH[2]), DRESSED)
    # the pointed arch: four voussoirs a side and a keystone at the apex, through the cell
    n = 4
    for side in (-1, 1):
        cx = -side * O                    # this arc's centre: the other springing point
        a0 = math.pi if side < 0 else 0.0
        a_top = math.acos(O / RA) if side > 0 else math.pi - math.acos(O / RA)
        sg = 1 if a_top > a0 else -1
        for i in range(n):
            t0, t1 = a0 + (a_top - a0) * i / n + 0.01 * sg, a0 + (a_top - a0) * (i + 1) / n - 0.01 * sg
            ring = lambda t, rr, zz: (cx + math.cos(t) * rr, SPRING + math.sin(t) * rr, zz)
            A = [ring(t0, RA, -0.51), ring(t1, RA, -0.51), ring(t1, RA + VT, -0.51), ring(t0, RA + VT, -0.51)]
            Bq = [(p[0], p[1], 0.51) for p in A]
            sd = b.rnd.random()
            for f in ([A[0], A[1], A[2], A[3]], [Bq[3], Bq[2], Bq[1], Bq[0]], [A[0], Bq[0], Bq[1], A[1]], [A[1], Bq[1], Bq[2], A[2]], [A[2], Bq[2], Bq[3], A[3]], [A[3], Bq[3], Bq[0], A[0]]):
                b._face(f, DRESSED, sd, (0, 0, 1))
    b.box((0, apex + 0.06, 0), (0.07, 0, 0), (0, 0.12, 0), (0, 0, 0.52), DRESSED)                                       # keystone
    # walling on both faces, cut round the arch; plinth and cornice across both faces
    def segs(y0, y1):
        if y1 <= SPRING:
            return [(-0.5, -O - 0.2), (O + 0.2, 0.5)]
        hw = max(arch_x(y0), arch_x((y0 + y1) / 2), arch_x(y1))
        return [(-0.5, -hw), (hw, 0.5)] if hw > 0 else [(-0.5, 0.5)]
    for zf, turn in ((0.5, 1), (-0.5, -1)):
        ashlar(b, segs, zf, turn, 0.12)
        for y0, y1, out in [PLINTH] + CORNICE:
            for s0, s1 in (((-0.5, -O - 0.18), (O + 0.18, 0.5)) if y1 <= PLINTH[1] + 1e-6 else ((-0.5, 0.5),)):
                b.box(((s0 + s1) / 2, (y0 + y1) / 2, zf + turn * (out - 0.12) / 2), ((s1 - s0) / 2 - J, 0, 0), (0, (y1 - y0) / 2 - J, 0), (0, 0, (out + 0.12) / 2), DRESSED)
    # the dark core between the faces over the arch
    b.box((0, (apex + CORNICE[0][0]) / 2, 0), (0.5, 0, 0), (0, (CORNICE[0][0] - apex) / 2 + 0.1, 0), (0, 0, 0.36), MORTAR)
    return b.finish('door', coll, bevel=0.014, seg=2)


def cap():
    """Flagstones over a wall cell: four uneven slabs, a little proud and uneven."""
    b = Builder(seed=15)
    r = b.rnd
    zs = [-0.5, -0.5 + 0.4 + 0.2 * r.random(), 0.5]
    for z0, z1 in zip(zs, zs[1:]):
        xs = [-0.5, -0.5 + 0.35 + 0.3 * r.random(), 0.5]
        for a, c in zip(xs, xs[1:]):
            t = 0.04 + 0.02 * r.random()
            b.box(((a + c) / 2, H + t / 2 - 0.03, (z0 + z1) / 2), ((c - a) / 2 - J, 0, 0), (0, t / 2, (r.random() - 0.5) * 0.01), (0, 0, (z1 - z0) / 2 - J), CAPT)
    b.box((0, H - 0.05, 0), (0.5, 0, 0), (0, 0.035, 0), (0, 0, 0.5), MORTAR)
    return b.finish('cap', coll, bevel=0.01, seg=1)


objs = [wall('wall', 1), wall('wall2', 2), wall('wall3', 3), outer(), inner(), door(), cap()]
SAVE = (sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else globals().get('SAVE'))
if SAVE:
    bpy.ops.wm.save_as_mainfile(filepath=SAVE)
result = {o.name: len(o.data.polygons) for o in objs}
