// The Ranger's exported parts as one figure for the look-check renderer (#486): the sources of parts-obj.ts's `build:` specs. Each
// export returns one `SkinPart` whose info.x is a colour number (times 0.18, parts-obj.ts's default scale) in the palette below. Run from client/:
//   bash -lic 'npx tsx scripts/blender/parts-obj.ts <dir> figure=build:scripts/blender/ranger/look.ts:down'
//   ~/opt/blender-5.2.5-linux-x64/blender --background --python scripts/blender/render-parts.py -- <dir>/figure <dir>/figure.obj --palette "<PALETTE>"
// Exports: down (the whole figure, the hair of the hood folded back), up (with `hairUp`), downHead, upHead (the head and shoulders),
// face, faceUp (the head and its hair alone, for `--zoom`), mug (the bare head without the ears' length), hands (the left forearm and hand).
// PALETTE: skin; lip; eye white; iris; hair; dark cloth; boot leather; earring; old gold; brow
//   0.86,0.66,0.55;0.70,0.40,0.38;0.92,0.92,0.90;0.22,0.50,0.20;0.86,0.72,0.42;0.13,0.14,0.16;0.25,0.16,0.10;0.15,0.25,0.75;0.75,0.60,0.25;0.30,0.21,0.12
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { partFromBlend } from '../../../src/render3d/skin/blendPart';
import type { SkinPart } from '../../../src/render3d/skin/mesh';

// the palette's place of each material id (body.py's ids; the head's hair id is the brows)
const COLOUR: Record<number, number> = { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 6: 5, 10: 6, 16: 7, 11: 8 };
const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../assets-src/ranger/body.json');
const anyBone = new Proxy({}, { get: () => 0, has: () => true, getOwnPropertyDescriptor: () => ({ configurable: true, enumerable: true, value: 0 }) }) as Record<string, number>;

function merged(names: string[], lo = -1, hi = 9, wide = 9, from = -9): SkinPart {
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  const pos: number[] = [], nor: number[] = [], info: number[] = [], idx: number[] = [];
  for (const k of names) {
    const p = partFromBlend(json, k, anyBone), base = pos.length / 3, y = (i: number) => p.position[i * 3 + 1], x = (i: number) => Math.abs(p.position[i * 3]);
    for (const v of p.position) pos.push(v);
    for (const v of p.normal) nor.push(v);
    for (let v = 0; v < p.position.length / 3; v++) { const id = Math.round(p.info[v * 4] / 0.18); info.push((k === 'head' && id === 4 ? 9 : COLOUR[id]) * 0.18, 0, 0, 0); }
    for (let t = 0; t < p.index.length; t += 3) {
      const tri = [p.index[t], p.index[t + 1], p.index[t + 2]];
      if (tri.every((i) => y(i) >= lo && y(i) <= hi && p.position[i * 3] >= from && x(i) <= wide)) idx.push(...tri.map((i) => i + base));
    }
  }
  // drop the points no triangle uses, so the renderer fits its camera to what is shown
  const map = new Int32Array(pos.length / 3).fill(-1), P: number[] = [], N: number[] = [], I: number[] = [];
  const out = idx.map((i) => { if (map[i] < 0) { map[i] = P.length / 3; P.push(...pos.slice(i * 3, i * 3 + 3)); N.push(...nor.slice(i * 3, i * 3 + 3)); I.push(...info.slice(i * 4, i * 4 + 4)); } return map[i]; });
  const n = P.length / 3;
  return { position: Float32Array.from(P), normal: Float32Array.from(N), info: Float32Array.from(I), uv: null, skinIndex: new Uint8Array(n * 4), skinWeight: new Float32Array(n * 4), index: Uint32Array.from(out) };
}

export const down = () => merged(['body', 'head', 'hair']);
export const up = () => merged(['body', 'head', 'hairUp']);
export const downHead = () => merged(['body', 'head', 'hair'], 1.36, 9, 0.3);
export const upHead = () => merged(['body', 'head', 'hairUp'], 1.36, 9, 0.3);
export const face = () => merged(['head', 'hair']);
export const faceUp = () => merged(['head', 'hairUp']);
export const mug = () => merged(['head'], 1.5, 9, 0.075);
export const hands = () => merged(['body'], 0.8, 1.2, 9, 0.36);
