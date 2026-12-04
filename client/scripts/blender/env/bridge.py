# Spike #518: the woodland's wooden road bridge modelled in Blender, the footprint of bridge.ts's road bridge on `?r3d=pond&pond=1`
# (deck rect 1 x 3 tiles along x, grown half a tile at both ends: 2 x 3, top 0.14 over the ground). Origin: the deck's centre on the
# ground. Tags: 0 plank, 1 timber (beams, cross logs), 2 pole (posts, kerbs), 3 fresh cut, 4 dark plank, 5 rope.
# Run in Blender (GUI through MCP, or headless): exec(open('<this file>').read()) with SAVE set to the .blend path, or
#   blender --background --python bridge.py -- <out.blend>
import bpy, math, os, sys
from mathutils import Vector
exec(open(os.path.join(os.path.dirname(os.path.abspath(globals().get('SRC') or __file__)), 'envlib.py')).read())

PLANK, TIMBER, POLE, CUT, DARK, ROPE = range(6)
L, W, TOP = 1.0, 1.5, 0.14          # half length (along x), half width, deck top
PTH = 0.04                         # plank thickness
coll = fresh_scene()
b = Builder(seed=518)
r = b.rnd
ev = lambda f: (r.random() * 2 - 1) * f

# Planks: rows across the way, mostly two boards butted over an inner beam (at z = +-0.5), worn a little: each sits at its own
# height, turns a hair, and its ends stick out unevenly.
x = -L
widths = []
while sum(widths) < 2 * L:
    widths.append(0.17 + 0.1 * r.random())
fit = 2 * L / sum(widths)
for w0 in widths:
    w = w0 * fit; gap = 0.012 + 0.018 * r.random()
    joint = 0.5 * (1 if r.random() < 0.5 else -1)
    boards = [(-W - 0.05 * r.random(), W + 0.05 * r.random())] if r.random() < 0.2 else [(-W - 0.05 * r.random(), joint), (joint, W + 0.05 * r.random())]
    for a, c in boards:  # a board turns never so far that an end closes the gap or doubles it
        half = (c - a) / 2 - 0.004; turn = ev(min(0.03, 0.4 * gap / half)); y = TOP - r.random() * 0.006 - PTH / 2
        tag = DARK if r.random() < 0.18 else PLANK
        b.box((x + w / 2, y, (a + c) / 2), (math.sin(turn) * half, 0, math.cos(turn) * half), (0, PTH / 2, 0), (math.cos(turn) * (w - gap) / 2, 0, -math.sin(turn) * (w - gap) / 2), tag, CUT)
    x += w

# Ramps: three sloping boards at each end, from under the last plank down to the ground.
for side in (-1, 1):
    reach = 0.27 + 0.07 * r.random(); hi = TOP - PTH - 0.004; run = reach + 0.04; fall = 0.012 - hi; ln = math.hypot(run, fall)
    s = Vector((side * run / ln, fall / ln, 0)); n = Vector((-side * fall / ln, run / ln, 0))
    for a, c in ((-W, -0.5), (-0.5, 0.5), (0.5, W)):
        cen = Vector((side * (L - 0.04), hi, (a + c) / 2)) + s * (ln / 2) - n * (PTH / 2)
        b.box(cen, (0, 0, (c - a) / 2 - 0.01), n * (PTH / 2), s * (ln / 2), PLANK, CUT)

# Beams: square timber under the planks, outer two near the edges, two under the joints.
beam_top = TOP - 0.006 - PTH
for z in (-W + 0.17, -0.5, 0.5, W - 0.17):
    b.box((0, beam_top - 0.035, z + ev(0.015)), (L - 0.02, 0, 0), (0, 0.035, 0), (0, 0, 0.035), TIMBER, CUT)

# Cross logs (round) under the beams at both ends; posts (round, driven into the bed) at their ends, lashed with rope.
for px in (-L + 0.1, L - 0.1):
    ly = beam_top - 0.07 - 0.032
    b.log((px, ly, -W - 0.14), (px, ly, W + 0.14), 0.036, TIMBER, 7, CUT, twist=r.random())
    for side in (-1, 1):
        pz = side * (W + 0.095)
        head = TOP + 0.1 + 0.05 * r.random()
        tip = (px + ev(0.03), head, pz + ev(0.03))
        b.log((px, -1.6, pz), tip, 0.046, POLE, 7, CUT, taper=0.92, twist=r.random())
        # the lashing: a fat short ring round the post where the cross log meets it
        b.log((px, ly - 0.035, pz), (px, ly + 0.035, pz), 0.058, ROPE, 7, ROPE, twist=0.2)
# Kerb logs on the planks' ends at both edges, between the corner posts, notched onto the posts.
for side in (-1, 1):
    z = side * W
    b.log((-L + 0.06, TOP + 0.034, z), (L - 0.06, TOP + 0.034 + ev(0.012), z + ev(0.02)), 0.038, POLE, 7, CUT, twist=r.random())
    # iron straps over the kerb onto the planks, one at each end: a thin dark band
    for px in (-L + 0.3, L - 0.3):
        b.box((px, TOP + 0.034, z), (0.018, 0, 0), (0, 0.042, 0), (0, 0, 0.042), ROPE, ROPE)

o = b.finish('bridge', coll, bevel=0.007)
SAVE = (sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else globals().get('SAVE'))
if SAVE:
    bpy.ops.wm.save_as_mainfile(filepath=SAVE)
result = {'verts': len(o.data.vertices), 'faces': len(o.data.polygons)}
