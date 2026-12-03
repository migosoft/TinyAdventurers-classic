# Throwaway (spike #514): writes the two stub models the modelling subagents replace, headless:
#   ~/opt/blender-5.2.5-linux-x64/blender --background --python client/scripts/blender/make-stubs.py
# Blender frame: Z up, the model's front faces -Y (game: x, z, -y), 1 m = 1 builder unit. The `info` colour attribute's R channel carries
# tag * 0.18 (spikeTags.ts: steel 0, darkSteel 1, rivet 2, leather 3, ivory 4, red 5, slit 6).
import math
import os

import bmesh
import bpy

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'assets-src', 'paladin')
TAG = 0.18
SLIT = 6


def fresh():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    coll = bpy.data.collections.new('export')
    bpy.context.scene.collection.children.link(coll)
    return coll


def finish(obj, coll, name, bone, file):
    obj.name = name
    obj['ta_bone'] = bone
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    coll.objects.link(obj)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, file))


def helm():
    coll = fresh()
    # head 0.15 wide, 0.19 deep, crown 0.18, chin -0.05: the helmet's outer top at 0.20, its foot a little under the chin
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=14, radius=1, location=(0, 0, 0.065))
    o = bpy.context.object
    o.scale = (0.095, 0.115, 0.135)
    bpy.ops.object.transform_apply(scale=True)
    o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))
    info = o.data.color_attributes.new('info', 'FLOAT_COLOR', 'POINT')
    for v in o.data.vertices:
        slit = v.co.y < -0.06 and abs(v.co.z - 0.09) < 0.012  # the eye slit band on the front (-Y)
        info.data[v.index].color = ((SLIT if slit else 0) * TAG, 0, 0, 1)
    finish(o, coll, 'helm', 'head', 'helm.blend')


def kite():
    coll = fresh()
    half = [(0, 0.42), (0.12, 0.41), (0.2, 0.37), (0.225, 0.3), (0.22, 0.1), (0.16, -0.1), (0.08, -0.3), (0, -0.4)]
    ring = [(x, z) for x, z in half] + [(-x, z) for x, z in reversed(half[1:-1])]
    bm = bmesh.new()
    front = [bm.verts.new((x, -0.015, z)) for x, z in ring]   # the face looks to -Y (game +z)
    back = [bm.verts.new((x, 0.015, z)) for x, z in ring]
    bm.faces.new(front)
    bm.faces.new(back[::-1])
    n = len(ring)
    for i in range(n):
        bm.faces.new((front[i], back[i], back[(i + 1) % n], front[(i + 1) % n]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new('kiteShield')
    bm.to_mesh(mesh)
    bm.free()
    o = bpy.data.objects.new('kiteShield', mesh)
    bpy.context.scene.collection.objects.link(o)
    bevel = o.modifiers.new('bevel', 'BEVEL')
    bevel.width = 0.006
    bevel.segments = 1
    bevel.limit_method = 'ANGLE'
    finish(o, coll, 'kiteShield', 'shield', 'kite-shield.blend')


helm()
kite()
