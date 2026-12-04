# Spike #518: shared helpers for environment pieces built in Blender. Geometry is written in game axes (x right, y up, z toward the
# camera; 1 unit = 1 tile) and turned into Blender's (x, -z, y) here, so export-skin.py turns it back. Every piece is a closed bmesh
# solid with per-corner `uv` (tiles, along the piece's grain) and `info` (R: tag / 10, G: the piece's seed 0..1).
import bpy, bmesh, math, random
from mathutils import Vector


def B(p):
    return Vector((p[0], -p[2], p[1]))


class Builder:
    def __init__(s, seed=1):
        s.bm = bmesh.new()
        s.uv = s.bm.loops.layers.uv.new('uv')
        s.info = s.bm.loops.layers.float_color.new('info')
        s.rnd = random.Random(seed)

    def _face(s, pts, tag, seed, grain):
        vs = [s.bm.verts.new(B(p)) for p in pts]
        try:
            f = s.bm.faces.new(vs)
        except ValueError:
            return
        f.normal_update()
        g = Vector(grain).normalized()
        gb = B(g)
        n = f.normal
        if abs(n.dot(gb)) > 0.9:  # end grain: any axis on the face
            gb = n.orthogonal().normalized()
        t = n.cross(gb).normalized()
        for l in f.loops:
            l[s.uv].uv = (l.vert.co.dot(gb), l.vert.co.dot(t))
            l[s.info] = (tag / 10, seed, 0, 1)

    def box(s, c, u, v, w, tag, end_tag=None):
        """A piece round c with half-axis vectors u (along the grain), v, w (game axes)."""
        c, u, v, w = (Vector(x) for x in (c, u, v, w))
        if u.cross(v).dot(w) < 0:
            w = -w
        seed = s.rnd.random()
        P = lambda a, b, d: c + u * a + v * b + w * d
        quads = [((1, 0, 0), [P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), P(1, -1, 1)]),
                 ((-1, 0, 0), [P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1)]),
                 ((0, 1, 0), [P(-1, 1, -1), P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1)]),
                 ((0, -1, 0), [P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1)]),
                 ((0, 0, 1), [P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1)]),
                 ((0, 0, -1), [P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1), P(1, -1, -1)])]
        for (a, _, _), q in quads:
            s._face(q, end_tag if (a and end_tag is not None) else tag, seed, u)

    def log(s, a, b, r, tag, sides=7, end_tag=None, taper=1.0, cap_a=True, cap_b=True, twist=0.0):
        """A round log from a to b (game axes), `sides` flat faces, radius r at a and r*taper at b."""
        a, b = Vector(a), Vector(b)
        ax = (b - a).normalized()
        x = ax.orthogonal().normalized(); y = ax.cross(x)
        seed = s.rnd.random()
        ring = lambda o, rr: [o + (x * math.cos(k * 2 * math.pi / sides + twist) + y * math.sin(k * 2 * math.pi / sides + twist)) * rr for k in range(sides)]
        A, Bb = ring(a, r), ring(b, r * taper)
        for k in range(sides):
            k1 = (k + 1) % sides
            s._face([A[k], A[k1], Bb[k1], Bb[k]], tag, seed, ax)
        et = tag if end_tag is None else end_tag
        if cap_a:
            s._face(list(reversed(A)), et, seed, x)
        if cap_b:
            s._face(Bb, et, seed, x)

    def finish(s, name, coll, bevel=0.0, seg=1, recalc=True):
        bmesh.ops.remove_doubles(s.bm, verts=s.bm.verts, dist=1e-5)  # pieces become closed solids, so the bevel finds their edges
        if recalc:  # v3's open surfaces are wound by hand
            bmesh.ops.recalc_face_normals(s.bm, faces=s.bm.faces)
        me = bpy.data.meshes.new(name)
        s.bm.to_mesh(me); s.bm.free()
        for p in me.polygons:
            p.use_smooth = False
        o = bpy.data.objects.new(name, me)
        coll.objects.link(o)
        o['ta_bone'] = 'root'
        if bevel > 0:
            m = o.modifiers.new('bevel', 'BEVEL')
            m.width, m.segments, m.limit_method, m.angle_limit = bevel, seg, 'ANGLE', math.radians(40)
            m.harden_normals = False
        return o


def fresh_scene(coll_name='export'):
    # not read_factory_settings: in the GUI it would switch the MCP add-on off
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)
    for m in list(bpy.data.meshes):
        bpy.data.meshes.remove(m)
    coll = bpy.data.collections.new(coll_name)
    bpy.context.scene.collection.children.link(coll)
    return coll


def pframe(s, pts, zf, tag, ch=0.025, lean=0.0, tf=None, seed=None):
    """A lean stone face (v3, #518): the convex polygon `pts` (x, y, counter-clockwise seen from +z) inset by `ch` at z = zf (its top
    pushed out by `lean`), chamfers down to the full polygon `ch` behind; nothing behind that (a storey's mortar plane hides the rest).
    `tf` maps the local (x, y, z) to game axes (a face turned to +x or +y). n + 1 faces for n corners."""
    import math as _m
    sd = s.rnd.random() if seed is None else seed
    cx = sum(p[0] for p in pts) / len(pts); cy = sum(p[1] for p in pts) / len(pts)
    y0 = min(p[1] for p in pts); y1 = max(p[1] for p in pts)
    def ins(p):
        dx, dy = cx - p[0], cy - p[1]; d = _m.hypot(dx, dy) or 1
        return (p[0] + dx / d * ch * 1.4, p[1] + dy / d * ch * 1.4)
    t = tf or (lambda q: q)
    F = [t((x, y, zf + lean * (y - y0) / max(1e-6, y1 - y0))) for x, y in map(ins, pts)]
    R = [t((x, y, zf - ch)) for x, y in pts]
    s._face(F, tag, sd, t((1, 0, 0)) if tf is None else _dir(tf))
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        s._face([R[i], R[j], F[j], F[i]], tag, sd, (0, 1, 0))


def _dir(tf):
    a, o = tf((1, 0, 0)), tf((0, 0, 0))
    return (a[0] - o[0], a[1] - o[1], a[2] - o[2])


def rect(x0, x1, y0, y1, chip=None):
    """A rectangle's corners counter-clockwise from bottom left; `chip` (corner 0..3, size) cuts that corner off."""
    c = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    if chip is None:
        return c
    k, d = chip
    a, b, nx = c[k - 1], c[k], c[(k + 1) % 4]
    step = lambda p, q: (b[0] + (p[0] - b[0]) / max(1e-6, abs(p[0] - b[0]) + abs(p[1] - b[1])) * d, b[1] + (p[1] - b[1]) / max(1e-6, abs(p[0] - b[0]) + abs(p[1] - b[1])) * d)
    return c[:k] + [step(a, b), step(nx, b)] + c[k + 1:]


FACE_X = lambda q: (q[2], q[1], -q[0])       # a face looking along +x; local x runs toward -z
FACE_UP = lambda q: (q[0], q[2], -q[1])      # a face looking up; local y runs toward -z


def quad(s, a, b, c, d, tag, seed=0.5):
    s._face([a, b, c, d], tag, seed, (1, 0, 0))


Builder.pframe = pframe
Builder.quad = quad
