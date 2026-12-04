// The Paladin's exported parts as one figure for the look-check renderer (#493): the sources of parts-obj.ts's `build:` specs. Each
// export returns one `SkinPart` whose info.x is a colour number (times 0.18, parts-obj.ts's default scale) in the palette below. Run from client/:
//   bash -lic 'npx tsx scripts/blender/parts-obj.ts <dir> figure=build:scripts/blender/paladin/look.ts:helmed'
//   ~/opt/blender-5.2.5-linux-x64/blender --background --python scripts/blender/render-parts.py -- <dir>/figure <dir>/figure.obj --palette "<PALETTE>"
// Exports: helmed, bare (the whole figure), helmedHead, bareHead, shoulders, legs (close-ups, cut by height), face (the bare head and hair alone).
// PALETTE (helmed): steel; dark steel; boss; rivet; the slit's black; mail; leather; belt; tabard; rear panel; plume; the sun's gold
//   0.62,0.64,0.67;0.22,0.23,0.26;0.80,0.80,0.78;0.33,0.34,0.37;0.02,0.02,0.02;0.33,0.12,0.11;0.21,0.13,0.08;0.38,0.34,0.17;0.85,0.80,0.66;0.62,0.58,0.50;0.60,0.07,0.07;0.83,0.62,0.18
// For bare and bareHead the fifth colour (4) is the skin: 0.80,0.60,0.48 (the hair takes the leather's brown).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PALADIN_BUILD, SKIN_PARTS, buildPaladinSkin } from '../../../src/render3d/paladin/body';
import type { SkinPart } from '../../../src/render3d/skin/mesh';

type Name = (typeof SKIN_PARTS)[number];
// (the plate's gold, tag 3.5, rounds to 4)
const COLOUR: Record<Name, number[]> = { mail: [5, 6, 7, 6], plate: [0, 1, 2, 3, 11], cloth: [8, 9], helm: [0, 1, 2, 3, 4], plume: [10], head: [4], hair: [6] };
const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../assets-src/paladin/body.json');

function merged(names: Name[], lo = -1, hi = 9): SkinPart {
  const skin = buildPaladinSkin(JSON.parse(fs.readFileSync(file, 'utf8')));
  const pos: number[] = [], nor: number[] = [], info: number[] = [], idx: number[] = [];
  for (const k of names) {
    const p = skin[k], base = pos.length / 3, y = (i: number) => p.position[i * 3 + 1];
    for (const x of p.position) pos.push(x);
    for (const x of p.normal) nor.push(x);
    for (let v = 0; v < p.position.length / 3; v++) info.push(COLOUR[k][Math.round(p.info[v * 4] / PALADIN_BUILD.tag)] * 0.18, 0, 0, 0);
    for (let t = 0; t < p.index.length; t += 3) {
      const tri = [p.index[t], p.index[t + 1], p.index[t + 2]];
      if (tri.every((i) => y(i) >= lo && y(i) <= hi)) idx.push(...tri.map((i) => i + base));
    }
  }
  // drop the points no triangle uses, so the renderer fits its camera to what is shown
  const map = new Int32Array(pos.length / 3).fill(-1), P: number[] = [], N: number[] = [], I: number[] = [];
  const out = idx.map((i) => { if (map[i] < 0) { map[i] = P.length / 3; P.push(...pos.slice(i * 3, i * 3 + 3)); N.push(...nor.slice(i * 3, i * 3 + 3)); I.push(...info.slice(i * 4, i * 4 + 4)); } return map[i]; });
  const n = P.length / 3;
  return { position: Float32Array.from(P), normal: Float32Array.from(N), info: Float32Array.from(I), uv: null, skinIndex: new Uint8Array(n * 4), skinWeight: new Float32Array(n * 4), index: Uint32Array.from(out) };
}

const HELMED: Name[] = ['mail', 'plate', 'cloth', 'helm', 'plume'], BARE: Name[] = ['mail', 'plate', 'cloth', 'head', 'hair'];
export const helmed = () => merged(HELMED);
export const bare = () => merged(BARE);
export const helmedHead = () => merged(HELMED, 1.38);
export const bareHead = () => merged(BARE, 1.38);
export const face = () => merged(['head', 'hair'], 1.57);
export const shoulders = () => merged(HELMED, 1.16, 1.68);
export const legs = () => merged(HELMED, -1, 1.02);
