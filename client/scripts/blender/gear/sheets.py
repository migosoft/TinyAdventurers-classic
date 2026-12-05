# Look sheets of the exported gear parts (#486), headless, flat colour per material (common.py's VIEW; a point with info G over 0.5 on
# wood, leather or gold is redder: the carved and tooled places; info A under 0.5 is black):
#   ~/opt/blender-5.2.5-linux-x64/blender --background --python client/scripts/blender/gear/sheets.py -- <prefix> <file.json>:<part>[,<part>...] ...
#       [--close x,y,z,size ...] [--held <bow|longbow>:tipY,tipZ,nockY,restX]
# <prefix>.png: four views round the parts' longest axis (0, 35, 90 and 180 degrees; 0 looks along -x of the game's axes).
# <prefix>-close<k>.png: the same four views of a cube `size` wide round the game point (x, y, z).
# --held (with bow.json:<bow>,string and arrow.json:arrow): the string's halves stretched from the nock to the tips, the arrow nocked and laid over the rest.
import bpy, json, math, os, sys
import numpy as np
from mathutils import Matrix, Vector
HERE = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE, 'common.py')).read())

a = sys.argv[sys.argv.index('--') + 1:]
closes = []; held = None
while '--close' in a: i = a.index('--close'); closes.append([float(x) for x in a[i + 1].split(',')]); del a[i:i + 2]
if '--held' in a: i = a.index('--held'); held = a[i + 1].split(':'); held = (held[0], [float(x) for x in held[1].split(',')]); del a[i:i + 2]
prefix, specs = a[0], a[1:]

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'BLENDER_WORKBENCH'
sh = sc.display.shading
sh.light, sh.color_type, sh.show_cavity, sh.cavity_type, sh.show_shadows = 'STUDIO', 'VERTEX', True, 'BOTH', False
sc.display_settings.display_device = 'sRGB'; sc.view_settings.view_transform = 'Standard'
sc.world = bpy.data.worlds.new('w'); sc.world.color = (0.42, 0.43, 0.45)

lo, hi = Vector((9, 9, 9)), Vector((-9, -9, -9))
for spec in specs:
    f, names = spec.split(':'); parts = json.load(open(f))['parts']
    for name in names.split(','):
        p = parts[name]; n = len(p['position']) // 3
        P = [Vector(p['position'][i * 3:i * 3 + 3]) for i in range(n)]
        if held and name == 'string':
            ty, tz, ny, _ = held[1]
            for v in P:
                e = Vector((0, (ty if v.y > 0 else -ty) - ny, 0)); d = e.normalized(); l = e.length
                v.yz = (Vector((0, ny, tz)) + d * (abs(v.y) / 0.5 * l)).yz
        if held and name == 'arrow':
            ty, tz, ny, rx = held[1]; o = Vector((0, ny, tz)); fz = (Vector((rx, ny, 0)) - o).normalized(); fx = Vector((0, 1, 0)).cross(fz).normalized(); fy = fz.cross(fx)
            P = [o + fx * v.x + fy * v.y + fz * v.z for v in P]
        me = bpy.data.meshes.new(name)
        me.from_pydata([(v.x, -v.z, v.y) for v in P], [], [tuple(p['index'][t:t + 3]) for t in range(0, len(p['index']), 3)])
        col = me.color_attributes.new('view', 'FLOAT_COLOR', 'POINT')
        for i in range(n):
            r, g, _, al = p['info'][i * 4:i * 4 + 4]; t = round(r / 0.18, 1); t = int(t) if t == int(t) else t; c = VIEW[t]
            if g > 0.5 and t in (WOOD, LEATHER, GILT): c = (min(1, c[0] * 1.3 + 0.14), c[1], c[2], 1)
            col.data[i].color = (0, 0, 0, 1) if al < 0.5 else c
        nor = [Vector(p['normal'][i * 3:i * 3 + 3]) for i in range(n)]
        me.normals_split_custom_set_from_vertices([(v.x, -v.z, v.y) for v in nor])
        sc.collection.objects.link(bpy.data.objects.new(name, me))
        for v in P:
            for k in range(3): lo[k] = min(lo[k], v[k]); hi[k] = max(hi[k], v[k])

cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.clip_start = 0.01
co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
B = lambda v: Vector((v.x, -v.z, v.y))
size = hi - lo; up = max(range(3), key=lambda k: size[k]); U = Vector([1 if k == up else 0 for k in range(3)])
D0 = Vector((1, 0, 0)) if up != 0 else Vector((0, 0, 1))

def sheet(path, target, scale, w, h):
    sc.render.resolution_x, sc.render.resolution_y = w, h; cam.ortho_scale = scale; tiles = []
    for deg in (0, 35, 90, 180):
        d = Matrix.Rotation(math.radians(deg), 3, U) @ D0; zc, yc = B(d), B(U); xc = yc.cross(zc)
        m = Matrix((xc, yc, zc)).transposed().to_4x4(); m.translation = B(target) + zc * 5; co.matrix_world = m
        sc.render.filepath = f'{path}-tmp.png'; bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(sc.render.filepath); tiles.append(np.array(img.pixels[:]).reshape(h, w, 4)); bpy.data.images.remove(img)
    out = bpy.data.images.new('sheet', w * 4, h, alpha=True); out.pixels = np.hstack(tiles).ravel().tolist()
    out.filepath_raw = path + '.png'; out.file_format = 'PNG'; out.save(); bpy.data.images.remove(out); os.remove(f'{path}-tmp.png'); print('sheet', path + '.png')

sheet(prefix, (lo + hi) / 2, size[up] * 1.06, int(min(840, max(420, 900 * sorted(size)[1] / size[up]))), 840)
for k, (x, y, z, s) in enumerate(closes): sheet(f'{prefix}-close{k}', Vector((x, y, z)), s, 420, 420)
