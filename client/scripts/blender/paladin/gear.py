# The Blender source of the shared gear of #493: the Knight Sword, the Golden Sword, the Rusty Sword, the scabbard they share and the
# kite shield (shield.py's shape), as five parts of the game's gear skin. Run headless from anywhere:
#   ~/opt/blender-5.2.5-linux-x64/blender --background --python client/scripts/blender/paladin/gear.py
# It writes client/assets-src/gear/gear.blend; then export:
#   ~/opt/blender-5.2.5-linux-x64/blender --background client/assets-src/gear/gear.blend --python client/scripts/blender/export-skin.py -- client/assets-src/gear/gear.json
# Blender axes against the game's: game (x, y, z) = Blender (x, z, -y); 1 m is 1 builder unit.
# Frames (client/src/render3d/gear/shapes.ts, `SWORD`, `SHIELD`):
# - a sword: the hand grips at the origin, the blade along Blender +z (game +y), its width along Blender y, its thickness along x; on `blade`.
# - the scabbard: built round the blade in the blade's frame, its mouth at z MOUTH; on `sheath`.
# - the shield: the forearm strap at the origin, the forearm along x (the hand toward -x), the face to Blender -y (game +z), the top +z; on `shield`.
# Contract: info R = the material (`GEAR_MAT`) * 0.18. G by the material: blade and rust 0 on the ridge to 1 at the edge, the shield's rim
# 1 on its rune band. B: 1 on the Golden Sword's warmer blade. The shield's sun (shield.py, lib.py `sun`) is `gold`, 9.4. A: 1, 0 on a dark inside (the scabbard's mouth).
# uv: a sword and the scabbard (across, along) in builder units; the shield's face its place in the outline's box (0..1, 0..1; the sun's
# gold relief has it too); the rim's rune band (across: 0 inside to 1 at the rim; along: 0..1 round the outline, clockwise seen from the front).
import bpy, bmesh, math, os
from mathutils import Vector, kdtree
HERE = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE, '..', 'lib.py')).read())
ASSETS = os.path.normpath(os.path.join(HERE, '..', '..', '..', 'assets-src', 'gear'))
pi = math.pi
def sstep(a, b, x):
    t = min(1, max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t)

# GEAR_MAT (gear/shapes.ts): the old materials are whole numbers, the new ones lie 0.2 or 0.4 beside the old one a holder without their
# paint shows them as (steel 6, leather 7, brass 9, string 5)
WRAP, LEATHER = 2, 7
FACE, RIM, GUARD, BLADE, RUST, SCABBARD, BACK, GILT, SUNGOLD = 5.2, 5.6, 5.8, 6.2, 6.4, 7.2, 7.4, 9.2, 9.4
VIEW = {WRAP: (0.13, 0.08, 0.05, 1), LEATHER: (0.30, 0.18, 0.10, 1), FACE: (0.85, 0.80, 0.66, 1), RIM: (0.62, 0.64, 0.67, 1), GUARD: (0.50, 0.52, 0.56, 1),
        BLADE: (0.72, 0.74, 0.78, 1), RUST: (0.42, 0.30, 0.22, 1), SCABBARD: (0.36, 0.32, 0.40, 1), BACK: (0.22, 0.16, 0.12, 1), GILT: (0.80, 0.62, 0.22, 1), SUNGOLD: (0.83, 0.62, 0.18, 1)}

# ================================================================ the swords
# The measures `SWORD` and `GEAR_BUILD.sword` repeat (gear/shapes.test.ts holds them to the points).
GRIP = (-0.062, 0.057)         # the grip's ends along the sword
GUARD_Z, GUARD_HALF = 0.067, 0.11
BASE, TIP = 0.078, 0.93        # the blade's ends
W0, W1, TAPER = 0.033, 0.026, 0.80   # the blade's half width at the base and where the point's curve begins
MOUTH = 0.084                  # the scabbard's mouth

def paint(p, tag, q=None, uv=None):
    """Every point of the part gets the tag, its info (y, z, w) and its uv: (across, along) unless `uv` says otherwise."""
    p.t = [tag] * len(p.v)
    p.q = [q(v) if q else (0, 0, 1) for v in p.v]
    p.uv = [uv(v) if uv else (v.y, v.z) for v in p.v]
    return p

def oval(z, rx, ry, n=12, e=2.0, c=(0, 0)):
    k = 2.0 / e
    return [Vector((c[0] + rx * math.copysign(abs(math.cos(a)) ** k, math.cos(a)), c[1] + ry * math.copysign(abs(math.sin(a)) ** k, math.sin(a)), z))
            for a in (2 * pi * i / n for i in range(n))]

def turned(rows, tag, n=12, e=2.0):
    """A part turned about the sword's axis: rows of (z, rx, ry), closed at both ends."""
    R = [oval(rows[0][0], 0.0004, 0.0004, n)] + [oval(z, rx, ry, n, e) for z, rx, ry in rows] + [oval(rows[-1][0], 0.0004, 0.0004, n)]
    return paint(grid(R, close_u=True, tag=0, out_from=Vector((0, 0, (rows[0][0] + rows[-1][0]) / 2))), tag)

def half_width(z):
    if z <= TAPER: return W0 + (W1 - W0) * (z - BASE) / (TAPER - BASE)
    s = (z - TAPER) / (TIP - TAPER)
    return W1 * max(0, 1 - s ** 2.2) ** 0.75

def blade(tag, warm=0, notches=(), wear=0.0, tip=TIP):
    """The blade: double-edged, a fuller down the lower two thirds, a ridge from there to the point. `notches`: (z, side, depth) cuts into
    an edge; `wear`: how far the edges wander (a share of the width); `tip`: where the blade ends (a broken point ends short and blunt)."""
    zs = [BASE - 0.008] + [BASE + (TAPER - BASE) * k / 12 for k in range(13)] + [TAPER + (TIP - TAPER) * (1 - (1 - k / 9) ** 1.6) for k in range(1, 9)]
    for z, _, _ in notches: zs += [z - 0.009, z - 0.003, z, z + 0.003, z + 0.009]
    zs = sorted(z for z in set(round(z, 4) for z in zs) if z < tip - 0.002)
    def cut(z, side):
        d = 0.0
        for nz, ns, depth in notches:
            if ns == side: d = max(d, depth * max(0, 1 - abs(z - nz) / 0.008))
        return d
    width = {}
    rows = []
    for z in zs:
        w = max(half_width(z), 0.0008); t = 0.0100 - 0.0048 * (z - BASE) / (TIP - BASE)   # thicker than a real blade: seen edge-on at game size it must not vanish
        ridge = sstep(0.52, 0.66, z)           # the fuller runs out into a ridge
        tf = t * (0.45 + 0.75 * ridge)
        e = [w * (1 - wear * (0.5 + 0.5 * math.sin(z * 61 + s * 1.7) * math.sin(z * 23 + s))) - cut(z, s) for s in (1, -1)]
        width[z] = w
        rows.append([Vector((0, e[0], z)), Vector((t, 0.45 * w, z)), Vector((tf, 0, z)), Vector((t, -0.45 * w, z)),
                     Vector((0, -e[1], z)), Vector((-t, -0.45 * w, z)), Vector((-tf, 0, z)), Vector((-t, 0.45 * w, z))])
    # the point (or the break): the last section drawn together
    zl = zs[-1]; wl = max(half_width(zl), 0.0008)
    end = tip if tip >= TIP else tip + 0.004
    # (a broken blade ends in a slanting break)
    rows.append([Vector((0.0003 * math.copysign(1, v.x) if v.x else 0, v.y * (0.02 if tip >= TIP else 0.6), end - (0 if tip >= TIP else 0.011 * (0.5 + 0.5 * v.y / wl)))) for v in rows[-1]])
    rows.append([Vector((0, 0, rows[-1][2].z if tip < TIP else end))] * 8)
    width[end] = wl
    def w_at(z):
        k = min(width, key=lambda a: abs(a - z)); return width[k]
    p = grid(rows, close_u=True, tag=0, out_from=Vector((0, 0, 0.5)))
    return paint(p, tag, q=lambda v: (min(1, abs(v.y) / w_at(v.z)), warm, 1))

def cross_guard(tag, curve=0.0, knob=0.0):
    """A plain bar across the blade, a little heavier at its ends. `curve`: how far its ends lean toward the point; `knob`: a finial's radius."""
    rows = []; N = 9
    for k in range(-N, N + 1):
        u = k / N; y = GUARD_HALF * u
        r = 0.0098 + 0.0022 * abs(u) ** 2.5 + 0.0025 * max(0, 1 - abs(u) / 0.22)      # thicker at the blade (the block) and at the ends
        zc = GUARD_Z + curve * abs(u) ** 2
        rows.append([Vector((r * 0.92 * math.copysign(abs(math.cos(a)) ** 0.6, math.cos(a)), y, zc + r * 1.08 * math.copysign(abs(math.sin(a)) ** 0.6, math.sin(a)))) for a in (2 * pi * i / 8 for i in range(8))])
    def cap(row):
        c = sum(row, Vector()) / len(row); return [c + (v - c) * 0.03 for v in row]
    rows = [cap(rows[0])] + rows + [cap(rows[-1])]
    p = paint(grid(rows, close_u=True, tag=0, out_from=Vector((0, 0, GUARD_Z))), tag)
    if knob:
        for s in (1, -1):
            c = Vector((0, s * (GUARD_HALF + knob * 0.6), GUARD_Z + curve))
            p.add(paint(revolve([(-knob, 0.0004), (-knob * 0.7, knob * 0.71), (0, knob), (knob * 0.7, knob * 0.71), (knob, 0.0004)], c, Vector((0, s, 0)), 8), tag))
    return p

def pommel(tag, boss=False):
    """A wheel pommel: a thick disc on the sword's plane, a low boss on each face, the tang's peened end below."""
    zc = GRIP[0] - 0.022; R = 0.0275
    prof = [(-0.0155, 0.0004), (-0.0150, 0.0105), (-0.0118, 0.0125 if not boss else 0.0150), (-0.0105, 0.0225), (-0.0062, R), (0.0062, R), (0.0105, 0.0225),
            (0.0118, 0.0125 if not boss else 0.0150), (0.0150, 0.0105), (0.0155, 0.0004)]
    p = paint(revolve(prof, Vector((0, 0, zc)), Vector((1, 0, 0)), 14), tag)
    p.add(turned([(zc - R - 0.006, 0.0045, 0.0045), (zc - R - 0.0045, 0.006, 0.006), (zc - R + 0.003, 0.0065, 0.0065)], tag, 8))
    # the collar between grip and wheel
    p.add(turned([(GRIP[0] - 0.004, 0.0125, 0.0155), (GRIP[0] + 0.004, 0.0135, 0.017)], tag, 12))
    return p

def grip(ring=None):
    rows = []
    for k in range(9):
        u = k / 8; z = GRIP[0] + (GRIP[1] - GRIP[0]) * u; s = 1 + 0.10 * math.sin(pi * u) - 0.04 * u
        rows.append((z, 0.0122 * s, 0.0160 * s))
    p = turned(rows, WRAP, 12, 2.2)
    if ring is not None: p.add(turned([(-0.008, 0.0125, 0.0165), (-0.006, 0.0152, 0.0192), (0.001, 0.0152, 0.0192), (0.003, 0.0125, 0.0165)], ring, 12, 2.2))
    return p

def sword(blade_tag, hilt_tag, **k):
    p = grip(hilt_tag if k.get('ring') else None)
    p.add(pommel(hilt_tag, boss=k.get('boss', False)))
    p.add(cross_guard(hilt_tag, k.get('curve', 0.0), k.get('knob', 0.0)))
    p.add(blade(blade_tag, k.get('warm', 0), k.get('notches', ()), k.get('wear', 0.0), k.get('tip', TIP)))
    return p

def scabbard():
    """One sheath for the three swords: a purple-grey body, a steel locket with the dark mouth, two bands it hangs by, a steel chape."""
    def body(rows, tag, n=14, e=2.3):
        return paint(grid([oval(z, rx, ry, n, e) for z, rx, ry in rows], close_u=True, tag=0, out_from=Vector((0, 0, 0.5))), tag)
    S = lambda z: (0.0150 - 0.0035 * (z - MOUTH) / 0.87, 0.039 - 0.0105 * (z - MOUTH) / 0.78)     # half thickness, half width
    p = body([(z, *S(z)) for z in (MOUTH + 0.04, 0.2, 0.35, 0.5, 0.65, 0.78, 0.862)], SCABBARD)
    proud = lambda z, d: (z, S(z)[0] + d, S(z)[1] + d)
    # the locket, and the mouth: its rim steel, the slot inside dark
    p.add(body([proud(MOUTH, 0.0012), proud(MOUTH + 0.003, 0.0022), proud(MOUTH + 0.038, 0.0022), proud(MOUTH + 0.044, 0.0006)], GUARD))
    rx, ry = S(MOUTH)
    lip = [oval(MOUTH, rx + 0.0012, ry + 0.0012, 14, 2.3), oval(MOUTH, rx - 0.0035, ry - 0.0035, 14, 2.3), oval(MOUTH + 0.01, rx - 0.0045, ry - 0.0045, 14, 2.3), oval(MOUTH + 0.01, 0.0004, 0.0004, 14, 2.3)]
    p.add(paint(grid(lip, close_u=True, tag=0, out_from=Vector((0, 0, MOUTH + 0.05))), GUARD, q=lambda v: (0, 0, 1 if abs(v.x / rx) ** 2.3 + abs(v.y / ry) ** 2.3 > 1 else 0)))
    for z in (0.175, 0.30):
        p.add(body([proud(z, 0.0006), proud(z + 0.003, 0.0026), proud(z + 0.02, 0.0026), proud(z + 0.023, 0.0006)], WRAP))
        # the ring the strap goes through, on the rear edge
        c = Vector((0, S(z)[1] + 0.008, z + 0.0115))
        ring = [[c + Vector((0.0028 * math.cos(b) * 1.0, (0.0085 + 0.0028 * math.sin(b)) * math.cos(a), (0.0085 + 0.0028 * math.sin(b)) * math.sin(a))) for b in (2 * pi * j / 6 for j in range(6))] for a in (2 * pi * i / 10 for i in range(11))]
        p.add(paint(grid(ring, close_u=True, tag=0, out_from=c), GUARD))
    # the chape: a steel shoe with a small round end
    ch = [proud(0.855, 0.0006), proud(0.86, 0.002), proud(0.90, 0.002)]
    for k in range(1, 7):
        u = k / 6; z = 0.90 + 0.055 * math.sin(u * pi / 2); f = math.cos(u * pi / 2) ** 0.8
        ch.append((z, max(0.0004, (S(0.90)[0] + 0.002) * f), max(0.0004, (S(0.90)[1] + 0.002) * f)))
    p.add(body(ch, GUARD))
    return p

# ================================================================ the shield (shield.py's shape with the gear's tags, uv and rune band)
def shield():
    ns = dict(globals()); ns['AS_GEAR'] = True
    exec(open(os.path.join(HERE, 'shield.py')).read(), ns)
    p = ns['shield'].pad(); spike = p.t[:]
    p.t = [{0: RIM, 1: BACK, 2: RIM, 3: LEATHER, 4: FACE, 7: SUNGOLD}[t] for t in spike]
    p.q = [(0, 0, 1)] * len(p.v)
    p.uv = [ns['uv'](v) for v in p.v]
    # the rune band: the rim's front, from its inner lip to its outer bevel (profile steps 1 to 4), found by the rim's places before its nicks
    rows = ns['RIM_ROWS']; per = ns['per']; tot = sum(per); NO = ns['NO']; INSET = ns['INSET']
    along = []; acc = 0.0
    for i in range(NO): acc += per[i]; along.append(acc / tot)
    across = [1 - d / INSET for d, _ in ns['prof']]
    kd = kdtree.KDTree(len(rows) * NO)
    for k, row in enumerate(rows):
        for i, v in enumerate(row): kd.insert(v, k * NO + i)
    kd.balance()
    band = {}
    for i, v in enumerate(p.v):
        if spike[i] != 0: continue
        _, j, dist = kd.find(v)
        k, o = divmod(j, NO)
        if dist < 0.006 and 1 <= k <= 4: band[i] = (across[k], along[o]); p.q[i] = (1, 0, 1)
    return p, band, ns['RIVETS']

def band_uv(o, band):
    """The rune band's uv, by corner: a face that crosses the seam (along 1 back to 0) keeps one side of it."""
    l = o.data.uv_layers.active
    for f in o.data.polygons:
        if not all(v in band for v in f.vertices): continue
        vs = [band[v][1] for v in f.vertices]; wrap = max(vs) - min(vs) > 0.5
        for li, v in zip(f.loop_indices, f.vertices):
            a, s = band[v]; l.data[li].uv = (a, s - 1 if wrap and s > 0.5 else s)

# ================================================================ the file
bpy.ops.wm.read_factory_settings(use_empty=True)
coll = setup_scene()
PARTS = {
    'knightSword': sword(BLADE, GUARD),
    'goldenSword': sword(BLADE, GILT, warm=1, curve=0.014, knob=0.0115, boss=True, ring=True),
    'rustySword': sword(RUST, RUST, wear=0.07, tip=0.905, notches=((0.31, 1, 0.011), (0.47, -1, 0.008), (0.575, 1, 0.006), (0.70, 1, 0.012), (0.76, -1, 0.007))),
    'scabbard': scabbard(),
}
BONE = {'knightSword': 'blade', 'goldenSword': 'blade', 'rustySword': 'blade', 'scabbard': 'sheath'}
for name, part in PARTS.items():
    make_object(name, part, coll, uv=True, bone=BONE[name], sharp_deg=32, viewcol=VIEW)
sh, band, rivets = shield()
band_uv(make_object('kiteShield', sh, coll, uv=True, bone='shield', sharp_deg=30, viewcol=VIEW), band)
PARTS['kiteShield'] = sh
os.makedirs(ASSETS, exist_ok=True)
bpy.context.preferences.filepaths.save_version = 0   # no gear.blend1 beside it
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ASSETS, 'gear.blend'))
print('gear:', {k: len(p.v) for k, p in PARTS.items()}, 'points; the rim has', rivets, 'rivets and', len(band), 'band points')
for k, p in PARTS.items(): print(' ', k, 'x', round(min(v.x for v in p.v), 4), round(max(v.x for v in p.v), 4), 'y(game -z)', round(min(v.y for v in p.v), 4), round(max(v.y for v in p.v), 4), 'z(game y)', round(min(v.z for v in p.v), 4), round(max(v.z for v in p.v), 4))
