// The skin figures' bone maths (#377, moved here from the demon's skeleton.ts): 3x3 turns, the per-bone tables of a skeleton, a bone's
// place carried by its parent, and the matrix a bone hands the skinning (its rest point -> the model frame). A figure's own rules (its
// stances, wings, legs) stay in its own skeleton file. Pure, allocates nothing per frame.
//
// A turn is a column-major 3x3 in a Float64Array. The skin's own units are the builder's (left +x, up +y, front +z); the matrices turn
// them into the model frame the built path wants (front +x, up +y, right +z): model x = builder z, model z = -builder x. A matrix is 16
// floats, column-major.
import type { V } from './sdf';

/** A skeleton's tables, bone by bone: `parent` (-1 the root), `at` the bind place, `off` the bind place from the parent's, and the scratch `wr` (world turns, 9 each) and `wp` (world places, 3 each). */
export interface BoneSet { n: number; parent: Int16Array; at: Float64Array; off: Float64Array; wr: Float64Array; wp: Float64Array }

/** The tables of `defs` (name, parent's name, bind place): parents come before their children; throws on a parent not named before. */
export function boneSet(defs: readonly (readonly [name: string, parent: string | null, at: V])[]): BoneSet {
  const n = defs.length, index = new Map<string, number>();
  const parent = new Int16Array(n), at = new Float64Array(n * 3), off = new Float64Array(n * 3);
  defs.forEach((d, i) => {
    if (d[1] !== null && !index.has(d[1])) throw new Error(`bone ${d[0]}: parent ${d[1]} is not named before it`);
    parent[i] = d[1] === null ? -1 : index.get(d[1])!;
    index.set(d[0], i);
  });
  defs.forEach((d, i) => { for (let c = 0; c < 3; c++) { at[i * 3 + c] = d[2][c]; off[i * 3 + c] = d[2][c] - (parent[i] < 0 ? 0 : defs[parent[i]][2][c]); } });
  return { n, parent, at, off, wr: new Float64Array(n * 9), wp: new Float64Array(n * 3) };
}

/** Rotation of Euler angles in YXZ order (three's), column-major. */
export function euler(x: number, y: number, z: number, o: Float64Array): void {
  const a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y), e = Math.cos(z), f = Math.sin(z);
  const ce = c * e, cf = c * f, de = d * e, df = d * f;
  o[0] = ce + df * b; o[1] = a * f; o[2] = cf * b - de;
  o[3] = de * b - cf; o[4] = a * e; o[5] = df + ce * b;
  o[6] = a * d; o[7] = -b; o[8] = a * c;
}
/** `o = a * b`, `a` read from `a[ao..ao + 9]`, `b` from `b[bo..bo + 9]`; `o` is neither of them. */
export function mul3(a: Float64Array, ao: number, b: Float64Array, bo: number, o: Float64Array): void {
  for (let j = 0; j < 9; j += 3) {
    const x = b[bo + j], y = b[bo + j + 1], z = b[bo + j + 2];
    o[j] = a[ao] * x + a[ao + 3] * y + a[ao + 6] * z; o[j + 1] = a[ao + 1] * x + a[ao + 4] * y + a[ao + 7] * z; o[j + 2] = a[ao + 2] * x + a[ao + 5] * y + a[ao + 8] * z;
  }
}
/** The turn by `angle` about the unit axis (x, y, z), into `o`. */
export function about(x: number, y: number, z: number, angle: number, o: Float64Array): void {
  const c = Math.cos(angle), s = Math.sin(angle), k = 1 - c;
  o[0] = c + x * x * k; o[1] = y * x * k + z * s; o[2] = z * x * k - y * s;
  o[3] = x * y * k - z * s; o[4] = c + y * y * k; o[5] = z * y * k + x * s;
  o[6] = x * z * k + y * s; o[7] = y * z * k - x * s; o[8] = c + z * z * k;
}
/** The shortest turn from the unit vector (ax, ay, az) to (bx, by, bz), written to `o` at `at`. */
export function arc(ax: number, ay: number, az: number, bx: number, by: number, bz: number, o: Float64Array, at: number): void {
  const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, c = ax * bx + ay * by + az * bz;
  if (c < -0.999999) {
    // opposite vectors: a half turn about z (never met by a leg)
    o[at] = -1; o[at + 1] = 0; o[at + 2] = 0; o[at + 3] = 0; o[at + 4] = -1; o[at + 5] = 0; o[at + 6] = 0; o[at + 7] = 0; o[at + 8] = 1;
    return;
  }
  // I + [v]x + [v]x^2 / (1 + c)
  const k = 1 / (1 + c);
  o[at] = 1 + k * (-z * z - y * y); o[at + 1] = z + k * x * y; o[at + 2] = -y + k * x * z;
  o[at + 3] = -z + k * x * y; o[at + 4] = 1 + k * (-z * z - x * x); o[at + 5] = x + k * y * z;
  o[at + 6] = y + k * x * z; o[at + 7] = -x + k * y * z; o[at + 8] = 1 + k * (-y * y - x * x);
}

/** Bone `i`'s place: carried by its parent `p`. */
export function placeBone(bs: BoneSet, i: number, p: number): void {
  const { wp, wr, off } = bs, q = i * 3, pr = p * 9, pq = p * 3;
  wp[q] = wp[pq] + wr[pr] * off[q] + wr[pr + 3] * off[q + 1] + wr[pr + 6] * off[q + 2];
  wp[q + 1] = wp[pq + 1] + wr[pr + 1] * off[q] + wr[pr + 4] * off[q + 1] + wr[pr + 7] * off[q + 2];
  wp[q + 2] = wp[pq + 2] + wr[pr + 2] * off[q] + wr[pr + 5] * off[q + 1] + wr[pr + 8] * off[q + 2];
}

/** Fills `out` (`bs.n` x 16 floats, column-major) from the world turns and places: each bone's rest point -> the model frame (its world matrix times the inverse of its bind matrix). */
export function writeMatrices(bs: BoneSet, out: Float32Array): void {
  const { wp: WP, wr: WR, at: AT } = bs;
  for (let i = 0; i < bs.n; i++) {
    const r = i * 9, p = i * 3, m = i * 16;
    // t = P - R * at, then the builder -> model turn on every column (model (x, y, z) = (z, y, -x))
    const tx = WP[p] - (WR[r] * AT[p] + WR[r + 3] * AT[p + 1] + WR[r + 6] * AT[p + 2]);
    const ty = WP[p + 1] - (WR[r + 1] * AT[p] + WR[r + 4] * AT[p + 1] + WR[r + 7] * AT[p + 2]);
    const tz = WP[p + 2] - (WR[r + 2] * AT[p] + WR[r + 5] * AT[p + 1] + WR[r + 8] * AT[p + 2]);
    for (let c = 0; c < 3; c++) { out[m + c * 4] = WR[r + c * 3 + 2]; out[m + c * 4 + 1] = WR[r + c * 3 + 1]; out[m + c * 4 + 2] = -WR[r + c * 3]; out[m + c * 4 + 3] = 0; }
    out[m + 12] = tz; out[m + 13] = ty; out[m + 14] = -tx; out[m + 15] = 1;
  }
}

const LOCAL = new Float64Array(9), TMP = new Float64Array(9);
/**
 * The parent-first walk for a skeleton without special rules: `local(bone, o)` writes each bone's own turn (a 3x3) into `o`; the root
 * stays at its bind place, every other bone is carried by its parent (`placeBone`) and turned by the parent's turn then its own. Then the matrices.
 */
export function placeChain(bs: BoneSet, local: (bone: number, o: Float64Array) => void, out: Float32Array): void {
  for (let i = 0; i < bs.n; i++) {
    local(i, LOCAL);
    const p = bs.parent[i], o = i * 9;
    if (p < 0) {
      for (let a = 0; a < 3; a++) bs.wp[i * 3 + a] = bs.at[i * 3 + a];
      for (let a = 0; a < 9; a++) bs.wr[o + a] = LOCAL[a];
    } else {
      placeBone(bs, i, p);
      mul3(bs.wr, p * 9, LOCAL, 0, TMP);
      for (let a = 0; a < 9; a++) bs.wr[o + a] = TMP[a];
    }
  }
  writeMatrices(bs, out);
}

/** A builder-frame rest point carried by bone `bone`'s matrix (in `m`, from `writeMatrices`) into the model frame; writes `o`. */
export function onBone(m: Float32Array, bone: number, p: V, o: [number, number, number]): [number, number, number] {
  const k = bone * 16;
  o[0] = m[k] * p[0] + m[k + 4] * p[1] + m[k + 8] * p[2] + m[k + 12];
  o[1] = m[k + 1] * p[0] + m[k + 5] * p[1] + m[k + 9] * p[2] + m[k + 13];
  o[2] = m[k + 2] * p[0] + m[k + 6] * p[1] + m[k + 10] * p[2] + m[k + 14];
  return o;
}
