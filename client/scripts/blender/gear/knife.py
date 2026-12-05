# The Blender source of the Knife and its sheath (#486): the parts `knife` and `knifeSheath` of the gear skin.
#   ~/opt/blender-5.2.5-linux-x64/blender --background --python client/scripts/blender/gear/knife.py
# writes client/assets-src/gear/knife.blend and knife.json. Frames (client/src/render3d/gear/shapes.ts):
# - knife: the hand grips at the origin, the blade along +y, its width along z, its thickness along x; on `blade`.
# - knifeSheath: round the blade in the blade's frame, its mouth at y MOUTH; on `sheath`.
# MOUTH, FROM and TIP are `GEAR_BUILD.knife`.
import bpy, math, os
HERE = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE, '..', 'lib.py')).read())
exec(open(os.path.join(HERE, 'common.py')).read())
MOUTH, FROM, TIP = 0.066, 0.064, 0.346
NO = (False, False)
# the leaf: (y, half width, half thickness): narrow at the root, widest past the middle, drawn to the point
LEAF = [(FROM - 0.004, 0.0105, 0.0056), (0.085, 0.0118, 0.0056), (0.13, 0.0175, 0.0054), (0.18, 0.0228, 0.005), (0.225, 0.0238, 0.0044), (0.27, 0.0196, 0.0036), (0.31, 0.0118, 0.0027), (0.335, 0.005, 0.0018), (TIP, 0.0003, 0.0003)]

def knife():
    P = []
    # a gold butt cap with a small beak, the dark handle swelling in the middle, the gold collar with a low guard
    P.append(turned([(-0.08, 0.004, 0.005, 0.004), (-0.075, 0.0105, 0.0135, 0.003), (-0.064, 0.0128, 0.0168, 0.001), (-0.057, 0.0128, 0.0165), (-0.054, 0.0112, 0.0148)], GILT, 8, 2.2, g=1))
    P.append(turned([(-0.056, 0.011, 0.0146), (-0.03, 0.0126, 0.017), (0, 0.0122, 0.016), (0.03, 0.0118, 0.0156), (0.05, 0.0106, 0.014)], WOOD, 8, 2.2, caps=NO))
    P.append(turned([(0.046, 0.011, 0.0146), (0.049, 0.0128, 0.0172), (0.054, 0.0128, 0.018), (0.058, 0.0122, 0.0245), (0.063, 0.0122, 0.0245), (0.067, 0.0082, 0.0135)], GILT, 8, 2.4, g=1))
    P.append(skin([[V(0, y, w), V(t, y, 0), V(0, y, -w), V(-t, y, 0)] for y, w, t in LEAF], STEEL, g=lambda i, j, pt: 1 - j % 2, hard=True))
    return join(*P)

def sheath():
    wide = curve([(y, w + 0.0048) for y, w, _ in LEAF[:-2]] + [(0.345, 0.0088), (0.362, 0.0055)])
    thick = lambda y: 0.0112 - 0.004 * (y - MOUTH) / 0.3
    body = lambda rows, tag, **k: turned([(y, thick(y) + d, wide(y) + d) for y, d in rows], tag, 12, 2.5, **k)
    # the leather: info G 1 on the tooled panel of each face
    P = [body([(MOUTH + 0.03, 0), (0.105, 0), (0.13, 0), (0.18, 0), (0.225, 0), (0.27, 0), (0.31, 0), (0.33, 0), (0.352, 0)], LEATHER, caps=NO,
              g=lambda i, j, pt: 1 if 0.1 < pt.y < 0.32 and abs(pt.z) < wide(pt.y) * 0.62 else 0)]
    # the gold mouth band with the dark mouth, the gold tip with a small knob, a leather loop for the belt on the wearer's side
    P.append(body([(MOUTH, 0.0012), (MOUTH + 0.003, 0.0026), (MOUTH + 0.028, 0.0022), (MOUTH + 0.034, 0.0004)], GILT, g=1, caps=NO))
    P.append(skin([oval(V(0, y, 0), X, Z, thick(MOUTH) + d, wide(MOUTH) + d, 10, 2.5) for y, d in ((MOUTH, 0.0012), (MOUTH, -0.003), (MOUTH + 0.012, -0.004))], GILT, a=0, caps=(False, True), out=lambda c: -Y))
    P.append(body([(0.338, 0.0004), (0.341, 0.0022), (0.362, 0.0016)], GILT, g=1, caps=(False, True)))
    P.append(ball(V(0, 0.368, 0), 0.0068, GILT, n=6))
    loop = cat([(-0.0118, MOUTH + 0.04), (-0.021, MOUTH + 0.05), (-0.0235, MOUTH + 0.075), (-0.021, MOUTH + 0.1), (-0.011, MOUTH + 0.11)], 2)
    P.append(tube([V(x, y, 0) for x, y in loop], [(0.011, 0.0016, 3)] * len(loop), Z, WRAP, 6))
    return join(*P)

save('knife', {'knife': (knife(), 'blade'), 'knifeSheath': (sheath(), 'sheath')})
print('GEAR_BUILD.knife: mouth', MOUTH, 'from', FROM, 'tip', TIP)
