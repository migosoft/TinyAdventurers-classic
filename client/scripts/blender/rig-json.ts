// A figure's rest skeleton as JSON for Blender (#493): the input of load-rig.py, so a part modelled there can carry vertex groups named
// after the game's bones. Run from client/:
//   bash -lic 'npx tsx scripts/blender/rig-json.ts ranger <out.json>'
// Output: { version: 1, bones: [{ name, parent: name|null, head: [x,y,z], tail: [x,y,z] }] } in builder units, game axes (left +x, up +y,
// front +z); `tail` is the first child's head, or for a leaf a short stub along the parent's direction. Another figure: add one line to RIGS.
import fs from 'node:fs';
import { RIG as ranger } from '../../src/render3d/ranger/body';
import { RIG as paladin } from '../../src/render3d/paladin/body';
import type { HumanRig } from '../../src/render3d/human/skeleton';

const RIGS: Record<string, HumanRig> = { ranger, paladin };
const STUB = 0.05;

export function rigJson(rig: HumanRig) {
  const names = Object.keys(rig.B).sort((a, b) => rig.B[a] - rig.B[b]), { parent, at } = rig.bs;
  const head = (i: number): number[] => [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]];
  const bones = names.map((name, i) => {
    const kid = parent.findIndex((p) => p === i), h = head(i);
    let tail: number[];
    if (kid >= 0) tail = head(kid);
    else {
      const d = parent[i] >= 0 ? head(parent[i]).map((v, c) => h[c] - v) : [0, 1, 0], l = Math.hypot(d[0], d[1], d[2]) || 1;
      tail = h.map((v, c) => v + (d[c] / l) * STUB);
    }
    return { name, parent: parent[i] < 0 ? null : names[parent[i]], head: h, tail };
  });
  return { version: 1, bones };
}

if (process.argv[1]?.endsWith('rig-json.ts')) {
  const [key, out] = process.argv.slice(2);
  if (!RIGS[key] || !out) throw new Error(`usage: rig-json.ts <${Object.keys(RIGS).join('|')}> <out.json>`);
  fs.writeFileSync(out, JSON.stringify(rigJson(RIGS[key])));
  console.log(`rig ${key}: ${RIGS[key].n} bones -> ${out}`);
}
