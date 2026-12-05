# The Blender source of the Ranger's bows and their string (#486): the parts `bow` (the recurve), `longbow` and `string` of the gear skin.
#   ~/opt/blender-5.2.5-linux-x64/blender --background --python client/scripts/blender/gear/bow.py
# writes client/assets-src/gear/bow.blend and bow.json (export-skin.py runs at the end). Frames (client/src/render3d/gear/shapes.ts):
# - bow, longbow: the hand grips at the origin, the upper limb along +y, the bow in the y-z plane, its back to +z, the string on -z. The
#   riser and its fittings on `bowGrip`; each limb goes over from `bowGrip` at ROOT to `bowUp` / `bowLow` at its tip (a smooth step).
# - string: the nock joint at the origin, the upper half along +y on `stringUp`, the lower on `stringLow`, each 0.5 long (`GEAR_BUILD.stringHalf`).
# The measures printed at the end are `BOW` in shapes.ts.
import bpy, math, os
HERE = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE, '..', 'lib.py')).read())
exec(open(os.path.join(HERE, 'common.py')).read())

NO = (False, False)
def bow(S):
    """One bow from its measures S. Every piece is built for the upper limb and again, mirrored, for the lower."""
    zc, wx, wt, tipy, root = curve(S['line']), curve(S['wide']), curve(S['thick']), S['tip'], S['root']
    def bone(p):
        w = sstep(0, 1, (abs(p.y) - root) / (tipy - root))
        return {'bowGrip': 1 - w, 'bowUp' if p.y > 0 else 'bowLow': w}
    C = lambda y: V(0, y, zc(abs(y)))
    def run(ys, tag, proud=0.0, g=0, n=8, e=2.4, tongue=0.0):
        """A stretch of the stave through the heights ys, `proud` of it (a number or one per height); tongue: its last ring runs out in two points on back and belly."""
        cs = [C(y) for y in ys]; pr = proud if isinstance(proud, (list, tuple)) else [proud] * len(ys)
        rings = [oval(c, n1, n2, wx(abs(y)) + d, wt(abs(y)) + d, n, e) for c, (n1, n2, _), y, d in zip(cs, frames(cs, X), ys, pr)]
        if tongue:
            t = frames(cs, X)[-1][2]
            rings[-1] = [pt + t * (tongue * math.sin(2 * pi * j / n) ** 2) for j, pt in enumerate(rings[-1])]
        return skin(rings, tag, g=g, bone=bone, caps=NO)      # every end is inside its neighbour
    def spiral(s, y0, y1, turns, half, proud):
        """A thin gold band wound round the limb: a ribbon lying on it."""
        N = int(turns * 10); rings = []
        for k in range(N + 1):
            y = y0 + (y1 - y0) * k / N; a = 2 * pi * turns * k / N * s; row = []
            for o in (-half, half):
                c = C(s * (y + o)); t = (C(s * (y + o + 0.002)) - C(s * (y + o - 0.002))).normalized(); n2 = t.cross(X)
                f = lambda x: math.copysign(abs(x) ** (2 / 2.4), x)
                row.append(c + X * ((wx(y) + proud) * f(math.cos(a))) + n2 * ((wt(y) + proud) * f(math.sin(a))))
            rings.append(row)
        return skin(rings, GILT, bone=bone, closed=False, out=lambda c: c - C(c.y))
    P = []
    g0, g1 = S['grip']
    ys = [g0 + (g1 - g0) * k / 6 for k in range(7)]
    P.append(run(ys, WRAP, [0.0012 + 0.0012 * abs(2 * k / 6 - 1) ** 2 for k in range(7)], n=10, e=2.2))
    for s in (1, -1):
        m = lambda *ys: [s * y for y in ys]
        P.append(run(m(*S['wood']), S['mat']))
        for y0, y1, pr in S['rings']:                       # plain gold rings
            P.append(run(m(y0, y0 + 0.0015, y1 - 0.0015, y1), GILT, [0.0003, pr, pr, 0.0003], n=8))
        for ys, pr, tongue in S['carved']:                  # the carved gold fittings
            P.append(run(m(*ys), GILT, pr, g=1, n=10, tongue=tongue))
        for y0, y1, turns in S['spirals']: P.append(spiral(s, y0, y1, turns, 0.0032, 0.0019))
        # the tip cap: horn curling forward past the nock, its point gold; a small gold spur on the string's side
        hook = cat(S['hook'], 3); n = len(hook); cut = int(n * S['gold'])
        cs = [V(0, s * y, z) for y, z, _, _ in hook]; secs = [(a, b, 2.2) for _, _, a, b in hook]
        P.append(tube(cs[:cut + 1], secs[:cut + 1], X, HORN, 8, bone=bone, caps=NO))
        if cut < n - 1: P.append(tube(cs[cut:], [(a + 0.0006, b + 0.0006, e) for a, b, e in secs[cut:]], X, GILT, 8, g=1, bone=bone, caps=NO))
        if S['spur']:
            y, z, l = S['spur']; a = V(0, s * y, z)
            P.append(tube([a, a + V(0, s * 0.35, -1) * (l * 0.5), a + V(0, s * 0.75, -1).normalized() * l], [(0.005, 0.005), (0.0036, 0.0036), (0.0004, 0.0004)], X, GILT, 6, bone=bone, caps=NO))
    return join(*P)

RECURVE = dict(
    mat=WOOD, tip=0.555, root=0.168, rest=0.0237, grip=(-0.052, 0.052),
    # the middle line (y, z): the grip set back between the fittings, the limbs swinging to the string's side, the last of them forward again
    line=[(0, 0), (0.03, 0.001), (0.056, 0.005), (0.10, 0.02), (0.16, 0.031), (0.25, 0.027), (0.33, 0.002), (0.415, -0.05), (0.48, -0.105), (0.53, -0.145), (0.555, -0.16), (0.58, -0.166)],
    wide=[(0, 0.0125), (0.052, 0.0135), (0.11, 0.0155), (0.18, 0.0165), (0.35, 0.015), (0.52, 0.0115), (0.56, 0.0105)],
    thick=[(0, 0.0155), (0.052, 0.0165), (0.11, 0.014), (0.18, 0.0105), (0.4, 0.008), (0.56, 0.0068)],
    wood=[0.15, 0.20, 0.25, 0.30, 0.35, 0.40, 0.45, 0.50, 0.535],
    rings=[(0.049, 0.058, 0.0032)],
    carved=[([0.057, 0.066, 0.082, 0.098, 0.114, 0.13, 0.146, 0.162], [0.0012, 0.0046, 0.0042, 0.0018, 0.005, 0.0046, 0.0024, 0.0006], 0),
            ([0.198, 0.203, 0.217, 0.222], [0.0004, 0.0036, 0.0036, 0.0004], 0), ([0.256, 0.26, 0.272, 0.276], [0.0004, 0.003, 0.003, 0.0004], 0),
            ([0.514, 0.519, 0.535, 0.551, 0.557], [0.0004, 0.003, 0.0018, 0.0034, 0.0024], 0)],
    spirals=[(0.30, 0.495, 4.5)],
    # the tip cap's path (y, z, half width, half thickness), and the share of it from where it is gold
    hook=[(0.545, -0.155, 0.0108, 0.0074), (0.562, -0.162, 0.0126, 0.0092), (0.577, -0.158, 0.011, 0.0086), (0.589, -0.146, 0.0094, 0.0076), (0.596, -0.13, 0.0068, 0.0056), (0.598, -0.112, 0.0008, 0.0008)],
    gold=0.7, spur=(0.564, -0.169, 0.014),
)
LONGBOW = dict(
    mat=YEW, tip=0.84, root=0.13, rest=0.0258, grip=(-0.085, 0.085),
    line=[(0, 0), (0.085, -0.002), (0.25, -0.016), (0.45, -0.047), (0.65, -0.088), (0.78, -0.117), (0.84, -0.13), (0.87, -0.136)],
    wide=[(0, 0.017), (0.085, 0.0175), (0.3, 0.016), (0.6, 0.013), (0.84, 0.0092)],
    thick=[(0, 0.0185), (0.085, 0.0185), (0.3, 0.0165), (0.6, 0.0125), (0.84, 0.0088)],
    wood=[0.075, 0.13, 0.2, 0.28, 0.36, 0.44, 0.52, 0.60, 0.68, 0.76, 0.815],
    rings=[(0.083, 0.094, 0.003), (0.112, 0.120, 0.002), (0.76, 0.768, 0.0018), (0.804, 0.816, 0.0026)],
    carved=[], spirals=[],
    hook=[(0.81, -0.1235, 0.0098, 0.0094), (0.832, -0.1285, 0.0102, 0.0098), (0.846, -0.131, 0.0072, 0.007), (0.858, -0.133, 0.0086, 0.0082), (0.868, -0.1345, 0.0052, 0.005), (0.874, -0.1355, 0.0008, 0.0008)],
    gold=2, spur=None,
)

def string():
    """Two halves from the nock joint: a cord of two strands twisted (a flat section turning as it goes), the serving round the joint."""
    H, r, rs, sv, step = 0.5, 0.007, 0.0088, 0.06, 0.02
    ys = sorted(set([round(-H + step * k, 4) for k in range(int(2 * H / step) + 1)] + [-sv - 0.012, -sv, sv, sv + 0.012]))
    rings = []
    for y in ys:
        on = abs(y) <= sv + 1e-6; a = y / step * pi / 4
        u, w = V(math.cos(a), 0, math.sin(a)), V(-math.sin(a), 0, math.cos(a))
        rings.append(oval(V(0, y, 0), u, w, rs if on else r, rs if on else r * 0.72, 6))
    return skin(rings, STRING, g=lambda i, j, pt: 1 if abs(pt.y) <= sv + 1e-6 else 0,
                bone=lambda p: {'stringUp': 1} if p.y > 1e-6 else {'stringLow': 1} if p.y < -1e-6 else {'stringUp': 0.5, 'stringLow': 0.5})

save('bow', {'bow': (bow(RECURVE), 'bowGrip'), 'longbow': (bow(LONGBOW), 'bowGrip'), 'string': (string(), 'stringUp', 80)})
for k, S in (('bow', RECURVE), ('longbow', LONGBOW)):
    zc = curve(S['line']); t = S['tip']; h = 0.30 if k == 'bow' else 0.36      # the hinge: far enough in that the drawn string's halves grow no more than a fifth
    print(f"BOW.{k}: tipUp [0, {t}, {round(zc(t), 4)}], rest [{S['rest']}, 0.056, 0], nock [0, 0.056, {round(zc(t), 4)}], hinge [0, {h}, {round(zc(h), 4)}], root {S['root']}")
