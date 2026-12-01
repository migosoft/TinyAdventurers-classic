// The skin figures' mesh helpers (#377, moved here from the demon's body.ts): a part of a figure ready to skin (`SkinPart`), a vertex
// buffer, a curve that follows bones and blends their weights at the joints, a tube along it, and a merge of three.js shapes. Neutral
// tools: only a fix or a speed-up changes them, never a figure's look.
import * as THREE from 'three/webgpu';
import type { Tag, V } from './sdf';

/**
 * One part of a figure, ready to skin. Positions are in the model's bind pose; `info` is four numbers per point whose meaning is the
 * figure's own (the demon's is documented in demon/body.ts, the dragon's in dragon/body.ts); each point hangs on up to four bones (`skinIndex` is a byte: at most 256 bones).
 */
export interface SkinPart {
  position: Float32Array; normal: Float32Array; info: Float32Array; uv: Float32Array | null; skinIndex: Uint8Array; skinWeight: Float32Array; index: Uint32Array;
  /** Where a figure splits a part's index in two draws: the first `solid` indices are the first draw (which triangles come last is the figure's own). */
  solid?: number;
}
/** A figure's parts by name, in build order. */
export type Skin = Record<string, SkinPart>;

/** Area-weighted point normals, step for step as three's `computeVertexNormals` (same float roundings). */
export function normalsOf(pos: Float32Array, idx: Uint32Array): Float32Array {
  const n = new Float32Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const cbx = pos[c] - pos[b], cby = pos[c + 1] - pos[b + 1], cbz = pos[c + 2] - pos[b + 2];
    const abx = pos[a] - pos[b], aby = pos[a + 1] - pos[b + 1], abz = pos[a + 2] - pos[b + 2];
    const x = cby * abz - cbz * aby, y = cbz * abx - cbx * abz, z = cbx * aby - cby * abx;
    for (const v of [a, b, c]) { n[v] += x; n[v + 1] += y; n[v + 2] += z; }
  }
  for (let v = 0; v < n.length; v += 3) {
    const l = Math.sqrt(n[v] * n[v] + n[v + 1] * n[v + 1] + n[v + 2] * n[v + 2]) || 1, k = 1 / l;
    n[v] *= k; n[v + 1] *= k; n[v + 2] *= k;
  }
  return n;
}
export function part(position: Float32Array, index: Uint32Array, info: Float32Array, si: ArrayLike<number>, skinWeight: Float32Array, uv: Float32Array | null, normal = normalsOf(position, index)): SkinPart {
  return { position, normal, info, uv, skinIndex: Uint8Array.from(si), skinWeight, index };
}

export type Wt = [bone: number, weight: number][];
export class Buf {
  pos: number[] = []; idx: number[] = []; uv: number[] = []; info: number[] = []; si: number[] = []; sw: number[] = [];
  get n() { return this.pos.length / 3; }
  push(p: THREE.Vector3, u: number, v: number, tag: Tag, w: Wt) {
    this.pos.push(p.x, p.y, p.z); this.uv.push(u, v); this.info.push(...tag);
    const top = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((s, e) => s + e[1], 0);
    for (let c = 0; c < 4; c++) { this.si.push(top[c]?.[0] ?? 0); this.sw.push((top[c]?.[1] ?? 0) / sum); }
  }
  part(): SkinPart {
    return part(new Float32Array(this.pos), new Uint32Array(this.idx), new Float32Array(this.info), this.si, new Float32Array(this.sw), new Float32Array(this.uv));
  }
}

/** A curve through joints; each stretch between two joints follows one bone, blending into its neighbour near a joint. */
export function chain(pts: V[], bones: number[], last?: (f: number) => Wt) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.5);
  const n = pts.length - 1;
  return {
    n, curve,
    at(u: number): { p: THREE.Vector3; w: Wt } {
      const seg = Math.min(n - 1, Math.floor(u * n)), f = u * n - seg;
      let w: Wt = [[bones[seg], 1]];
      if (last && seg === n - 1) w = last(f);
      else if (f < 0.3 && seg > 0) { const a = 0.5 * (1 - f / 0.3); w = [[bones[seg], 1 - a], [bones[seg - 1], a]]; }
      else if (f > 0.7 && seg < n - 1 && !last) { const a = (0.5 * (f - 0.7)) / 0.3; w = [[bones[seg], 1 - a], [bones[seg + 1], a]]; }
      return { p: curve.getPoint(u), w };
    },
  };
}

export function tube(b: Buf, pts: V[], radii: number[], bones: number[], tag: (u: number) => Tag, rings = 8, radial = 10) {
  const ch = chain(pts, bones), total = ch.n * rings, v0 = b.n;
  const N = new THREE.Vector3(), Bn = new THREE.Vector3(), q = new THREE.Vector3();
  for (let r = 0; r <= total; r++) {
    const u = r / total, { p, w } = ch.at(u), T = ch.curve.getTangent(u);
    const seg = Math.min(ch.n - 1, Math.floor(u * ch.n)), f = u * ch.n - seg, rad = radii[seg] + (radii[seg + 1] - radii[seg]) * f;
    N.crossVectors(T, Math.abs(T.z) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1)).normalize(); Bn.crossVectors(T, N);
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      q.copy(p).addScaledVector(N, Math.cos(a) * rad).addScaledVector(Bn, Math.sin(a) * rad);
      b.push(q, u, j / radial, tag(u), w);
    }
    if (r) for (let j = 0; j < radial; j++) {
      const a = v0 + (r - 1) * radial + j, c = v0 + (r - 1) * radial + ((j + 1) % radial);
      b.idx.push(a, c, a + radial, c, c + radial, a + radial);
    }
  }
}

/** A three.js shape on one bone; `to` is where the bone's frame lies in the model; `tag` goes into every point's info.x. */
export interface PlacedShape { g: THREE.BufferGeometry; m: THREE.Matrix4; bone: number; to: V; tag: number }
/** Merges placed shapes into one part. */
export function placed(shapes: PlacedShape[], keepUv: boolean): SkinPart {
  const info: number[] = [];
  const pos: number[] = [], nor: number[] = [], idx: number[] = [], uv: number[] = [], si: number[] = [], sw: number[] = [];
  for (const { g, m, bone, to, tag } of shapes) {
    g.applyMatrix4(new THREE.Matrix4().makeTranslation(to[0], to[1], to[2]).multiply(m));
    const v0 = pos.length / 3, p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, ix = g.index;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); uv.push(u.getX(i), u.getY(i)); si.push(bone, 0, 0, 0); sw.push(1, 0, 0, 0); info.push(tag, 0, 0, 0); }
    // the icosahedron has no index: its points are already triangle after triangle
    for (let i = 0; i < (ix ? ix.count : p.count); i++) idx.push(v0 + (ix ? ix.getX(i) : i));
  }
  return part(new Float32Array(pos), Uint32Array.from(idx), new Float32Array(info), si, new Float32Array(sw), keepUv ? new Float32Array(uv) : null, new Float32Array(nor));
}
