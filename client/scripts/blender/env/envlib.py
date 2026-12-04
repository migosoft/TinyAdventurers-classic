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

    def finish(s, name, coll, bevel=0.0, seg=1):
        bmesh.ops.remove_doubles(s.bm, verts=s.bm.verts, dist=1e-5)  # pieces become closed solids, so the bevel finds their edges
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
