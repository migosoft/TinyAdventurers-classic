# The self-check of the exported gear parts (#486), plain Python: python3 client/scripts/blender/gear/check.py
# Every part hangs on its allowed slot bones only, every point's weights add to 1, the info's material is a known one, and the bows'
# tips lie on `BOW.tipUp` / `tipLow` of client/src/render3d/gear/shapes.ts (a mesh point within 0.01). Prints triangles and sizes.
import json, os, re
HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, '..', '..', '..', 'assets-src', 'gear')
BONES = {'bow': {'bowGrip', 'bowUp', 'bowLow'}, 'longbow': {'bowGrip', 'bowUp', 'bowLow'}, 'string': {'stringUp', 'stringLow'}, 'arrow': {'arrow'}, 'quiver': {'quiver'},
         'rapier': {'blade'}, 'rapierSheath': {'sheath'}, 'knife': {'blade'}, 'knifeSheath': {'sheath'}}
MATS = {0, 1, 2, 3, 4, 5, 5.8, 6, 7, 8, 9, 9.2, 10}
ts = open(os.path.join(HERE, '..', '..', '..', 'src', 'render3d', 'gear', 'shapes.ts')).read()
seen = set(); total = 0
for f in ('bow', 'arrow', 'quiver', 'rapier', 'knife'):
    path = os.path.join(ASSETS, f + '.json'); size = os.path.getsize(path); total += size
    for name, p in json.load(open(path))['parts'].items():
        n = len(p['position']) // 3; seen.add(name)
        assert set(p['bones']) <= BONES[name], (name, p['bones'])
        for i in range(n):
            w = p['skin'][i * 8 + 1::2][:4]; assert abs(sum(w) - 1) < 1e-3, (name, i, w)
            assert round(p['info'][i * 4] / 0.18, 1) in MATS, (name, p['info'][i * 4])
        assert max(p['index']) < n and p['uv'] and len(p['uv']) == n * 2
        if name in ('bow', 'longbow'):
            row = re.search(name + r": \{ tipUp: \[([^\]]+)\], tipLow: \[([^\]]+)\]", ts)
            for tip in row.groups():
                t = [float(x) for x in tip.split(',')]
                d = min(sum((p['position'][i * 3 + k] - t[k]) ** 2 for k in range(3)) ** 0.5 for i in range(n))
                assert d < 0.01, (name, t, d); print(f'  {name} tip {t}: nearest point {d:.4f}')
            assert any(abs(p['position'][i * 3 + 1]) < 0.01 for i in range(n)), 'no grip under the origin'
        print(f"{name}: {len(p['index']) // 3} triangles, {n} points, bones {p['bones']}")
    print(f'{f}.json {size / 1000:.0f} kB')
assert seen == set(BONES), seen ^ set(BONES)
print(f'ok: {len(seen)} parts, {total / 1000:.0f} kB')
