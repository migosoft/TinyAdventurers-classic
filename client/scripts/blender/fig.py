# Building tools of the Paladin's figure (#493), exec'd by body.py after lib.py: sheets with attributes per point, bone weights,
# numbers along curves, and a small signed-distance kit (numpy) for the head. Blender axes: +x the figure's left, -y its front, +z up.
import json, math
import bpy
import numpy as np
from mathutils import Vector

pi = math.pi; rad = math.radians; sin = math.sin; cos = math.cos
def lerp(a, b, t): return a + (b - a) * t
def clamp(x, a=0.0, b=1.0): return min(b, max(a, x))
def sstep(a, b, x):
    t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t)
def curve(pts, x, smooth=True):
    """The value at x of the line through (x, value) points, eased between them."""
    pts = sorted(pts)
    if x <= pts[0][0]: return pts[0][1]
    for (x0, v0), (x1, v1) in zip(pts, pts[1:]):
        if x <= x1:
            t = (x - x0) / (x1 - x0)
            return lerp(v0, v1, t * t * (3 - 2 * t) if smooth else t)
    return pts[-1][1]
def spow(c, p): return math.copysign(abs(c) ** p, c)
def noise(x, seed=0):
    """Smooth value noise in -1..1, the same every run."""
    def h(i):
        s = math.sin(i * 127.1 + seed * 311.7) * 43758.5453
        return 2 * (s - math.floor(s)) - 1
    i = math.floor(x); t = x - i; t = t * t * (3 - 2 * t)
    return lerp(h(i), h(i + 1), t)

def _face_n(p, f):
    n = Vector((0, 0, 0)); a = p.v[f[0]]
    for i in range(1, len(f) - 1): n += (p.v[f[i]] - a).cross(p.v[f[i + 1]] - a)
    return n
def normals(p):
    n = [Vector((0, 0, 0)) for _ in p.v]
    for f in p.f:
        fn = _face_n(p, f)
        for i in f: n[i] += fn
    return [x.normalized() if x.length > 1e-12 else Vector((0, 0, 1)) for x in n]

def sheet(fn, nu, nv, close_u=False, thick=0.0, tag=0, inner=None, q=None, inner_q=None, out_from=None, flip=False, us=None, vs=None):
    """A surface fn(u, v) -> Vector over u, v in 0..1 (or the lists us, vs) as quads. Points at the same place are one point, so a row may
    close to a pole. tag, q: values or functions of (u, v); q is the point's info (y, z, w). out_from: a point the outside faces away from.
    thick: an inner face that far inside (tag `inner`, info inner_q(q)) and the rim between them. uv per point is (u, v)."""
    us = us if us is not None else [i / nu for i in range(nu if close_u else nu + 1)]
    vs = vs if vs is not None else [j / nv for j in range(nv + 1)]
    p = Part(); idx = {}; g = []
    for v in vs:
        row = []
        for u in us:
            P = fn(u, v); k = (round(P.x, 6), round(P.y, 6), round(P.z, 6))
            if k not in idx:
                idx[k] = len(p.v); p.v.append(P); p.t.append(tag(u, v) if callable(tag) else tag)
                p.q.append(q(u, v) if callable(q) else (q or (0, 0, 0))); p.uv.append((u, v))
            row.append(idx[k])
        g.append(row)
    C = len(us)
    for j in range(len(vs) - 1):
        for i in range(C if close_u else C - 1):
            i2 = (i + 1) % C; f = []
            for a in (g[j][i], g[j][i2], g[j + 1][i2], g[j + 1][i]):
                if a not in f: f.append(a)
            if len(f) >= 3: p.f.append(tuple(f))
    if out_from is not None:
        s = sum(_face_n(p, f).dot(sum((p.v[i] for i in f), Vector((0, 0, 0))) / len(f) - out_from) for f in p.f)
        flip = s < 0
    if flip: p.f = [tuple(reversed(f)) for f in p.f]
    if thick > 0:
        n = normals(p); m = len(p.v)
        p.v += [p.v[i] - n[i] * thick for i in range(m)]
        p.t += [p.t[i] if inner is None else inner for i in range(m)]
        p.q += [inner_q(p.q[i]) if inner_q else (0, 0, 0) for i in range(m)]; p.uv += p.uv[:m]
        edges = set()
        for f in p.f:
            for a, b in zip(f, f[1:] + f[:1]): edges.add((a, b))
        rim = [(b, a, a + m, b + m) for (a, b) in edges if (b, a) not in edges]
        p.f += [tuple(i + m for i in reversed(f)) for f in p.f] + rim
    return p

def draped(fn, nu, nv, colliders, pinned, frames=40, report=None):
    """The surface fn(u, v) -> Vector laid on its colliders by Blender's cloth simulator (headless, from frame 1, `frames` steps, no cache
    kept). A proxy grid of fn at nu x nv is simulated with the vertices where pinned(u, v) held; the result is the bilinear lookup of the
    draped grid (u, v clamped), a fn' for `sheet`. colliders: objects or Parts (a Part becomes a temporary object). The proxy and
    everything made here are removed (an object collider loses only the collision modifier added here). report: a dict that gets 'max' and 'mean' displacement of the grid from fn (Blender units)."""
    sc = bpy.context.scene; tmp = []; mods = []
    me = bpy.data.meshes.new('drape'); ob = bpy.data.objects.new('drape', me); sc.collection.objects.link(ob)
    P0 = [fn(i / nu, j / nv) for j in range(nv + 1) for i in range(nu + 1)]
    me.from_pydata([tuple(p) for p in P0], [], [(j * (nu + 1) + i, j * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i) for j in range(nv) for i in range(nu)]); me.update()
    pin = ob.vertex_groups.new(name='pin'); pin.add([j * (nu + 1) + i for j in range(nv + 1) for i in range(nu + 1) if pinned(i / nu, j / nv)], 1.0, 'REPLACE')
    cm = ob.modifiers.new('cloth', 'CLOTH'); st = cm.settings; cm.collision_settings.use_self_collision = False
    st.quality = 6; st.mass = 0.1; st.air_damping = 3.0
    st.tension_stiffness = st.compression_stiffness = 80; st.shear_stiffness = 80; st.bending_stiffness = 4.0
    st.vertex_group_mass = 'pin'; cm.collision_settings.distance_min = 0.004; cm.collision_settings.collision_quality = 4
    for c in colliders:
        if isinstance(c, Part):
            m = bpy.data.meshes.new('col'); m.from_pydata([tuple(v) for v in c.v], [], c.f); m.update(); c = bpy.data.objects.new('col', m); sc.collection.objects.link(c); tmp.append(c)
        mods.append((c, c.modifiers.new('collision', 'COLLISION'))); mods[-1][1].settings.thickness_outer = 0.002
    cache = cm.point_cache; cache.frame_start = 1; cache.frame_end = frames
    sc.frame_start = 1; sc.frame_end = frames
    for f in range(1, frames + 1): sc.frame_set(f)
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()); dm = ev.to_mesh()
    G = np.array([tuple(v.co) for v in dm.vertices]).reshape(nv + 1, nu + 1, 3); ev.to_mesh_clear()
    assert np.isfinite(G).all(), 'the drape blew up'
    d = np.linalg.norm(G.reshape(-1, 3) - np.array([tuple(p) for p in P0]), axis=1)
    if report is not None: report['max'] = float(d.max()); report['mean'] = float(d.mean()); report['rows'] = [round(float(x), 3) for x in d.reshape(nv + 1, nu + 1).mean(1)[::max(1, nv // 8)]]
    for c, m in mods:
        if c not in tmp: c.modifiers.remove(m)      # an object collider is left as it came
    for o in [ob] + tmp: me = o.data; bpy.data.objects.remove(o); bpy.data.meshes.remove(me)
    sc.frame_set(1)
    def out(u, v):
        x = clamp(u) * nu; y = clamp(v) * nv; i = min(int(x), nu - 1); j = min(int(y), nv - 1); a = x - i; b = y - j
        r = lerp(G[j, i], G[j, i + 1], a); s = lerp(G[j + 1, i], G[j + 1, i + 1], a)
        return Vector(tuple(lerp(r, s, b)))
    return out

def rigid(p, bone):
    p.pad(); p.b = [{bone: 1.0}] * len(p.v); return p
def weigh(p, fn):
    """fn(point) -> {bone: weight}; kept: the four largest, made to add to 1."""
    p.pad(); out = []
    for v in p.v:
        w = sorted(((x, n) for n, x in fn(v).items() if x > 0.004), reverse=True)[:4]; tot = sum(x for x, _ in w)
        out.append({n: x / tot for x, n in w})
    p.b = out; return p
def vrows(n, *extra):
    return sorted(set([round(j / n, 6) for j in range(n + 1)] + [round(e, 6) for e in extra]))
def band_lo(vb):
    """info of a rune band along the rim v = 0, vb wide: (1, along, across: 1 at the rim)."""
    return lambda u, v: (1, u, 1 - v / vb) if v <= vb + 1e-6 else (0, 0, 0)
def band_hi(vb):
    return lambda u, v: (1, u, (v - (1 - vb)) / vb) if v >= 1 - vb - 1e-6 else (0, 0, 0)

def spline(pts, t):
    """Catmull-Rom through pts (Vectors), t in 0..1 over the whole line."""
    n = len(pts) - 1; x = clamp(t) * n; i = min(n - 1, int(x)); f = x - i
    p0, p1, p2, p3 = pts[max(0, i - 1)], pts[i], pts[i + 1], pts[min(n, i + 2)]
    return 0.5 * ((2 * p1) + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f)

# ---------------------------------------------------------------- signed distances (numpy; points are rows of an (n, 3) array)
def sd_ball(p, c, r):
    c = np.array(c); r = np.array(r); q = (p - c) / r
    k0 = np.linalg.norm(q, axis=1); k1 = np.linalg.norm(q / r, axis=1)
    return k0 * (k0 - 1) / np.maximum(k1, 1e-9)
def sd_cone(p, a, b, ra, rb):
    a = np.array(a); ab = np.array(b) - a; t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1) - (ra + (rb - ra) * t)
def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h)
def field(prims, p):
    """prims: (kind 'ball'|'cone', args, k, cut). Joined softly in order; a cut is taken away."""
    d = None
    for kind, args, k, cut in prims:
        x = sd_ball(p, *args) if kind == 'ball' else sd_cone(p, *args)
        if d is None: d = x
        elif cut: d = -smin(-d, x, k)
        else: d = smin(d, x, k)
    return d
def project(dirs, centre, f, rmax=0.22, steps=56):
    """For each direction from `centre`, the distance of the outermost surface of the field f (0 where a ray meets none)."""
    c = np.array(centre); rs = np.linspace(rmax, 0, steps); n = len(dirs)
    inside = np.stack([f(c + dirs * r) < 0 for r in rs], axis=1)
    first = np.argmax(inside, axis=1); hit = inside.any(axis=1) & (first > 0)
    hi = rs[np.maximum(first - 1, 0)].copy(); lo = rs[first].copy()
    for _ in range(22):
        mid = (hi + lo) / 2; ins = f(c + dirs * mid[:, None]) < 0
        lo = np.where(ins, mid, lo); hi = np.where(ins, hi, mid)
    return np.where(hit, (hi + lo) / 2, 0.0)
