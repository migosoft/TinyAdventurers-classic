// A skin figure's resting shape on the CPU (#377, moved here from the demon's figure.ts): the parts skinned by a bone array into one
// `BuiltBuf`, the lamp outline's shape. Called lazily by a figure's `rest()`, never at load (`../built` imports the figures).
import { newBuiltBuf, type BuiltBuf, type V3 } from '../built';
import { onBone } from './bones';
import type { SkinPart } from './mesh';

/** The parts skinned on the CPU by `bones` (a figure's rest pose, from its own placing), the points under the floor clamped to it. */
export function restBuf(parts: readonly SkinPart[], bones: Float32Array): BuiltBuf {
  const verts = parts.reduce((n, p) => n + p.position.length / 3, 0), indices = parts.reduce((n, p) => n + p.index.length, 0);
  const out = newBuiltBuf(verts, indices);
  let v = 0, i = 0;
  const q: V3 = [0, 0, 0], p: V3 = [0, 0, 0];
  for (const part of parts) {
    const n = part.position.length / 3;
    for (let k = 0; k < n; k++) {
      let x = 0, y = 0, z = 0;
      // the file's byte weights sum to a little off 1: divide by their sum
      const sum = part.skinWeight[k * 4] + part.skinWeight[k * 4 + 1] + part.skinWeight[k * 4 + 2] + part.skinWeight[k * 4 + 3] || 1;
      for (let j = 0; j < 4; j++) {
        const w = part.skinWeight[k * 4 + j] / sum;
        if (w === 0) continue;
        p[0] = part.position[k * 3]; p[1] = part.position[k * 3 + 1]; p[2] = part.position[k * 3 + 2];
        onBone(bones, part.skinIndex[k * 4 + j], p, q);
        x += q[0] * w; y += q[1] * w; z += q[2] * w;
      }
      // a figure's longest reaches may lie under the floor (the demon's folded wing fingers do, as in the spike): the outline ends at the floor
      out.position[(v + k) * 3] = x; out.position[(v + k) * 3 + 1] = Math.max(0, y); out.position[(v + k) * 3 + 2] = z;
    }
    for (let k = 0; k < part.index.length; k++) out.index[i + k] = part.index[k] + v;
    v += n; i += part.index.length;
  }
  out.verts = v; out.indices = i;
  return out;
}
