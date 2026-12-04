# Renders OBJ files (parts-obj.ts) side by side in Blender's workbench engine, headless: four views (front, 35 deg, side, back), flat colour
# per tag, an orthographic camera fitted to the parts, the same light every time (#493). Output: <prefix>-0.png, -35, -90, -180 and
# <prefix>-sheet.png (the four in a 2x2 grid). Run:
#   ~/opt/blender-5.2.5-linux-x64/blender --background --python client/scripts/blender/render-parts.py -- <prefix> <a.obj> [<b.obj> ...] \
#       [--palette "r,g,b;r,g,b;..."] [--px 800] [--zoom 1.0]
# The palette is indexed by tag (0, 1, 2, ...); the default has seven entries (steel, dark steel, light, leather, cream, red, black).
# The OBJs are written by: npx tsx scripts/blender/parts-obj.ts <outDir> <name>=<source>... (its header lists the sources).
import math
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

DEFAULT = '0.62,0.64,0.67;0.22,0.23,0.26;0.80,0.80,0.78;0.40,0.24,0.13;0.85,0.80,0.66;0.6,0.07,0.07;0.02,0.02,0.02'
VIEWS = [0, 35, 90, 180]
ELEV = 12


def srgb(c):  # an OBJ vertex colour is read as sRGB and linearised: undo it to get the written tag back
    return c * 12.92 if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


def main():
    a = sys.argv[sys.argv.index('--') + 1:]
    opt = {}
    for k in ('--palette', '--px', '--zoom', '--elev'):
        if k in a:
            i = a.index(k); opt[k] = a[i + 1]; del a[i:i + 2]
    prefix, files = a[0], a[1:]
    pal = [tuple(float(x) for x in t.split(',')) for t in (opt.get('--palette') or DEFAULT).split(';')]
    px = int(opt.get('--px', 800))
    global ELEV
    ELEV = float(opt.get('--elev', ELEV))  # spike #518: a game-like camera from above

    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sh = sc.display.shading
    sh.light, sh.color_type, sh.show_cavity, sh.cavity_type, sh.show_shadows = 'STUDIO', 'VERTEX', True, 'WORLD', False
    sc.display_settings.display_device = 'sRGB'; sc.view_settings.view_transform = 'Standard'
    sc.world = bpy.data.worlds.new('w'); sc.world.color = (0.12, 0.13, 0.16)
    sc.render.resolution_x = sc.render.resolution_y = px

    objs = []
    for f in files:
        bpy.ops.wm.obj_import(filepath=f)
        o = bpy.context.selected_objects[0]
        me = o.data
        src = me.color_attributes[0]
        col = me.color_attributes.new('pal', 'FLOAT_COLOR', 'POINT')
        for i, c in enumerate(src.data):
            t = min(len(pal) - 1, max(0, round(srgb(c.color[0]) * 10)))
            col.data[i].color = (*pal[t], 1)
        me.color_attributes.active_color = col; me.color_attributes.render_color_index = me.color_attributes.find('pal')
        vs = np.array([v.co[:] for v in me.vertices]); lo, hi = vs.min(0), vs.max(0)
        me.transform(Matrix.Translation(-(lo + hi) / 2))  # own centre at the origin: it turns about itself
        objs.append((o, hi - lo))
    radius = max(math.hypot(s[0], s[1]) / 2 for _, s in objs)
    height = max(s[2] for _, s in objs)
    gap = 2.2 * radius
    for i, (o, _) in enumerate(objs):
        o.location = ((i - (len(objs) - 1) / 2) * gap, 0, 0)
    width = gap * len(objs)

    cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'
    cam.ortho_scale = max(width, height / math.cos(math.radians(ELEV))) * 1.08 / float(opt.get('--zoom', 1))
    co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
    d = Vector((0, -1, math.tan(math.radians(ELEV)))).normalized()
    co.location = d * 20; co.rotation_euler = (math.radians(90 - ELEV), 0, 0)
    tiles = []
    for yaw in VIEWS:
        for o, _ in objs:
            o.rotation_euler = (0, 0, math.radians(-yaw))
        sc.render.filepath = f'{prefix}-{yaw}.png'
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(sc.render.filepath)
        tiles.append(np.array(img.pixels[:]).reshape(px, px, 4))
    sheet = np.vstack([np.hstack(tiles[2:4]), np.hstack(tiles[0:2])])  # pixel rows run bottom to top: the upper pair (front, 35) goes last
    out = bpy.data.images.new('sheet', px * 2, px * 2, alpha=True)
    out.pixels = sheet.ravel().tolist()
    out.filepath_raw = f'{prefix}-sheet.png'; out.file_format = 'PNG'; out.save()
    print('rendered', prefix, [f'{prefix}-{v}.png' for v in VIEWS], f'{prefix}-sheet.png')


main()
