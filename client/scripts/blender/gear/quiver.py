# The Blender source of the Ranger's quiver (#486): the part `quiver` of the gear skin.
#   ~/opt/blender-5.2.5-linux-x64/blender --background --python client/scripts/blender/gear/quiver.py
# writes client/assets-src/gear/quiver.blend and quiver.json. Frame (client/src/render3d/gear/shapes.ts): the mouth up (+y), the side
# that lies on the wearer's back in the plane z = 0 with the wearer on +z; the origin on that side, MOUTH under the mouth; on `quiver`.
# MOUTH is `GEAR_BUILD.quiver.mouth` (LENGTH, the foot's distance under it, is this script's own); NOCKS is how far the arrows' nocks stand over the mouth.
import bpy, math, os
HERE = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE, '..', 'lib.py')).read())
exec(open(os.path.join(HERE, 'common.py')).read())
MOUTH, LENGTH, ARROW, N = 0.2, 0.6, 0.86, 16
FOOT = MOUTH - LENGTH
PANEL = (-0.27, 0.10)             # the tooled panel's heights on the outer face
NOCKS = (0.205, 0.265)

wide = curve([(FOOT, 0.03), (FOOT + 0.05, 0.038), (-0.15, 0.044), (0.05, 0.05), (MOUTH, 0.055)])
deep = curve([(FOOT, 0.022), (FOOT + 0.05, 0.028), (-0.15, 0.033), (0.05, 0.038), (MOUTH, 0.042)])
def ring(y, d=0.0, n=N):
    """The quiver's section at the height y, d proud of the leather: its wearer's side on z = 0."""
    return oval(V(0, y, -deep(y)), X, Z, wide(y) + d, deep(y) + d, n, 2.3)
band = lambda rows, tag, g=0: skin([ring(y, d) for y, d in rows], tag, g=g, caps=(False, False))

P = []
# the leather: info G 1 on the tooled panel (the outer face between PANEL's heights)
ys = [FOOT + 0.03, FOOT + 0.07, PANEL[0] - 0.004, PANEL[0], -0.15, -0.03, PANEL[1], PANEL[1] + 0.004, MOUTH - 0.03]
out = lambda pt: -(pt.z + deep(pt.y)) / deep(pt.y)          # 1 on the outer face's middle, -1 on the wearer's side
P.append(skin([ring(y) for y in ys], LEATHER, caps=(False, False), g=lambda i, j, pt: 1 if PANEL[0] - 1e-6 <= pt.y <= PANEL[1] + 1e-6 and out(pt) > 0.5 else 0))
# old gold: the mouth's band with a rolled lip, a ring under the panel, the foot's cap with its small knob
P.append(band([(MOUTH - 0.04, 0.0004), (MOUTH - 0.037, 0.003), (MOUTH - 0.012, 0.0024), (MOUTH - 0.008, 0.0046), (MOUTH, 0.0046), (MOUTH + 0.003, 0.002)], GILT, 1))
P.append(band([(PANEL[0] - 0.018, 0.0004), (PANEL[0] - 0.016, 0.0026), (PANEL[0] - 0.008, 0.0026), (PANEL[0] - 0.006, 0.0004)], GILT))
P.append(skin([ring(FOOT + 0.045, 0.0004), ring(FOOT + 0.042, 0.003), ring(FOOT + 0.012, 0.0028)] +
              [[V(v.x * f, FOOT + 0.012 - 0.014 * (1 - f * f) ** 0.5, -deep(FOOT) + (v.z + deep(FOOT)) * f) for v in ring(FOOT, 0.0028)] for f in (0.85, 0.5, 0.16)], GILT, g=1, caps=(False, True)))
P.append(ball(V(0, FOOT - 0.008, -deep(FOOT)), 0.0085, GILT, n=6))
# the dark inside of the mouth
P.append(skin([ring(MOUTH + 0.003, 0.002), ring(MOUTH + 0.001, -0.004), ring(MOUTH - 0.02, -0.006)], GILT, a=0, caps=(False, True), out=lambda c: Y))
# the feather fringe round the mouth: short dark feathers hanging from under the gold band, on every side but the wearer's
M = 11
for k in range(M):
    a = pi * (-0.36 + 1.72 * k / (M - 1)); long = 0.085 if k % 2 else 0.064; y0 = MOUTH - 0.036
    def on(y, da, lift):          # a point of the surface at the height y, da round from the feather's middle, lift off the leather
        f = lambda x: math.copysign(abs(x) ** (2 / 2.3), x); c, s = math.cos(a + da), -math.sin(a + da)
        return V((wide(y) + lift) * f(c), y, -deep(y) + (deep(y) + lift) * f(s))
    rows = []
    for f, w in ((0, 0.5), (0.3, 1), (0.7, 0.85), (1, 0.06)):
        lift = 0.0035 + 0.0075 * f * f; da = 0.23 * w
        rows.append([on(y0 - long * f, -da, lift), on(y0 - long * f, 0, lift + 0.002), on(y0 - long * f, da, lift)])
    P.append(skin(rows, FEATHER, closed=False, g=lambda i, j, pt: 0 if j == 1 else 1, out=lambda c: V(c.x, 0, c.z + deep(c.y))))
# the arrows: their nocks spread over the mouth, their shafts running together toward the foot
foot = V(0, FOOT + 0.1, -0.03)
for x, up, z in ((-0.028, 0.235, -0.05), (0.004, 0.265, -0.028), (0.03, 0.215, -0.046), (-0.008, 0.205, -0.068), (0.016, 0.25, -0.064)):
    nock = V(x, MOUTH + up, z); fz = (foot - nock).normalized(); fx = V(x + 0.3, 0, z + 1).cross(fz).normalized(); fy = fz.cross(fx)
    P.append(arrow_shape(ARROW, to=up + 0.03, fine=False, place=lambda v: nock + fx * v.x + fy * v.y + fz * v.z))
save('quiver', {'quiver': (join(*P), 'quiver')})
print('GEAR_BUILD.quiver: mouth', MOUTH, 'length', LENGTH, 'nocks', NOCKS, 'panel', PANEL)
