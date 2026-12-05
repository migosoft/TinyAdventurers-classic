// A cloth solver for built figures (#524): XPBD particles in the world (builder units) that sit on or drive bones. Pinned particles are
// sewn to a bone and follow it; free ones hang, swing and are kept out of the figure's capsules and off the floor; each particle that
// carries a bone hands that bone a matrix, so the mesh follows the particle. Pure and neutral (no figure's names); stepCloth allocates
// nothing per call (the capsule scratch grows once, with the most colliders seen). No Math.random, no wall clock: the same frames give the same floats.
import { onBone } from './bones';
import { CHAIN } from './chain';
import type { V } from './sdf';

export const CLOTH = { step: 1 / 120, maxDt: CHAIN.maxDt, settle: 0.25, jump: 1, gravity: 9.8, water: { drag: 10, lift: 0.9 }, fallAir: 36 };

/** The look knobs of a piece (the dev page writes them): link compliances, speed damping 1/s, air drag 1/s, the distance kept off a collider, the idle air's speed. */
export interface ClothLook { stretch: number; bend: number; damping: number; drag: number; thick: number; sway: number }
/** A capsule between two points, each a point in a bone's frame (`onBone`), and its radius. */
export interface ClothCollider { a: number; pa: V; b: number; pb: V; r: number }
export interface ClothPiece {
  name: string; cols: number; rows: number;
  /** Per particle (r * cols + c): its bone, -1 none. */
  bone: Int16Array;
  /** Per particle: the bone it is sewn to, -1 free. */
  pin: Int16Array;
  /** 3 per particle: the bind place, builder frame. */
  rest: Float64Array;
  /** The bone that carries the free particles' rest places at a settle. */
  root: number;
  /** Bit i: meets the figure's collider i. */
  colliders: number;
  look: ClothLook;
  links: Int32Array; linkRest: Float64Array; linkBend: Uint8Array;
  /** Per particle: the nearest pinned particle (-1 for a pinned one or a piece without pins) and its rest distance. */
  tether: Int16Array; tetherRest: Float64Array;
  /** 9 per bone-carrying particle (in particle order): its rest frame, builder coordinates. */
  frame0: Float64Array;
}
export interface ClothState {
  pos: Float64Array; prev: Float64Array; pinFrom: Float64Array;
  /** 3 per particle: the particle in the hips' rest frame while held. */
  held: Float64Array; heldOn: boolean; started: boolean; t: number; x: number; z: number;
  /** The last substep's length: the Verlet step's carried displacement is rescaled when it changes. */
  h0: number;
  /** Scratch: this frame's world targets of the pinned particles, and the particles in the model frame. */
  tgt: Float64Array; mp: Float64Array;
}
export interface ClothFrame {
  /** The figure's matrices (model frame), just written; the piece's bones are overwritten. */
  bones: Float32Array;
  /** The foot (tiles), the heading (world rad), builder units per tile. */
  x: number; z: number; yaw: number; k: number;
  /** Frozen or petrified; the hips bone. */
  dt: number; held: boolean; hips: number;
  /** Floor plane at model y 0; the water surface (model y) or none. */
  ground: boolean; surface: number | null;
  /** Wind, builder units/s, world x and z. */
  wind: readonly [number, number] | null;
  /** Upward air (units/s): a fall. */
  up: number;
  /** The colliders on this frame (mask). */
  on: number;
}

/** `d`'s unit vector's Gram-Schmidt frame (x across, y down, z = x * y) from the grid at particle (r, c), into `o[at..at + 9]`; `ox` is the across axis of a one-column piece. */
function axes(pts: Float64Array, cols: number, rows: number, r: number, c: number, ox: readonly number[], o: Float64Array, at: number): void {
  const i = (r * cols + c) * 3, d = r < rows - 1 ? i + cols * 3 : i, u = r < rows - 1 ? i : i - cols * 3;
  let yx = pts[d] - pts[u], yy = pts[d + 1] - pts[u + 1], yz = pts[d + 2] - pts[u + 2];
  let l = Math.sqrt(yx * yx + yy * yy + yz * yz) || 1; yx /= l; yy /= l; yz /= l;
  let ax: number, ay: number, az: number;
  if (cols === 1) { ax = ox[0]; ay = ox[1]; az = ox[2]; } else {
    const rr = r * cols * 3, hi = rr + Math.min(c + 1, cols - 1) * 3, lo = rr + Math.max(c - 1, 0) * 3;
    ax = pts[hi] - pts[lo]; ay = pts[hi + 1] - pts[lo + 1]; az = pts[hi + 2] - pts[lo + 2];
  }
  const dot = ax * yx + ay * yy + az * yz;
  ax -= dot * yx; ay -= dot * yy; az -= dot * yz;
  l = Math.sqrt(ax * ax + ay * ay + az * az) || 1; ax /= l; ay /= l; az /= l;
  o[at] = ax; o[at + 1] = ay; o[at + 2] = az; o[at + 3] = yx; o[at + 4] = yy; o[at + 5] = yz;
  o[at + 6] = ay * yz - az * yy; o[at + 7] = az * yx - ax * yz; o[at + 8] = ax * yy - ay * yx;
}
const BUILDER_X = [1, 0, 0];

export function clothPiece(o: { name: string; cols: number; rows: number; bone: number[]; pin: number[]; rest: V[]; root: number; colliders: number; look: ClothLook }): ClothPiece {
  const { cols, rows } = o, n = cols * rows;
  const rest = new Float64Array(n * 3);
  o.rest.forEach((v, i) => rest.set(v, i * 3));
  const links: number[] = [], bend: number[] = [], at = (r: number, c: number) => r * cols + c;
  const link = (a: number, b: number, isBend: number) => { links.push(a, b); bend.push(isBend); };
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (c + 1 < cols) link(at(r, c), at(r, c + 1), 0);
    if (r + 1 < rows) link(at(r, c), at(r + 1, c), 0);
    if (r + 1 < rows && c + 1 < cols) { link(at(r, c), at(r + 1, c + 1), 0); link(at(r, c + 1), at(r + 1, c), 0); }
    if (c + 2 < cols) link(at(r, c), at(r, c + 2), 1);
    if (r + 2 < rows) link(at(r, c), at(r + 2, c), 1);
  }
  const d = (a: number, b: number) => Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]);
  const linkRest = new Float64Array(links.length / 2);
  for (let k = 0; k < linkRest.length; k++) linkRest[k] = d(links[k * 2], links[k * 2 + 1]);
  const tether = new Int16Array(n).fill(-1), tetherRest = new Float64Array(n);
  for (let i = 0; i < n; i++) if (o.pin[i] < 0) for (let j = 0; j < n; j++) if (o.pin[j] >= 0 && (tether[i] < 0 || d(i, j) < tetherRest[i])) { tether[i] = j; tetherRest[i] = d(i, j); }
  let carrying = 0;
  for (let i = 0; i < n; i++) if (o.bone[i] >= 0) carrying++;
  const frame0 = new Float64Array(carrying * 9);
  for (let r = 0, k = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (o.bone[at(r, c)] >= 0) axes(rest, cols, rows, r, c, BUILDER_X, frame0, k++ * 9);
  return {
    name: o.name, cols, rows, bone: Int16Array.from(o.bone), pin: Int16Array.from(o.pin), rest, root: o.root, colliders: o.colliders, look: o.look,
    links: Int32Array.from(links), linkRest, linkBend: Uint8Array.from(bend), tether, tetherRest, frame0,
  };
}

export function newClothState(p: ClothPiece): ClothState {
  const n = p.cols * p.rows * 3;
  return { pos: new Float64Array(n), prev: new Float64Array(n), pinFrom: new Float64Array(n), held: new Float64Array(n), heldOn: false, started: false, t: 0, x: 0, z: 0, h0: CLOTH.step, tgt: new Float64Array(n), mp: new Float64Array(n) };
}

const P: V = [0, 0, 0], M: V = [0, 0, 0], AX = new Float64Array(9), ROOT_X = [0, 0, 0];
// The capsules of this frame in the world: ax ay az bx by bz r per collider. shortcut: grows once, never shrinks.
let CAP = new Float64Array(7 * 8);

export function stepCloth(p: ClothPiece, s: ClothState, cs: readonly ClothCollider[], f: ClothFrame): void {
  const n = p.cols * p.rows, cy = Math.cos(f.yaw), sy = Math.sin(f.yaw), fx = f.x * f.k, fz = f.z * f.k;
  const dt = f.dt > 0 && Number.isFinite(f.dt) ? f.dt : 0;   // a NaN or negative dt is no time
  s.t += dt;
  if (dt > 0 || f.held || !s.started) {
    // This frame's world targets of the pinned particles.
    for (let i = 0; i < n; i++) if (p.pin[i] >= 0) {
      P[0] = p.rest[i * 3]; P[1] = p.rest[i * 3 + 1]; P[2] = p.rest[i * 3 + 2];
      onBone(f.bones, p.pin[i], P, M);
      s.tgt[i * 3] = fx + cy * M[0] - sy * M[2]; s.tgt[i * 3 + 1] = M[1]; s.tgt[i * 3 + 2] = fz + sy * M[0] + cy * M[2];
    }
    if (cs.length * 7 > CAP.length) CAP = new Float64Array(cs.length * 7);
    for (let k = 0; k < cs.length; k++) {
      const c = cs[k];
      for (let e = 0; e < 2; e++) {
        onBone(f.bones, e ? c.b : c.a, e ? c.pb : c.pa, M);
        CAP[k * 7 + e * 3] = fx + cy * M[0] - sy * M[2]; CAP[k * 7 + e * 3 + 1] = M[1]; CAP[k * 7 + e * 3 + 2] = fz + sy * M[0] + cy * M[2];
      }
      CAP[k * 7 + 6] = c.r;
    }
    if (!s.started) { settle(p, s, cs.length, f); s.started = true; }
    else if (!f.held) {
      if (dt > CLOTH.maxDt || Math.hypot(f.x - s.x, f.z - s.z) > CLOTH.jump) settle(p, s, cs.length, f);
      else {
        // 0.05 of slack keeps a 16.7 ms frame at 2 substeps; the carried displacement is rescaled when the substep length changes (no speed jump)
        const sub = Math.max(1, Math.ceil(dt / CLOTH.step - 0.05)), h = dt / sub;
        if (Math.abs(h - s.h0) > 1e-9) for (let i = 0; i < n; i++) if (p.pin[i] < 0) for (let e = 0; e < 3; e++) s.prev[i * 3 + e] = s.pos[i * 3 + e] - (s.pos[i * 3 + e] - s.prev[i * 3 + e]) * (h / s.h0);
        for (let i = 0; i < sub; i++) substep(p, s, cs.length, f, h, (i + 1) / sub, true);
        s.h0 = h;
      }
    }
    if (f.held) hold(p, s, f); else s.heldOn = false;
    s.pinFrom.set(s.tgt);   // shortcut: the free particles' slots are never read
    s.x = f.x; s.z = f.z;
  }
  write(p, s, f);
}

/** Every particle to its rest place carried by its pin (or the root), then `CLOTH.settle` seconds of substeps with no inertia. */
function settle(p: ClothPiece, s: ClothState, nc: number, f: ClothFrame): void {
  const n = p.cols * p.rows, cy = Math.cos(f.yaw), sy = Math.sin(f.yaw);
  for (let i = 0; i < n; i++) {
    P[0] = p.rest[i * 3]; P[1] = p.rest[i * 3 + 1]; P[2] = p.rest[i * 3 + 2];
    onBone(f.bones, p.pin[i] >= 0 ? p.pin[i] : p.root, P, M);
    s.pos[i * 3] = f.x * f.k + cy * M[0] - sy * M[2]; s.pos[i * 3 + 1] = M[1]; s.pos[i * 3 + 2] = f.z * f.k + sy * M[0] + cy * M[2];
  }
  s.pinFrom.set(s.tgt);
  const sub = Math.round(CLOTH.settle / CLOTH.step);
  for (let i = 0; i < sub; i++) { s.prev.set(s.pos); substep(p, s, nc, f, CLOTH.step, 1, false); }
  s.prev.set(s.pos); s.h0 = CLOTH.step;
}

/** Held: keeps each particle in the hips' frame (the hips bone's matrix, its turn L and place t, in the model frame). */
function hold(p: ClothPiece, s: ClothState, f: ClothFrame): void {
  const n = p.cols * p.rows, m = f.bones, k = f.hips * 16, cy = Math.cos(f.yaw), sy = Math.sin(f.yaw), fx = f.x * f.k, fz = f.z * f.k;
  if (!s.heldOn) {
    // q = L^-1 (p - t), by cofactors: the same as L^T for a rigid L, and exact for the float32 matrix we hand back.
    const a = m[k], b = m[k + 4], c = m[k + 8], e = m[k + 1], g = m[k + 5], h = m[k + 9], i2 = m[k + 2], j2 = m[k + 6], l = m[k + 10];
    const det = a * (g * l - h * j2) - b * (e * l - h * i2) + c * (e * j2 - g * i2) || 1;
    for (let i = 0; i < n; i++) {
      const dx = s.pos[i * 3] - fx, dz = s.pos[i * 3 + 2] - fz;
      const x = cy * dx + sy * dz - m[k + 12], y = s.pos[i * 3 + 1] - m[k + 13], z = -sy * dx + cy * dz - m[k + 14];
      s.held[i * 3] = ((g * l - h * j2) * x + (c * j2 - b * l) * y + (b * h - c * g) * z) / det;
      s.held[i * 3 + 1] = ((h * i2 - e * l) * x + (a * l - c * i2) * y + (c * e - a * h) * z) / det;
      s.held[i * 3 + 2] = ((e * j2 - g * i2) * x + (b * i2 - a * j2) * y + (a * g - b * e) * z) / det;
    }
    s.heldOn = true;
  }
  for (let i = 0; i < n; i++) {
    const a = s.held[i * 3], b = s.held[i * 3 + 1], c = s.held[i * 3 + 2];
    const x = m[k] * a + m[k + 4] * b + m[k + 8] * c + m[k + 12], y = m[k + 1] * a + m[k + 5] * b + m[k + 9] * c + m[k + 13], z = m[k + 2] * a + m[k + 6] * b + m[k + 10] * c + m[k + 14];
    s.pos[i * 3] = fx + cy * x - sy * z; s.pos[i * 3 + 1] = y; s.pos[i * 3 + 2] = fz + sy * x + cy * z;
  }
  s.prev.set(s.pos);
}

/** One substep of length `h`; the pinned particles are `a` of the way from last frame's targets to this frame's when `move`. */
function substep(p: ClothPiece, s: ClothState, nc: number, f: ClothFrame, h: number, a: number, move: boolean): void {
  const { cols, rows, look } = p, { pos, prev, tgt, pinFrom } = s;
  const n = cols * rows, g = CLOTH.gravity, damp = 1 - look.damping * h, hh = h * h;
  const wl = f.wind ? Math.hypot(f.wind[0], f.wind[1]) : 0;
  const wx = f.wind ? f.wind[0] : 0, wz = f.wind ? f.wind[1] : 0, dx = wl > 0 ? wx / wl : 1, dz = wl > 0 ? wz / wl : 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c, j = i * 3;
    if (p.pin[i] >= 0) { for (let e = 0; e < 3; e++) pos[j + e] = move ? pinFrom[j + e] + (tgt[j + e] - pinFrom[j + e]) * a : tgt[j + e]; continue; }
    const wet = f.surface !== null && pos[j + 1] < f.surface, drag = look.drag * (wet ? CLOTH.water.drag : 1), grav = g * (wet ? 1 - CLOTH.water.lift : 1);
    const sw = look.sway * Math.sin(1.1 * s.t + 0.7 * c);
    const ax = wx + sw * dx, az = wz + sw * dz, ay = f.up;
    for (let e = 0; e < 3; e++) {
      const air = e === 0 ? ax : e === 1 ? ay : az, d = (pos[j + e] - prev[j + e]) * damp, v = d / h;
      const acc = (e === 1 ? -grav : 0) + drag * (air - v);
      prev[j + e] = pos[j + e]; pos[j + e] += d + acc * hh;
    }
  }
  // tethers: only pull in
  for (let i = 0; i < n; i++) {
    const t = p.tether[i];
    if (t < 0) continue;
    const x = pos[i * 3] - pos[t * 3], y = pos[i * 3 + 1] - pos[t * 3 + 1], z = pos[i * 3 + 2] - pos[t * 3 + 2], l = Math.sqrt(x * x + y * y + z * z), rl = p.tetherRest[i];
    if (l > rl) { const k = (l - rl) / l; pos[i * 3] -= x * k; pos[i * 3 + 1] -= y * k; pos[i * 3 + 2] -= z * k; }
  }
  // links (XPBD, lambda from 0 each substep)
  const sa = look.stretch / hh, ba = look.bend / hh;
  for (let k = p.linkRest.length - 1; k >= 0; k--) {   // bottom up: the links at the pins get the last word
    const A = p.links[k * 2], B = p.links[k * 2 + 1], wa = p.pin[A] < 0 ? 1 : 0, wb = p.pin[B] < 0 ? 1 : 0;
    if (wa + wb === 0) continue;
    const x = pos[A * 3] - pos[B * 3], y = pos[A * 3 + 1] - pos[B * 3 + 1], z = pos[A * 3 + 2] - pos[B * 3 + 2], l = Math.sqrt(x * x + y * y + z * z);
    if (l < 1e-12) continue;
    const q = (l - p.linkRest[k]) / (wa + wb + (p.linkBend[k] ? ba : sa)) / l;
    pos[A * 3] -= wa * q * x; pos[A * 3 + 1] -= wa * q * y; pos[A * 3 + 2] -= wa * q * z;
    pos[B * 3] += wb * q * x; pos[B * 3 + 1] += wb * q * y; pos[B * 3 + 2] += wb * q * z;
  }
  // capsules, then the floor
  const th = look.thick;
  for (let k = 0; k < nc; k++) {
    if (!((p.colliders & f.on) >> k & 1)) continue;
    const o = k * 7, ux = CAP[o + 3] - CAP[o], uy = CAP[o + 4] - CAP[o + 1], uz = CAP[o + 5] - CAP[o + 2], uu = ux * ux + uy * uy + uz * uz, rr = CAP[o + 6] + th;
    for (let i = 0; i < n; i++) {
      if (p.pin[i] >= 0) continue;
      const j = i * 3, rx = pos[j] - CAP[o], ry = pos[j + 1] - CAP[o + 1], rz = pos[j + 2] - CAP[o + 2];
      const t = uu > 0 ? Math.min(1, Math.max(0, (rx * ux + ry * uy + rz * uz) / uu)) : 0;
      let nx = rx - ux * t, ny = ry - uy * t, nz = rz - uz * t;
      const l2 = nx * nx + ny * ny + nz * nz;
      if (l2 >= rr * rr) continue;
      const l = Math.sqrt(l2);
      if (l < 1e-9) { nx = 0; ny = 1; nz = 0; } else { nx /= l; ny /= l; nz /= l; }
      pos[j] += nx * (rr - l); pos[j + 1] += ny * (rr - l); pos[j + 2] += nz * (rr - l);
    }
  }
  if (f.ground) for (let i = 0; i < n; i++) if (p.pin[i] < 0 && pos[i * 3 + 1] < th) pos[i * 3 + 1] = th;
}

/** Writes each bone-carrying particle's matrix: its frame (down and across to its neighbours, model frame) turned from the rest frame, and its place. */
function write(p: ClothPiece, s: ClothState, f: ClothFrame): void {
  const { cols, rows } = p, n = cols * rows, cy = Math.cos(f.yaw), sy = Math.sin(f.yaw), fx = f.x * f.k, fz = f.z * f.k, mp = s.mp, out = f.bones;
  for (let i = 0; i < n; i++) {
    const dx = s.pos[i * 3] - fx, dz = s.pos[i * 3 + 2] - fz;
    mp[i * 3] = cy * dx + sy * dz; mp[i * 3 + 1] = s.pos[i * 3 + 1]; mp[i * 3 + 2] = -sy * dx + cy * dz;
  }
  if (cols === 1) { const k = p.root * 16; ROOT_X[0] = out[k]; ROOT_X[1] = out[k + 1]; ROOT_X[2] = out[k + 2]; }
  for (let r = 0, k = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c, b = p.bone[i];
    if (b < 0) continue;
    axes(mp, cols, rows, r, c, ROOT_X, AX, 0);
    const F0 = p.frame0, o = k++ * 9, m = b * 16;
    // L = F * F0^T; the matrix is column-major
    for (let col = 0; col < 3; col++) for (let row = 0; row < 3; row++)
      out[m + col * 4 + row] = AX[row] * F0[o + col] + AX[3 + row] * F0[o + 3 + col] + AX[6 + row] * F0[o + 6 + col];
    const rx = p.rest[i * 3], ry = p.rest[i * 3 + 1], rz = p.rest[i * 3 + 2];
    out[m + 3] = out[m + 7] = out[m + 11] = 0; out[m + 15] = 1;
    out[m + 12] = mp[i * 3] - (out[m] * rx + out[m + 4] * ry + out[m + 8] * rz);
    out[m + 13] = mp[i * 3 + 1] - (out[m + 1] * rx + out[m + 5] * ry + out[m + 9] * rz);
    out[m + 14] = mp[i * 3 + 2] - (out[m + 2] * rx + out[m + 6] * ry + out[m + 10] * rz);
  }
}
