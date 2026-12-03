# Blender -> the game's skin format (the pipeline of #514, used by #493's Paladin). Run headless:
#   ~/opt/blender-5.2.5-linux-x64/blender --background <file.blend> --python client/scripts/blender/export-skin.py -- <out.json>
# Exports every mesh object of the collection `export` (one part each, named by the object): modifiers applied, triangulated, in world
# space. Axes: game (x, y, z) = Blender (x, z, -y); 1 m = 1 builder unit; the model's front faces Blender -Y, which is game +z.
# One output vertex per unique (position, split normal, uv) corner, so hard edges and uv seams survive.
# `info`: the float colour attribute `info` (RGBA, point or corner domain), else zeros. Its R channel carries the material tag times
#   the figure's tag factor (`PALADIN_BUILD.tag`); the game's file keeps 0..2.
# Bones: the object's vertex group names with weights (top 4, normalised); a vertex in no group hangs on the object's custom property
#   `ta_bone` (a bone name) with weight 1.
# Output: { version: 1, parts: { <name>: { position, normal, uv|null, info, index, bones: [names], skin: [boneIdx, w] x4 per vertex } } }
import json
import sys

import bpy


def part_of(obj, depsgraph):
    ev = obj.evaluated_get(depsgraph)
    mesh = ev.to_mesh()
    mesh.calc_loop_triangles()
    mw, nw = ev.matrix_world, ev.matrix_world.to_3x3().inverted_safe().transposed()
    uvl = mesh.uv_layers.active
    attr = mesh.color_attributes.get('info') or mesh.attributes.get('info')
    names = [g.name for g in obj.vertex_groups]
    default = obj.get('ta_bone')
    bones = []

    def bone(n):
        if n not in bones:
            bones.append(n)
        return bones.index(n)

    pos, nor, uv, info, skin, index, seen = [], [], [], [], [], [], {}
    for tri in mesh.loop_triangles:
        for loop, vert in zip(tri.loops, tri.vertices):
            p = mw @ mesh.vertices[vert].co
            n = (nw @ mesh.corner_normals[loop].vector).normalized()
            u = tuple(uvl.uv[loop].vector) if uvl else None
            key = (tuple(round(c, 5) for c in p), tuple(round(c, 4) for c in n), None if u is None else tuple(round(c, 5) for c in u))
            if key not in seen:
                seen[key] = len(pos) // 3
                pos += [p.x, p.z, -p.y]
                nor += [n.x, n.z, -n.y]
                if uvl:
                    uv += list(u)
                if attr is None:
                    info += [0, 0, 0, 0]
                else:
                    c = attr.data[loop if attr.domain == 'CORNER' else vert]
                    info += list(c.color if hasattr(c, 'color') else c.vector)[:4]
                w = sorted(((g.weight, names[g.group]) for g in mesh.vertices[vert].groups if g.group < len(names) and g.weight > 0), reverse=True)[:4]
                if not w:
                    if default is None:
                        raise SystemExit(f"{obj.name}: vertex without a group and no custom property 'ta_bone'")
                    w = [(1.0, default)]
                tot = sum(x for x, _ in w)
                row = [[bone(n_), x / tot] for x, n_ in w] + [[0, 0.0]] * (4 - len(w))
                skin += [v for pair in row for v in pair]
            index.append(seen[key])
    ev.to_mesh_clear()
    r = lambda a: [round(x, 5) for x in a]
    return {'position': r(pos), 'normal': r(nor), 'uv': r(uv) if uvl else None, 'info': r(info), 'index': index, 'bones': bones, 'skin': r(skin)}


def main():
    out = sys.argv[sys.argv.index('--') + 1]
    coll = bpy.data.collections.get('export')
    if coll is None:
        raise SystemExit("no collection named 'export'")
    dg = bpy.context.evaluated_depsgraph_get()
    parts = {o.name: part_of(o, dg) for o in coll.all_objects if o.type == 'MESH'}
    if not parts:
        raise SystemExit("no mesh object in the collection 'export'")
    with open(out, 'w') as f:
        json.dump({'version': 1, 'parts': parts}, f, separators=(',', ':'))
    print('exported', {k: len(v['index']) // 3 for k, v in parts.items()}, 'triangles ->', out)


main()
