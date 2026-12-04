# Spike #518: a modular kit for the dungeon's laid-stone walls, modelled in Blender. Sized to the tile grid (1 unit = 1 tile) and the
# ordinary wall (2 tiles tall); the courses are blocks.ts's (edges 0, 10, 21, 29, 41, 52, 64 stone px down from the top, 32 px a tile;
# course 2 the frieze, standing forward). Game axes, every piece in its own frame (the layout code turns it by quarter turns):
#   wall   one cell edge: x -0.5..0.5, the wall cell behind (z < 0), the floor in front (z > 0), face at z = 0.
#   outer  a convex vertex at the origin: the wall cell in x < 0, z < 0, faces at z = 0 and x = 0. Bonded quoins over the two walls' ends.
#   inner  a concave vertex at the origin: the floor in x > 0, z > 0, walls behind both. A pilaster in the corner.
#   door   a door cell centred on the origin, the way along z: jambs, a round arch, walling above it on both faces, a cap.
#   cap    a wall cell's top: capping slabs over x, z -0.5..0.5 at y = 2.
# Tags: 0 brown, 1 grey, 2 sandstone, 3 mortar (the dark behind the joints), 4 cap stone, 5 dressed sandstone (quoins, arch, jambs).
import bpy, math, os, sys
exec(open(os.path.join(os.path.dirname(os.path.abspath(globals().get('SRC') or __file__)), 'envlib.py')).read())

BROWN, GREY, SAND, MORTAR, CAPT, DRESSED = range(6)
H = 2.0
EDGES = [0, 10, 21, 29, 41, 52, 64]
COURSES = [(H - b / 32, H - a / 32) for a, b in zip(EDGES, EDGES[1:])]   # (y0, y1) per course, top first
FRIEZE = 2
JOINT = 0.012     # half the mortar joint (tiles)
STEP = 0.045      # a level (sunk, flush, raised) as blocks.ts's LEVEL_STEP
DEEP = 0.32       # how far a block reaches into the wall
coll = fresh_scene()


def stone_tag(r):
    x = r.random()
    return BROWN if x < 0.5 else GREY if x < 0.77 else SAND


def course_blocks(b, x0, x1, k, z_face=0.0, phase=0.0):
    """One course of blocks along x0..x1 with its face at z_face (facing +z)."""
    r = b.rnd
    y0, y1 = COURSES[k]
    xs = [x0]
    x = x0 + (phase + 0.17 * k * 2.3) % 0.4 + 0.2
    while x < x1 - 0.18:
        xs.append(x); x += 0.36 + 0.42 * r.random()
    xs.append(x1)
    for a, c in zip(xs, xs[1:]):
        lvl = [-1, 0, 0, 0, 1][int(r.random() * 5)]
        front = z_face + (0.0 if k == FRIEZE else -0.05 + (lvl - 1) * STEP * 0.5)
        tilt = (r.random() * 2 - 1) * 0.012
        ya, yb = y0 + JOINT, y1 - JOINT
        cz = front - DEEP / 2
        b.box(((a + c) / 2, (ya + yb) / 2, cz + tilt), ((c - a) / 2 - JOINT, 0, 0), (0, (yb - ya) / 2, tilt), (0, 0, DEEP / 2), DRESSED if k == FRIEZE else stone_tag(r))


def mortar(b, x0, x1, z_face=0.0):
    """The dark bed behind the joints, from the floor to the top."""
    b.box(((x0 + x1) / 2, H / 2, z_face - 0.14 - 0.2), ((x1 - x0) / 2, 0, 0), (0, H / 2 - 0.002, 0), (0, 0, 0.2), MORTAR)


def wall():
    b = Builder(seed=1)
    for k in range(len(COURSES)):
        course_blocks(b, -0.5, 0.5, k, phase=0.13)
    mortar(b, -0.5, 0.5)
    return b.finish('wall', coll, bevel=0.012)


def quoins(b, k, r):
    """The quoin of course k at a convex corner (the origin), alternately long on the front face and on the side face."""
    y0, y1 = COURSES[k]
    ya, yb = y0 + JOINT, y1 - JOINT
    long_, short, out = 0.42, 0.26, 0.025
    if k % 2 == 0:
        x0, x1, z0, z1 = -long_, out, -short, out
    else:
        x0, x1, z0, z1 = -short, out, -long_, out
    b.box(((x0 + x1) / 2, (ya + yb) / 2, (z0 + z1) / 2), ((x1 - x0) / 2, 0, 0), (0, (yb - ya) / 2, 0), (0, 0, (z1 - z0) / 2), DRESSED)


def outer():
    b = Builder(seed=2)
    for k in range(len(COURSES)):
        quoins(b, k, b.rnd)
    return b.finish('outer', coll, bevel=0.014)


def inner():
    """A square pilaster in the concave corner, with a base and a capital; its blocks bonded into both walls."""
    b = Builder(seed=3)
    s = 0.13
    b.box((s / 2, 0.08, s / 2), (s / 2 + 0.04, 0, 0), (0, 0.08, 0), (0, 0, s / 2 + 0.04), DRESSED)          # base
    for k in range(len(COURSES)):
        y0, y1 = COURSES[k]
        ya, yb = max(y0 + JOINT, 0.16 + JOINT), y1 - JOINT
        if yb <= ya:
            continue
        w = s + (0.06 if k % 2 == 0 else 0.0)
        b.box((w / 2 - 0.01, (ya + yb) / 2, s / 2 - 0.01 + (0.0 if k % 2 == 0 else 0.03)), (w / 2 + 0.01, 0, 0), (0, (yb - ya) / 2, 0), (0, 0, s / 2 + 0.01 + (0.0 if k % 2 == 0 else 0.03)), DRESSED)
    b.box((s / 2, H - 0.05, s / 2), (s / 2 + 0.05, 0, 0), (0, 0.05, 0), (0, 0, s / 2 + 0.05), DRESSED)        # capital
    return b.finish('inner', coll, bevel=0.012)


def door():
    b = Builder(seed=4)
    J = 0.15                      # jamb width
    R = 0.5 - J                   # the opening's half width = the arch's radius
    SPRING = 1.15                 # where the arch starts
    VT = 0.15                     # the voussoirs' depth (radially)
    # jambs: dressed blocks the whole depth of the cell, course by course
    for side in (-1, 1):
        x_in = side * R
        for k in range(len(COURSES)):
            y0, y1 = COURSES[k]
            if y0 >= SPRING:
                continue
            ya, yb = y0 + JOINT, min(y1, SPRING) - JOINT
            b.box((x_in + side * J / 2, (ya + yb) / 2, 0), (J / 2 - JOINT / 2, 0, 0), (0, (yb - ya) / 2, 0), (0, 0, 0.5), DRESSED)
    # the arch: seven voussoirs through the cell, the middle one the keystone (taller)
    n = 7
    for i in range(n):
        a0, a1 = math.pi * i / n + 0.012, math.pi * (i + 1) / n - 0.012
        r1 = R + VT + (0.05 if i == n // 2 else 0.0)
        pts = []
        for zz in (-0.5, 0.5):
            for a, rr in ((a0, R), (a1, R), (a1, r1), (a0, r1)):
                pts.append((-math.cos(a) * rr, SPRING + math.sin(a) * rr, zz))
        A, Bq = pts[:4], pts[4:]
        for f in ([A[0], A[1], A[2], A[3]], [Bq[3], Bq[2], Bq[1], Bq[0]], [A[0], Bq[0], Bq[1], A[1]], [A[1], Bq[1], Bq[2], A[2]], [A[2], Bq[2], Bq[3], A[3]], [A[3], Bq[3], Bq[0], A[0]]):
            b._face(f, DRESSED, b.rnd.random(), (0, 0, 1))
    # walling above the arch up to the top, on both faces: the courses that lie over the springing, cut round the arch by their blocks
    for zf in (0.5, -0.5):
        for k in range(len(COURSES)):
            y0, y1 = COURSES[k]
            if y1 <= SPRING:
                continue
            ya, yb = y0 + JOINT, y1 - JOINT
            # the arch's outer half-width at this course's foot: blocks stay outside it
            hy = max(0.0, (ya + yb) / 2 - SPRING)
            reach = math.sqrt(max(0.0, (R + VT + 0.06) ** 2 - hy ** 2)) if hy < R + VT + 0.06 else 0.0
            for s0, s1 in ((-0.5, -reach), (reach, 0.5)) if reach > 0 else ((-0.5, 0.5),):
                if s1 - s0 < 0.05:
                    continue
                d = 0.12
                cz = zf - (d / 2 + 0.02) * (1 if zf > 0 else -1)   # the arch stands 0.02 proud of the walling
                b.box(((s0 + s1) / 2, (ya + yb) / 2, cz), ((s1 - s0) / 2 - JOINT, 0, 0), (0, (yb - ya) / 2, 0), (0, 0, d / 2), stone_tag(b.rnd))
    # the core between the faces above the arch (mortar), and the cap
    b.box((0, (SPRING + R + VT + H) / 2, 0), (0.5 - 0.01, 0, 0), (0, (H - SPRING - R - VT) / 2 + 0.03, 0), (0, 0, 0.5 - 0.15), MORTAR)
    return b.finish('door', coll, bevel=0.012)


def cap():
    """Capping slabs over a wall cell: two rows of slabs, a little proud and uneven."""
    b = Builder(seed=5)
    r = b.rnd
    for z0, z1 in ((-0.5, 0.0), (0.0, 0.5)):
        xs = [-0.5, -0.5 + 0.35 + 0.3 * r.random(), 0.5]
        for a, c in zip(xs, xs[1:]):
            t = 0.05 + 0.02 * r.random()
            b.box(((a + c) / 2, H + t / 2 - 0.04, (z0 + z1) / 2), ((c - a) / 2 - JOINT, 0, 0), (0, t / 2, 0), (0, 0, (z1 - z0) / 2 - JOINT), CAPT)
    b.box((0, H - 0.05, 0), (0.5, 0, 0), (0, 0.04, 0), (0, 0, 0.5), MORTAR)
    return b.finish('cap', coll, bevel=0.01)


objs = [wall(), outer(), inner(), door(), cap()]
SAVE = (sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else globals().get('SAVE'))
if SAVE:
    bpy.ops.wm.save_as_mainfile(filepath=SAVE)
result = {o.name: len(o.data.polygons) for o in objs}
