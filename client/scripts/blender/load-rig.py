# Loads the JSON of rig-json.ts as an armature named `rig` (#493). Game axes (x, y, z) become Blender (x, -z, y): the inverse of
# export-skin.py's (x, z, -y). Bone names are the game's, so vertex groups named after them export with the right bones.
# Headless check:
#   ~/opt/blender-5.2.5-linux-x64/blender --background --python client/scripts/blender/load-rig.py -- <rig.json>
# In a running Blender: set RIG_JSON = '<path>' and run this file's text (or exec it).
import json
import sys

import bpy


def load_rig(path):
    data = json.load(open(path))
    to_blender = lambda p: (p[0], -p[2], p[1])
    arm = bpy.data.armatures.new('rig')
    obj = bpy.data.objects.new('rig', arm)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')
    for b in data['bones']:
        e = arm.edit_bones.new(b['name'])
        e.head, e.tail = to_blender(b['head']), to_blender(b['tail'])
    for b in data['bones']:
        if b['parent']:
            arm.edit_bones[b['name']].parent = arm.edit_bones[b['parent']]  # not connected: heads stay where the game has them
    bpy.ops.object.mode_set(mode='OBJECT')
    return obj


if __name__ == '__main__' or 'RIG_JSON' in globals():
    path = globals().get('RIG_JSON') or sys.argv[sys.argv.index('--') + 1]
    rig = load_rig(path)
    bones = json.load(open(path))['bones']
    probe = bones[7]
    h = rig.data.bones[probe['name']].head_local
    print(f"rig: {len(rig.data.bones)} bones; {probe['name']} head game axes = {[round(h.x, 5), round(h.z, 5), round(-h.y, 5)]} json = {probe['head']}")
