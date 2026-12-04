# Spike #518, v2 (the user, 2026-12-04: "completely free to design these new"): a woodland road bridge modelled in Blender, on the
# footprint of bridge.ts's road bridge on `?r3d=pond&pond=1` (deck rect 1 x 3 tiles along x, grown half a tile at both ends: 2 x 3,
# walking top 0.14 over the ground). Design: a sturdy log bridge. Three heavy round stringers rest on squared sills at both banks;
# thick planks across them, nailed (iron heads over every stringer); a trestle of two posts with an X brace at each end, down into the bed;
# a low handrail on both sides (corner posts with pointed caps, a middle post, a top and a lower rail, rope lashings) that flares
# outward at the ends; a sloping plank ramp down to the ground at both ends.
# Origin: the deck's centre on the ground. Tags: 0 plank, 1 timber (stringers, sills, braces), 2 pole (posts, rails),
# 3 fresh cut, 4 dark plank, 5 rope, 6 iron.
# Run: blender --background --python bridge.py -- <out.blend>, or exec() in the GUI with SRC and SAVE set.
import bpy, math, os, sys
from mathutils import Vector
exec(open(os.path.join(os.path.dirname(os.path.abspath(globals().get('SRC') or __file__)), 'envlib.py')).read())

PLANK, TIMBER, POLE, CUT, DARK, ROPE, IRON = range(7)
L, W, TOP = 1.0, 1.5, 0.14          # half length (along x), half width, deck top
PTH = 0.05                         # plank thickness
coll = fresh_scene()
b = Builder(seed=5181)
r = b.rnd
ev = lambda f: (r.random() * 2 - 1) * f
STR = (-1.05, 0.0, 1.05)            # the stringers across the way
SR = 0.075                          # their radius
str_top = TOP - PTH

# Planks: one board each across the whole width, a little uneven in length, height and turn; iron nail heads over every stringer.
x = -L
widths = []
while sum(widths) < 2 * L:
    widths.append(0.19 + 0.08 * r.random())
fit = 2 * L / sum(widths)
for w0 in widths:
    w = w0 * fit; gap = 0.014 + 0.012 * r.random()
    a, c = -W - 0.02 - 0.06 * r.random(), W + 0.02 + 0.06 * r.random()
    half = (c - a) / 2
    turn = ev(min(0.025, 0.4 * gap / half))  # never so far that an end closes the gap or doubles it
    y = TOP - r.random() * 0.008 - PTH / 2
    tag = DARK if r.random() < 0.2 else PLANK
    cx = x + w / 2
    b.box((cx, y, (a + c) / 2), (math.sin(turn) * half, 0, math.cos(turn) * half), (0, PTH / 2, 0), (math.cos(turn) * (w - gap) / 2, 0, -math.sin(turn) * (w - gap) / 2), tag, CUT)
    for sz in STR:
        for dx in (-0.05, 0.05):
            if w > 0.16:
                b.box((cx + dx * (w / 0.22), y + PTH / 2 + 0.004, sz + ev(0.02)), (0.012, 0, 0), (0, 0.006, 0), (0, 0, 0.012), IRON)
    x += w

# Stringers: three round logs along the way, resting on the sills past the deck's ends.
for sz in STR:
    b.log((-L - 0.22, str_top - SR, sz + ev(0.03)), (L + 0.22, str_top - SR + ev(0.01), sz + ev(0.03)), SR, TIMBER, 8, CUT, twist=r.random())

# Sills: a squared timber across the way at each bank, under the stringers' ends.
for side in (-1, 1):
    b.box((side * (L + 0.12), str_top - 2 * SR - 0.05, 0), (0, 0, W + 0.18), (0, 0.05, 0), (0.08, 0, 0), TIMBER, CUT)

# Trestles at both ends, inside the banks: two posts down into the bed with an X brace between them under the stringers.
for px in (-L + 0.14, L - 0.14):
    for side in (-1, 1):
        pz = side * (W + 0.07)
        b.log((px, -1.4, pz), (px, str_top - 2 * SR - 0.02, pz), 0.055, TIMBER, 8, CUT, taper=0.95, twist=r.random())
    yb, yt = -0.9, str_top - 2 * SR - 0.06
    for s0 in (-1, 1):
        b.log((px + 0.06, yb, s0 * (W + 0.07)), (px + 0.06, yt, -s0 * (W + 0.07)), 0.03, TIMBER, 6, CUT, twist=0.3)
    # a cap beam over the posts under the stringers
    b.box((px, str_top - 2 * SR - 0.035, 0), (0, 0, W + 0.12), (0, 0.035, 0), (0.06, 0, 0), TIMBER, CUT)

# Handrails: posts at the corners (pointed caps) and the middle on both sides, a top and a lower rail, flaring outward at the ends.
RAIL_H, LOW_H = 0.34, 0.17
for side in (-1, 1):
    z = side * (W + 0.03)
    for k, px in enumerate((-L + 0.06, 0.0, L - 0.06)):
        corner = k != 1
        top = TOP + RAIL_H + (0.08 if corner else 0.02)
        b.log((px, -0.25 if corner else TOP - PTH, z), (px, top, z), 0.05 if corner else 0.04, POLE, 8, CUT, twist=r.random(), cap_b=not corner)
        if corner:
            # the pointed cap: a short cone of eight faces
            apex = Vector((px, top + 0.07, z))
            ring = [Vector((px + math.cos(t) * 0.04, top, z + math.sin(t) * 0.05)) for t in [i * math.pi / 4 for i in range(8)]]
            sd = r.random()
            for i in range(8):
                b._face([ring[(i + 1) % 8], ring[i], apex], CUT, sd, (0, 1, 0))
        # rope lashings where the rails meet the post
        for hy in (RAIL_H, LOW_H):
            b.log((px, TOP + hy - 0.03, z), (px, TOP + hy + 0.03, z), 0.058 if corner else 0.048, ROPE, 8, ROPE, twist=0.2)
    for hy, rr in ((RAIL_H, 0.034), (LOW_H, 0.027)):
        b.log((-L + 0.06, TOP + hy + ev(0.01), z), (L - 0.06, TOP + hy + ev(0.01), z), rr, POLE, 7, CUT, twist=r.random())
        # the flare: a rail from the corner post outward and down to a stub post on the bank
        for end in (-1, 1):
            b.log((end * (L - 0.06), TOP + hy, z), (end * (L + 0.42), TOP + hy * 0.45, z + side * 0.22), rr, POLE, 7, CUT, twist=r.random())
    for end in (-1, 1):
        b.log((end * (L + 0.42), -0.2, z + side * 0.22), (end * (L + 0.42), TOP + RAIL_H * 0.45 + 0.05, z + side * 0.22), 0.035, POLE, 8, CUT, twist=r.random())

# Ramps: four sloping boards at each end, from the deck's end down to the ground.
for side in (-1, 1):
    reach = 0.3; hi = TOP - PTH - 0.004; run = reach + 0.05; fall = 0.012 - hi; ln = math.hypot(run, fall)
    s = Vector((side * run / ln, fall / ln, 0)); n = Vector((-side * fall / ln, run / ln, 0))
    edges = [-W + 0.02, -0.72, 0.02, 0.74, W - 0.02]
    for a, c in zip(edges, edges[1:]):
        cen = Vector((side * (L - 0.05), hi, (a + c) / 2)) + s * (ln / 2) - n * (PTH / 2)
        b.box(cen, (0, 0, (c - a) / 2 - 0.012), n * (PTH / 2), s * (ln / 2), PLANK if r.random() < 0.7 else DARK, CUT)

o = b.finish('bridge', coll, bevel=0.008)
SAVE = (sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else globals().get('SAVE'))
if SAVE:
    bpy.ops.wm.save_as_mainfile(filepath=SAVE)
result = {'verts': len(o.data.vertices), 'faces': len(o.data.polygons)}
