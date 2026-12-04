# Shared by the Ranger's gear scripts (#486: bow.py, arrow.py, quiver.py, rapier.py, knife.py); each runs lib.py, then this file.
# Shapes are written in the GAME's axes (the frames of client/src/render3d/gear/shapes.ts's header) and turned into Blender's when the
# file is saved: game (x, y, z) = Blender (x, z, -y); 1 m is 1 builder unit.
# info: R the material (`GEAR_MAT`) * 0.18; G by the material (1 on carved gold or wood and on a tooled leather panel, steel 0 on the ridge
# to 1 at the edge, feather 0 at the quill to 1 at the rim, string 1 on the serving); B along the sweep (0 to 1); A 1, 0 on a dark inside.
# uv: (across the section, along the sweep) in builder units.
import bpy, math, os, sys
from mathutils import Vector
pi = math.pi
WOOD, YEW, WRAP, BAND, HORN, STRING, GUARD, STEEL, LEATHER, FEATHER, BRASS, GILT, SHAFT = 0, 1, 2, 3, 4, 5, 5.8, 6, 7, 8, 9, 9.2, 10
# look-sheet colours (lighter than the paint's, so dark wood and black leather can be told apart)
VIEW = {WOOD: (0.20, 0.12, 0.08, 1), YEW: (0.27, 0.17, 0.10, 1), WRAP: (0.05, 0.05, 0.06, 1), BAND: (0.50, 0.34, 0.20, 1), HORN: (0.11, 0.09, 0.09, 1),
        STRING: (0.70, 0.64, 0.50, 1), GUARD: (0.16, 0.17, 0.21, 1), STEEL: (0.66, 0.69, 0.74, 1), LEATHER: (0.13, 0.09, 0.07, 1), FEATHER: (0.035, 0.035, 0.045, 1),
        BRASS: (0.70, 0.55, 0.25, 1), GILT: (0.62, 0.46, 0.16, 1), SHAFT: (0.10, 0.07, 0.06, 1)}
V = lambda x, y, z: Vector((x, y, z))
X, Y, Z = V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)
ASSETS = os.path.normpath(os.path.join(HERE, '..', '..', '..', 'assets-src', 'gear'))

def sstep(a, b, x):
    t = min(1, max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t)

def cat(rows, k):
    """Rows of numbers made finer: k steps per span on a Catmull-Rom curve through them."""
    out = []; n = len(rows)
    for i in range(n - 1):
        p0, p1, p2, p3 = rows[max(0, i - 1)], rows[i], rows[i + 1], rows[min(n - 1, i + 2)]
        for s in range(k):
            t = s / k
            out.append(tuple(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t) for a, b, c, d in zip(p0, p1, p2, p3)))
    out.append(tuple(rows[-1])); return out

def curve(pts):
    """A smooth function through (x, value) points (x rising)."""
    d = cat(pts, 12)
    def f(x):
        if x <= d[0][0]: return d[0][1]
        for a, b in zip(d, d[1:]):
            if x <= b[0]: return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])
        return d[-1][1]
    return f

def oval(c, a, b, ra, rb, n, e=2.0):
    """A rounded section of n points round c in the plane of a and b; e 2 an ellipse, more a rounded box."""
    k = 2.0 / e; f = lambda x: math.copysign(abs(x) ** k, x)
    return [c + a * (max(ra, 2e-4) * f(math.cos(2 * pi * i / n))) + b * (max(rb, 2e-4) * f(math.sin(2 * pi * i / n))) for i in range(n)]

def frames(cs, side):
    """Per centre of a path: (n1 along `side`, n2, the tangent)."""
    out = []
    for i, c in enumerate(cs):
        t = (cs[min(len(cs) - 1, i + 1)] - cs[max(0, i - 1)]).normalized()
        n1 = (side - t * side.dot(t)).normalized(); out.append((n1, t.cross(n1), t))
    return out

HARD = []      # the points of skins whose every edge is hard (blades)
def skin(rings, tag, g=0, a=1, bone=None, closed=True, caps=(True, True), out=None, uv=None, hard=False):
    """A skin through rings of points (the same count each). g: info G, a number or f(i, j, point); a: info A; bone: f(point) -> {slot: weight}
    (None: the object's `ta_bone`); closed: the rings close; caps: an end face each; out: f(face middle) -> the way its front looks (an
    open sheet), else the whole skin is turned so its volume is positive; hard: every edge of it is a hard one."""
    p = Part(); n = len(rings); m = len(rings[0])
    cen = [sum(r, Vector()) / m for r in rings]
    L = [0.0]
    for i in range(1, n): L.append(L[-1] + (cen[i] - cen[i - 1]).length)
    tot = L[-1] or 1
    def put(pt, i, j):
        s = rings[i][0] - cen[i]; s = s.normalized() if s.length > 1e-9 else X
        p.v.append(pt.copy()); p.t.append(tag); p.q.append((g(i, j, pt) if callable(g) else g, L[i] / tot, a))
        p.uv.append(uv(i, j, pt) if uv else ((pt - cen[i]).dot(s), L[i])); p.b.append(bone(pt) if bone else None)
    for i in range(n):
        for j in range(m): put(rings[i][j], i, j)
    for i in range(n - 1):
        for j in range(m if closed else m - 1):
            k = (j + 1) % m; p.f.append((i * m + j, i * m + k, (i + 1) * m + k, (i + 1) * m + j))
    for end in (0, 1):
        if caps[end] and closed:
            i = (n - 1) * end; c = len(p.v); put(cen[i], i, 0)
            for j in range(m): p.f.append((c, i * m + j, i * m + (j + 1) % m) if end else (c, i * m + (j + 1) % m, i * m + j))
    if hard: HARD.extend(p.v)
    mid = sum(p.v, Vector()) / len(p.v)
    fc = lambda f: sum((p.v[i] for i in f), Vector()) / len(f)
    fn = lambda f: sum(((p.v[f[i]] - mid).cross(p.v[f[(i + 1) % len(f)]] - mid) for i in range(len(f))), Vector())
    if out: p.f = [f if fn(f).dot(out(fc(f))) >= 0 else tuple(reversed(f)) for f in p.f]
    elif sum(fn(f).dot(fc(f) - mid) for f in p.f) < 0: p.f = [tuple(reversed(f)) for f in p.f]
    return p

def tube(cs, secs, side, tag, n=10, **k):
    """A skin along the path cs: secs are (half size along `side`, half size across it[, roundness]) per centre."""
    return skin([oval(c, n1, n2, s[0], s[1], n, s[2] if len(s) > 2 else 2.0) for c, (n1, n2, _), s in zip(cs, frames(cs, side), secs)], tag, **k)

def turned(rows, tag, n=10, e=2.0, **k):
    """Up the part's y axis: rows of (y, half size along x, half size along z[, the middle's z])."""
    return skin([oval(V(0, r[0], r[3] if len(r) > 3 else 0), X, Z, r[1], r[2], n, e) for r in rows], tag, **k)

def ball(c, r, tag, axis=Y, n=6, **k):
    u = axis.orthogonal().normalized(); w = axis.cross(u)
    return skin([oval(c + axis * (r * math.cos(t)), u, w, r * math.sin(t), r * math.sin(t), n) for t in (0.02, pi / 4, pi / 2, 3 * pi / 4, pi - 0.02)], tag, **k)

def join(*parts):
    p = Part()
    for q in parts: p.add(q)
    return p

def arrow_shape(L, to=None, place=None, fine=True):
    """The arrow: its nock at the origin, the shaft along +z, L long to the point; `to`: cut off there (the quiver's); place: f(point) sets it elsewhere.
    A dark horn nock, a dark shaft, three long black vanes (cut square behind, notched, run out to the front; the cock feather to +x, away from the bow), a gilt socket, a slim
    diamond point with two small barbs and a needle tip, standing upright (its flats to +x and -x)."""
    R = 0.0068; end = (L - 0.10) if to is None else to
    P = [turned([(-0.004, 0.004, 0.004), (0, 0.0074, 0.0074), (0.011, 0.0078, 0.0078), (0.018, 0.007, 0.007)], HORN, 6),
         turned([(0.016, R, R), (end, R, R)], SHAFT, 6)]
    for q in P:                                    # `turned` runs up y: lay it along z
        q.v = [V(v.x, -v.z, v.y) for v in q.v]
    F0, F1, H, r0, th = 0.022, 0.165, 0.023, R * 0.5, 0.0004
    vane = [(0, 0.5), (0.025, 1), (0.14, 1), (0.165, 0.7), (0.19, 1), (0.37, 1), (0.395, 0.72), (0.42, 1), (0.61, 1), (0.635, 0.74), (0.66, 0.98), (0.84, 0.9), (0.93, 0.6), (1, 0.04)] if fine \
        else [(0, 0.5), (0.03, 1), (0.3, 1), (0.6, 1), (0.84, 0.9), (0.93, 0.6), (1, 0.04)]
    for k in range(3):
        t = 2 * pi * k / 3; out = V(math.cos(t), math.sin(t), 0); nrm = V(-math.sin(t), math.cos(t), 0)
        for s in (1, -1):
            o = nrm * (s * th)
            P.append(skin([[out * r0 + Z * (F0 + (F1 - F0) * f) + o, out * (r0 + H * h) + Z * (F0 + (F1 - F0) * f) + o] for f, h in vane], FEATHER,
                          g=lambda i, j, pt: j, closed=False, out=lambda c, d=nrm * s: d))
    if to is None:
        sock = turned([(end - 0.004, 0.0082, 0.0082), (end + 0.004, 0.0086, 0.0086), (end + 0.024, 0.0052, 0.0052)], GILT, 6)
        sock.v = [V(v.x, -v.z, v.y) for v in sock.v]; P.append(sock)
        z0 = end + 0.02
        # (z of the ridge, z of the edges, half width, half thickness): the edges swept back behind the ridge make the barbs
        head = [(z0, z0 + 0.006, 0.003, 0.004), (z0 + 0.012, z0 + 0.002, 0.0098, 0.004), (z0 + 0.018, z0 + 0.016, 0.0046, 0.004), (z0 + 0.034, z0 + 0.034, 0.0095, 0.0036),
                (z0 + 0.062, z0 + 0.062, 0.003, 0.0022), (L, L, 0.0003, 0.0003)]
        P.append(skin([[V(0, w, ze), V(t, 0, zr), V(0, -w, ze), V(-t, 0, zr)] for zr, ze, w, t in head], STEEL, g=lambda i, j, pt: 1 - j % 2, hard=True))
    p = join(*P)
    if place:
        for v in p.v: v.xyz = place(v.copy())      # in place: HARD holds these points
    return p

def save(name, parts):
    """parts: {object name: (Part in the game's axes, its slot bone[, the angle from which an edge is hard: 62])}. Writes <name>.blend and <name>.json into assets-src/gear."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    coll = setup_scene()
    for k, (p, bone, *sharp) in parts.items():
        p.pad(); p.v = [V(v.x, -v.z, v.y) for v in p.v]
        make_object(k, p, coll, uv=True, bone=bone, sharp_deg=sharp[0] if sharp else 62, viewcol=VIEW, crease=[(v.x, -v.z, v.y) for v in HARD])
    os.makedirs(ASSETS, exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ASSETS, name + '.blend'))
    for k, (p, *_) in parts.items():
        print(' ', k, len(p.v), 'points; game x', round(min(v.x for v in p.v), 4), round(max(v.x for v in p.v), 4), 'y', round(min(v.z for v in p.v), 4), round(max(v.z for v in p.v), 4),
              'z', round(min(-v.y for v in p.v), 4), round(max(-v.y for v in p.v), 4))
    argv = sys.argv; sys.argv = ['', '--', os.path.join(ASSETS, name + '.json')]
    exec(open(os.path.join(HERE, '..', 'export-skin.py')).read(), {'__name__': '__main__'})
    sys.argv = argv
