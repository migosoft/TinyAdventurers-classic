# The Blender source of the Rapier and its sheath (#486): the parts `rapier` and `rapierSheath` of the gear skin.
#   ~/opt/blender-5.2.5-linux-x64/blender --background --python client/scripts/blender/gear/rapier.py
# writes client/assets-src/gear/rapier.blend and rapier.json. Frames (client/src/render3d/gear/shapes.ts):
# - rapier: the hand grips at the origin, the blade along +y, its width along z (the knuckle bow to +z), its thickness along x; on `blade`.
# - rapierSheath: round the blade in the blade's frame, its mouth at y MOUTH; on `sheath`.
# MOUTH, FROM and TIP are `GEAR_BUILD.rapier`. The guard's dark metal is `guard` (5.8), its edges and the fittings `gilt` (9.2).
import bpy, math, os
HERE = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE, '..', 'lib.py')).read())
exec(open(os.path.join(HERE, 'common.py')).read())
MOUTH, FROM, TIP = 0.078, 0.07, 0.925
NO = (False, False)

def rapier():
    P = []
    # the pommel: a dark egg with a gold button and a gold collar; the grip, wound in dark leather
    P.append(turned([(-0.108, 0.006, 0.006), (-0.101, 0.0135, 0.0135), (-0.088, 0.0185, 0.0185), (-0.074, 0.0175, 0.0175), (-0.062, 0.0125, 0.0125), (-0.056, 0.0105, 0.0105)], GUARD, 8))
    P.append(ball(V(0, -0.111, 0), 0.0062, GILT, n=6))
    P.append(turned([(-0.061, 0.0118, 0.0118), (-0.058, 0.0142, 0.0142), (-0.053, 0.0142, 0.0142), (-0.05, 0.0118, 0.0118)], GILT, 8, caps=NO))
    P.append(turned([(-0.054, 0.0118, 0.0118), (-0.02, 0.0138, 0.0138), (0.02, 0.0138, 0.0138), (0.05, 0.012, 0.012)], WRAP, 8, caps=NO))
    # the block the quillons leave, gold collars above and below it
    P.append(turned([(0.046, 0.0122, 0.0128), (0.049, 0.0146, 0.0156), (0.053, 0.0146, 0.0156), (0.055, 0.0122, 0.015)], GILT, 8, caps=NO))
    P.append(turned([(0.052, 0.0118, 0.016), (0.056, 0.013, 0.0195), (0.068, 0.013, 0.0195), (0.074, 0.0105, 0.016)], GUARD, 8, e=3))
    P.append(turned([(0.0715, 0.0098, 0.0165), (0.0735, 0.0118, 0.0185), (0.0765, 0.0118, 0.0185), (0.0785, 0.008, 0.0145)], GILT, 8, e=3))
    # the swept guard, one dark bar: the rear quillon curling toward the point, through the block, forward and round as the knuckle bow
    # down to the pommel; a gold line along each of its two edges, a gold ball on the quillon's end
    path = cat([(0.104, -0.094), (0.098, -0.1), (0.086, -0.098), (0.072, -0.084), (0.063, -0.05), (0.062, 0), (0.062, 0.048), (0.05, 0.08), (0.004, 0.094), (-0.045, 0.08), (-0.076, 0.046), (-0.088, 0.02)], 2)
    cs = [V(0, y, z) for y, z in path]; fr = frames(cs, X)
    P.append(skin([oval(c, n1, n2, 0.0046, 0.0078, 6, 3) for c, (n1, n2, _) in zip(cs, fr)], GUARD))
    near = lambda p: min(cs, key=lambda c: (c - p).length)
    for s in (1, -1):
        P.append(skin([[c + n2 * (s * 0.0068) - n1 * 0.0052, c + n2 * (s * 0.0096), c + n2 * (s * 0.0068) + n1 * 0.0052] for c, (n1, n2, _) in zip(cs, fr)], GILT, closed=False, out=lambda p: p - near(p)))
    P.append(ball(cs[0], 0.0085, GILT, axis=(cs[0] - cs[1]).normalized(), n=6))
    # a ring each side of the blade's root, swept from the rear quillon out, toward the point and back to the knuckle bow's root
    for s in (1, -1):
        loop = cat([(0, 0.063, -0.04), (s * 0.026, 0.074, -0.034), (s * 0.041, 0.098, -0.004), (s * 0.03, 0.082, 0.03), (0, 0.062, 0.042)], 3)
        P.append(tube([V(*r) for r in loop], [(0.0038, 0.0038)] * len(loop), Y, GUARD, 6, caps=NO))
        loop = cat([(0, 0.063, -0.022), (s * 0.02, 0.07, -0.014), (s * 0.024, 0.078, 0.004), (0, 0.062, 0.024)], 2)
        P.append(tube([V(*r) for r in loop], [(0.0028, 0.0028)] * len(loop), Y, GILT, 6, caps=NO))
    # the blade: slim, a ridge down each flat, tapering to the point. info G 0 on the ridge to 1 at the edge
    blade = [(FROM - 0.004, 0.0058, 0.0135), (0.3, 0.0052, 0.0125), (0.55, 0.0045, 0.0108), (0.78, 0.0037, 0.0086), (0.875, 0.003, 0.0064), (0.91, 0.002, 0.0034), (TIP, 0.0003, 0.0003)]
    P.append(skin([[V(0, y, w), V(t, y, 0), V(0, y, -w), V(-t, y, 0)] for y, t, w in blade], STEEL, g=lambda i, j, pt: 1 - j % 2, hard=True))
    return join(*P)

def sheath():
    half = lambda y: (0.0108 - 0.0028 * (y - MOUTH) / 0.85, 0.0195 - 0.0095 * (y - MOUTH) / 0.85)     # half thickness, half width
    body = lambda rows, tag, **k: turned([(y, half(y)[0] + d, half(y)[1] + d) for y, d in rows], tag, 10, 2.5, **k)
    P = [body([(MOUTH + 0.05, 0), (0.3, 0), (0.6, 0), (0.895, 0)], LEATHER, caps=NO)]
    # the gold locket with the dark mouth, the band it hangs by with its ring, the gold chape with a small knob
    P.append(body([(MOUTH, 0.0012), (MOUTH + 0.003, 0.0026), (MOUTH + 0.04, 0.0022), (MOUTH + 0.046, 0.0026), (MOUTH + 0.052, 0.0026), (MOUTH + 0.055, 0.0004)], GILT, g=1, caps=NO))
    P.append(skin([oval(V(0, y, 0), X, Z, half(MOUTH)[0] + d, half(MOUTH)[1] + d, 10, 2.5) for y, d in ((MOUTH, 0.0012), (MOUTH, -0.003), (MOUTH + 0.012, -0.004))], GILT, a=0, caps=(False, True), out=lambda c: -Y))
    P.append(body([(0.17, 0.0004), (0.173, 0.0022), (0.197, 0.0022), (0.2, 0.0004)], WRAP, caps=NO))
    c = V(0, 0.185, -(half(0.185)[1] + 0.0085))
    P.append(skin([oval(c + (Z * math.cos(t) + Y * math.sin(t)) * 0.0085, Z * math.cos(t) + Y * math.sin(t), X, 0.0024, 0.0024, 6) for t in (2 * pi * k / 8 for k in range(9))], GILT, caps=NO))
    P.append(body([(0.885, 0.0004), (0.888, 0.0022), (0.92, 0.002), (0.945, 0.0012)], GILT, g=1, caps=(False, True)))
    P.append(ball(V(0, 0.953, 0), 0.008, GILT, n=6))
    return join(*P)

save('rapier', {'rapier': (rapier(), 'blade'), 'rapierSheath': (sheath(), 'sheath')})
print('GEAR_BUILD.rapier: mouth', MOUTH, 'from', FROM, 'tip', TIP)
