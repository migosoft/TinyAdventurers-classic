// What moves around the fire demon (#442), after the approved spike (#379, #441: `sword.ts`, `extras.ts`): tongues of flame and soft
// glows along the burning scimitar, beads of molten metal that swell on its edge, let go and cool in puddles on the floor, embers from
// the chest's cracks and smoke from the nostrils. Unlike the other figure effects these are stepped, not a function of the clock: a
// flame keeps part of the blade's speed and a puddle lies where its drop fell. One store per demon id (as the Shade's `SMOKES`), seeded
// from the id and a counter. The spike's lengths are builder units (`unit` tiles each, from the figure's drawn height); its heights are
// stretched like the figure (`stretchOf`). The cold demon has a store too and bears nothing of the fire's: a mist that sinks from its
// blade (the spike's), frosty fog round its body and snow falling from it (`DEMON_FX.ice`).
import { ANIM, EFFECT } from '../../generated/defs';
import { has } from '../../game/effectBits';
import { pushGlow } from '../cards';
import { SKEL } from '../demon/skeleton';
import { breathHeat } from './breath';
import { registerFrameFx, type FxFrame } from './effects3d';
import { stretchOf } from './figureFx';
import { shown } from '../film';
import { hash3 } from './rand';
import { dot, groundDisc, groundRing, lerp, puff, PX, smooth, tongue, type MV3, type V3 } from './shapes';
import type { DrawnFig, FxCtx, FxOut } from './types';

/**
 * The numbers: the spike's, in its units (builder units, seconds), but for `budget` (the plan's) and the ones marked "first guess".
 * A pair is [least, spread] unless named otherwise.
 */
export const DEMON_FX = {
  /** The most of each kind per demon at detail 1; the birth rates of all but the beads scale with the detail too. */
  budget: { tongues: 300, glows: 120, embers: 60, smoke: 40, puddles: 36 },
  /** Seconds after the figure left the frame until its store is forgotten; the longest step; the steps a new store is warmed with (the spike's 90 of 1/30 s); the blade speed (units/s) above which it jumped. */
  gone: 1, maxStep: 0.05, warm: 90, warmStep: 1 / 30, jump: 30,
  tongue: {
    rate: 380, from: 0.05, pow: 0.8, life: [0.22, 0.38], side: 0.16, up: [0.7, 1.0], keep: 0.3, size: [0.16, 0.2], shrink: 0.55, lift: 0.5,
    sway: { x: [7, 6, 0.9], x2: [13, 20, 0.5], z: [6, 5, 0.7] },
    /** The shape in the spike's point (-0.5 the root, 0.5 the tip): the rows drawn, the root's half width, the wiggle. */
    rows: [-0.5, -0.38, -0.1, 0.2, 0.5], half: 0.42, wiggle: [0.1, 7, 40], thin: 0.5, fadeIn: 14, solid: 2.5,
    hot: [2.2, 1.87, 0.99], mid: [1.7, 0.714, 0.085], red: [0.9, 0.1, 0], alpha: 0.36,
    /** First guess: the spike adds its tongues to the picture (`alpha` of each), the blended list covers: a tongue is drawn as bright as this many piled up, at its root and at its tip. */
    stack: [4, 1],
    /** First guess: the alpha at a tongue's rim, as a share of its middle's (the spike's rim is a sharp step). */
    rim: 0.6,
  },
  glow: { rate: 50, from: 0.06, life: [0.3, 0.45], side: 0.12, up: [0.35, 0.55], keep: 0.25, size: [0.2, 0.2], shrink: 0.75, alpha: 0.1, sway: [9, 0.6], fadeIn: 8, gain: 2.5 },
  bead: { rate: 3.2, perSpeed: 2.5, from: 0.15, span: 0.83, life: [0.25, 0.45], size: [0.05, 0.04], sag: 0.012, keep: 0.5, g: 9, fall: 4, land: 0.02, hang: [3, 2.6, 1.9], drop: [3, 2.4, 1.5], cap: 24 },
  puddle: {
    life: 2.6, size: [1.1, 1], grow: 0.8, growRate: 6, lift: 0.012, step: 0.0004, sides: 14,
    /** First guess: the share of the spike's radius the pool is full to, and the share its soft rim ends at (the spike's hard disc is softened by its bloom). */
    core: 0.5, soft: 1.15,
  },
  ember: {
    rate: 16, life: [1.4, 2], box: [0.6, 0.6, 0.1], side: 0.15, up: [0.25, 0.4], out: [0.1, 0.15], size: [0.012, 0.022], sway: [3, 0.25, 2.3, 0.2], flicker: 14, fadeIn: 6,
    /** First guess: the least width of an ember (tiles), so it does not fall between the picture's pixels; a soft round of `sides`. */
    least: PX / 2, sides: 6,
  },
  smoke: { rate: [2, 22], gust: [0.4, 0.6, 1.3], life: [1.2, 1.2], at: [0.07, 0.025, -0.06], side: 0.08, up: [0.22, 0.15], out: 0.12, size: [0.08, 0.06], grow: 2.5, rgb: [0.09, 0.07, 0.065], alpha: 0.16, fadeIn: 5, sides: 8 },
  /** The cold demon's. Its blade does not drip (the user's decision): no beads, drops or puddles. */
  ice: {
    budget: { mist: 300, fog: 80, snow: 80 },
    /**
     * The blade's mist: the spike's ice branch of the tongues (soft rounds that sink, sway as the tongues do, swell and thin out), its
     * three colours the fire's with red and blue swapped. `grow`: [the size at birth, what it gains, how fast] as shares of `size`.
     */
    mist: {
      rate: 380, from: 0.05, pow: 0.8, life: [0.45, 0.55], side: 0.16, up: [-0.1, -0.35], keep: 0.3, size: [0.15, 0.17], lift: -0.15, grow: [0.7, 0.9, 3], shrink: 0.35,
      pale: [0.12, 0.55, 1], mid: [0.02, 0.24, 1], deep: [0, 0.04, 0.55], alpha: 0.14, fadeIn: 10,
      /** First guess: the spike's point is a full disc with an eaten rim, the view's glow falls off from its middle: as bright as this many. */
      gain: 2,
    },
    /**
     * The soft glows along the cold blade (the spike's first cloud, which the ice demon keeps: more of them than the fire's, and they
     * sink): their births here, everything else `glow`'s, the colour with red and blue swapped. They share the fire's pool and its budget.
     */
    glow: { rate: 110, from: 0.06, life: [0.3, 0.45], side: 0.12, up: [-0.14, -0.22], keep: 0.25, size: [0.2, 0.2] },
    /**
     * Frosty fog hugging the body (not in the spike; every number a first guess): slow pale puffs born in a ring round the figure's
     * middle line (`ring` units out, up to `high` of its height), drifting outward and sinking a little, lit by the view's lights.
     */
    fog: { rate: 22, life: [2.5, 2], ring: [0.25, 0.45], high: 0.75, out: [0.02, 0.06], up: [-0.06, 0.04], size: [0.45, 0.35], grow: 0.6, rgb: [0.62, 0.72, 0.82], alpha: 0.1, fadeIn: 3, sides: 8 },
    /**
     * Snowflakes falling from the body (the spike's cold embers sink from the chest; these are the plan's: every number a first guess):
     * small pale dots born within `ring` units of the figure's middle line, between `high` [least, spread] of its height, falling at
     * `down` units/s and wandering sideways as the embers do, fading over the last `fade` units above the floor under their birth place.
     */
    snow: { rate: 14, life: [4, 3], ring: 1.3, high: [0.3, 0.6], side: 0.15, down: [-0.3, -0.3], size: [0.035, 0.03], least: PX * 0.75, rgb: [0.85, 0.93, 1], alpha: 0.9, fadeIn: 4, fade: 0.25, flicker: [5, 0.25] },
  },
} as const;

interface Part { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; seed: number; /** A bead's place along the edge while it hangs; -1 once it falls. */ u: number; /** The height a snowflake ends at; -Infinity for the others. */ floor: number }
/** The first `n` of `items` are alive. */
export interface Pool { items: Part[]; n: number }
export interface Puddle { x: number; y: number; z: number; age: number; size: number }
export interface DemonStore {
  id: number; temper: 1 | -1;
  tongues: Pool; glows: Pool; beads: Pool; embers: Pool; smoke: Pool; puddles: Puddle[];
  /** The cold demon's own: the blade's mist, the body's fog, the snow falling from it. */
  mist: Pool; fog: Pool; snow: Pool;
  /** The next puddle's slot, the random counter, the births owed (tongues, glows, beads, embers, smoke, mist, fog, snow). */
  next: number; rolls: number; due: number[];
  /** The clock it was last stepped at and last seen in a frame at; its own clock (the sway's). */
  t: number; seen: number; clock: number;
  /** The blade's point the speed is read off, where it was at the last step, and its speed (units/s). */
  tip: MV3; tipV: MV3; hasTip: boolean;
  /** Tiles per builder unit, the stretch, the foot's height and the figure's alpha, of the last frame it was drawn. */
  unit: number; st: number; foot: number; alpha: number;
}
export const DEMON_STORES = new Map<number, DemonStore>();
/** Forgets every store (tests). */
export function clearDemonFx(): void { DEMON_STORES.clear(); }

const pool = (): Pool => ({ items: [], n: 0 });
function born(p: Pool, cap: number): Part | null {
  if (p.n >= cap) return null;
  const q = (p.items[p.n] ??= { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1, size: 0, seed: 0, u: -1, floor: -Infinity });
  p.n++;
  q.age = 0; q.u = -1; q.floor = -Infinity;
  return q;
}
/** The last live part takes the dead one's place (the loops run from the end). */
function dead(p: Pool, i: number): void {
  const last = --p.n, t = p.items[i];
  p.items[i] = p.items[last]; p.items[last] = t;
}
const newStore = (id: number, temper: 1 | -1): DemonStore => ({
  id, temper, tongues: pool(), glows: pool(), beads: pool(), embers: pool(), smoke: pool(), mist: pool(), fog: pool(), snow: pool(),
  puddles: Array.from({ length: DEMON_FX.budget.puddles }, () => ({ x: 0, y: 0, z: 0, age: Infinity, size: 0 })),
  next: 0, rolls: 0, due: [0, 0, 0, 0, 0, 0, 0, 0], t: 0, seen: 0, clock: 0, tip: [0, 0, 0], tipV: [0, 0, 0], hasTip: false, unit: 1, st: 1, foot: 0, alpha: 1,
});
const roll = (m: DemonStore): number => hash3(m.id * 7919 + 13, m.rolls++, 77);

/** The scimitar's width at `u` (the spike's `width`): the flames are born across it, from the edge to the back. */
const widthAt = (u: number): number => (0.08 + 0.085 * smooth(0, 0.6, u)) * (1 - smooth(0.62, 1, u) ** 1.6) ** 0.8 + 0.0015;
const at: MV3 = [0, 0, 0], back: MV3 = [0, 0, 0];
/** The edge at `u` (0 the grip, 1 the point), between the figure's points. */
function edgeAt(blade: readonly V3[], u: number, out: MV3): MV3 {
  const s = Math.min(blade.length - 1.0001, Math.max(0, u * (blade.length - 1))), i = Math.floor(s), k = s - i, a = blade[i], b = blade[i + 1];
  out[0] = lerp(a[0], b[0], k); out[1] = lerp(a[1], b[1], k); out[2] = lerp(a[2], b[2], k);
  return out;
}
/** The way from the edge to the blade's back: the blade bends toward its back, so the chord's middle lies on that side of the edge's. */
// shortcut: the back is read off the bend of the edge's five points (stretched heights and all), not off the hand bone; hand the figure's blade frame over if a flame is ever seen born beside the blade
function backOf(blade: readonly V3[], out: MV3): void {
  const a = blade[0], b = blade[blade.length - 1], c = blade[(blade.length - 1) >> 1];
  out[0] = (a[0] + b[0]) / 2 - c[0]; out[1] = (a[1] + b[1]) / 2 - c[1]; out[2] = (a[2] + b[2]) / 2 - c[2];
  const l = Math.hypot(out[0], out[1], out[2]);
  if (l < 1e-6) { out[0] = 0; out[1] = 1; out[2] = 0; } else { out[0] /= l; out[1] /= l; out[2] /= l; }
}

/** A flame's birth on the blade at `u`: somewhere across its width, with its own rise and what it keeps of the blade's speed. */
function flame(m: DemonStore, p: Part, blade: readonly V3[], u: number, s: { life: readonly number[]; side: number; up: readonly number[]; keep: number; size: readonly number[] }): void {
  edgeAt(blade, u, at);
  const off = (1 - roll(m)) * widthAt(u) * m.unit;
  p.x = at[0] + back[0] * off; p.y = at[1] + back[1] * off; p.z = at[2] + back[2] * off;
  p.life = s.life[0] + roll(m) * s.life[1];
  p.vx = (roll(m) - 0.5) * s.side + m.tipV[0] * s.keep;
  p.vy = s.up[0] + roll(m) * s.up[1] + m.tipV[1] * s.keep;
  p.vz = (roll(m) - 0.5) * s.side + m.tipV[2] * s.keep;
  p.size = s.size[0] + s.size[1] * roll(m);
  p.seed = roll(m);
}
const move = (m: DemonStore, p: Part, dt: number): void => { p.x += p.vx * m.unit * dt; p.y += p.vy * m.unit * m.st * dt; p.z += p.vz * m.unit * dt; };

/**
 * Steps a store by `dt` s. `f`: the figure this frame, or null once it left (what hangs on the blade lets go). `bear`: whether anything
 * new is born (not while it is held in ice or stone). `floor`: the height a drop lands on.
 */
function step(m: DemonStore, f: DrawnFig | null, dt: number, bear: boolean, detail: number, floor: ((x: number, z: number) => number) | undefined): void {
  if (!(dt > 0)) return;
  const D = DEMON_FX, B = D.budget, U = m.unit, V = U * m.st, t = (m.clock += dt), blade = f?.blade ?? null;
  if (blade) {
    const tip = blade[Math.min(blade.length - 1, 3)], v = m.tipV;
    if (m.hasTip) { v[0] = (tip[0] - m.tip[0]) / dt / U; v[1] = (tip[1] - m.tip[1]) / dt / V; v[2] = (tip[2] - m.tip[2]) / dt / U; }
    if (!m.hasTip || Math.hypot(v[0], v[1], v[2]) > D.jump) v[0] = v[1] = v[2] = 0;
    m.tip[0] = tip[0]; m.tip[1] = tip[1]; m.tip[2] = tip[2]; m.hasTip = true;
    backOf(blade, back);
  } else { m.hasTip = false; m.tipV[0] = m.tipV[1] = m.tipV[2] = 0; }

  if (bear && f && blade && m.temper === 1) {
    const due = m.due, G = D.glow, T = D.tongue, Bd = D.bead, E = D.ember, S = D.smoke;
    const fx = Math.cos(f.yaw), fz = Math.sin(f.yaw);   // the demon's front; its side is (-fz, fx)
    due[0] += dt * T.rate * detail;
    for (; due[0] > 1; due[0]--) { const p = born(m.tongues, Math.round(B.tongues * detail)); if (p) flame(m, p, blade, T.from + (1 - T.from) * roll(m) ** T.pow, T); }
    due[1] += dt * G.rate * detail;
    for (; due[1] > 1; due[1]--) { const p = born(m.glows, Math.round(B.glows * detail)); if (p) flame(m, p, blade, G.from + (1 - G.from) * Math.sqrt(roll(m)), G); }
    due[2] += dt * (Bd.rate + Math.hypot(m.tipV[0], m.tipV[1], m.tipV[2]) * Bd.perSpeed);
    for (; due[2] > 1; due[2]--) {
      const p = born(m.beads, Bd.cap);
      if (!p) continue;
      p.u = Bd.from + Bd.span * roll(m); p.life = Bd.life[0] + roll(m) * Bd.life[1]; p.size = Bd.size[0] + Bd.size[1] * roll(m);
      edgeAt(blade, p.u, at); p.x = at[0]; p.y = at[1]; p.z = at[2];
    }
    if (f.chest) {
      due[3] += dt * E.rate * detail;
      for (; due[3] > 1; due[3]--) {
        const p = born(m.embers, Math.round(B.embers * detail));
        if (!p) continue;
        const dx = (roll(m) - 0.5) * E.box[0] * U, dz = roll(m) * E.box[2] * U, vs = (roll(m) - 0.5) * E.side, vo = E.out[0] + roll(m) * E.out[1];
        p.x = f.chest[0] - fz * dx + fx * dz; p.y = f.chest[1] + (roll(m) - 0.5) * E.box[1] * V; p.z = f.chest[2] + fx * dx + fz * dz;
        p.vx = -fz * vs + fx * vo; p.vy = E.up[0] + roll(m) * E.up[1]; p.vz = fx * vs + fz * vo;
        p.life = E.life[0] + roll(m) * E.life[1]; p.size = E.size[0] + roll(m) * E.size[1]; p.seed = roll(m) * 20;
      }
    }
    const nose = f.nostril ?? f.mouth;
    if (nose) {
      // more while it breathes, and in gusts
      due[4] += dt * (S.rate[0] + (f.anim === ANIM.Breath ? S.rate[1] : 0)) * (S.gust[0] + S.gust[1] * Math.max(0, Math.sin(t * S.gust[2]))) * detail;
      for (; due[4] > 1; due[4]--) {
        const p = born(m.smoke, Math.round(B.smoke * detail));
        if (!p) continue;
        const dx = (roll(m) < 0.5 ? -1 : 1) * S.at[0] * U, dz = S.at[2] * U, vs = (roll(m) - 0.5) * S.side;
        p.x = nose[0] - fz * dx + fx * dz; p.y = nose[1] + S.at[1] * V; p.z = nose[2] + fx * dx + fz * dz;
        p.vx = -fz * vs + fx * S.out; p.vy = S.up[0] + roll(m) * S.up[1]; p.vz = fx * vs + fz * S.out;
        p.life = S.life[0] + roll(m) * S.life[1]; p.size = S.size[0] + roll(m) * S.size[1]; p.seed = roll(m) * 20;
      }
    }
  }
  if (bear && f && m.temper === -1) {
    const due = m.due, I = D.ice, M = I.mist, C = I.glow;
    if (blade) {
      due[5] += dt * M.rate * detail;
      for (; due[5] > 1; due[5]--) {
        const p = born(m.mist, Math.round(I.budget.mist * detail));
        if (!p) continue;
        flame(m, p, blade, M.from + (1 - M.from) * roll(m) ** M.pow, M);
        // cold mist sinks whatever the blade does: it keeps the blade's speed only sideways (the spike's ice branch sets its fall anew)
        p.vy -= m.tipV[1] * M.keep;
      }
      due[1] += dt * C.rate * detail;
      for (; due[1] > 1; due[1]--) { const p = born(m.glows, Math.round(B.glows * detail)); if (p) flame(m, p, blade, C.from + (1 - C.from) * Math.sqrt(roll(m)), C); }
    }
    // the fog and the snow are the body's: they need no blade
    const F = I.fog;
    due[6] += dt * F.rate * detail;
    for (; due[6] > 1; due[6]--) {
      const p = born(m.fog, Math.round(I.budget.fog * detail));
      if (!p) continue;
      const a = roll(m) * Math.PI * 2, r = (F.ring[0] + roll(m) * F.ring[1]) * U, vo = F.out[0] + roll(m) * F.out[1];
      p.x = f.x + Math.cos(a) * r; p.y = f.foot + roll(m) * F.high * f.top; p.z = f.z + Math.sin(a) * r;
      p.vx = Math.cos(a) * vo; p.vy = F.up[0] + roll(m) * F.up[1]; p.vz = Math.sin(a) * vo;
      p.life = F.life[0] + roll(m) * F.life[1]; p.size = F.size[0] + roll(m) * F.size[1]; p.seed = roll(m) * 20;
    }
    const S = I.snow;
    due[7] += dt * S.rate * detail;
    for (; due[7] > 1; due[7]--) {
      const p = born(m.snow, Math.round(I.budget.snow * detail));
      if (!p) continue;
      const a = roll(m) * Math.PI * 2, r = S.ring * Math.sqrt(roll(m)) * U;
      p.x = f.x + Math.cos(a) * r; p.y = f.foot + (S.high[0] + roll(m) * S.high[1]) * f.top; p.z = f.z + Math.sin(a) * r;
      p.vx = (roll(m) - 0.5) * S.side; p.vy = S.down[0] + roll(m) * S.down[1]; p.vz = (roll(m) - 0.5) * S.side;
      p.life = S.life[0] + roll(m) * S.life[1]; p.size = S.size[0] + roll(m) * S.size[1]; p.seed = roll(m) * 20;
      // shortcut: the floor under its birth place, not under where it drifts to (it wanders a fraction of a tile); read the floor each step if snow is ever seen ending in the air beside a pit
      p.floor = floor ? floor(p.x, p.z) : 0;
    }
  }
  for (let i = 0; i < m.due.length; i++) m.due[i] = Math.min(m.due[i], 3);

  lick(m, m.tongues, D.tongue.lift, dt, t);
  lick(m, m.mist, D.ice.mist.lift, dt, t);
  for (let i = m.glows.n - 1; i >= 0; i--) {
    const p = m.glows.items[i];
    if ((p.age += dt) > p.life) { dead(m.glows, i); continue; }
    p.vx += Math.sin(t * D.glow.sway[0] + p.seed * 9) * dt * D.glow.sway[1];
    move(m, p, dt);
  }
  const Bd = D.bead;
  for (let i = m.beads.n - 1; i >= 0; i--) {
    const p = m.beads.items[i];
    p.age += dt;
    if (p.u >= 0) {
      // a bead swells on the edge, then it lets go with half the blade's speed
      if (blade) { edgeAt(blade, p.u, at); p.x = at[0]; p.y = at[1] - Bd.sag * Math.min(1, p.age / p.life) * V; p.z = at[2]; }
      if (p.age > p.life || !blade) { p.u = -1; p.age = 0; p.life = Bd.fall; p.vx = m.tipV[0] * Bd.keep; p.vy = m.tipV[1] * Bd.keep; p.vz = m.tipV[2] * Bd.keep; }
      continue;
    }
    p.vy -= Bd.g * dt;
    move(m, p, dt);
    const ground = floor ? floor(p.x, p.z) : 0;
    if (p.y < ground + Bd.land * U) {
      const cap = Math.round(B.puddles * detail), P = D.puddle, size = p.size * (P.size[0] + P.size[1] * roll(m));
      // a drop that lands in a puddle heats it again (the spike adds its discs up; blended discs that overlap would cut each other)
      let s: Puddle | null = null;
      for (let j = 0; j < cap && !s; j++) {
        const o = m.puddles[j];
        if (o.age < P.life && Math.abs(o.y - ground) < 0.01 && Math.hypot(o.x - p.x, o.z - p.z) < (o.size + size) * (1 + P.grow) * U) s = o;
      }
      if (s) { s.age = 0; s.size = Math.max(s.size, size); }
      else { s = m.puddles[m.next++ % cap]; s.x = p.x; s.y = ground; s.z = p.z; s.age = 0; s.size = size; }
      dead(m.beads, i);
    } else if (p.age > p.life) dead(m.beads, i);
  }
  drift(m, m.embers, dt, t);
  drift(m, m.smoke, dt, t);
  drift(m, m.fog, dt, t);
  drift(m, m.snow, dt, t);
  for (let i = 0; i < m.puddles.length; i++) m.puddles[i].age += dt;
}

/** The tongues sway together and lick sideways as they climb (`lift` units/s² up); the cold blade's mist does the same as it sinks. */
function lick(m: DemonStore, q: Pool, lift: number, dt: number, t: number): void {
  const T = DEMON_FX.tongue.sway, V = m.unit * m.st;
  for (let i = q.n - 1; i >= 0; i--) {
    const p = q.items[i];
    if ((p.age += dt) > p.life) { dead(q, i); continue; }
    const h = (p.y - m.foot) / V;
    p.vx += (Math.sin(t * T.x[0] + h * T.x[1]) * T.x[2] + Math.sin(t * T.x2[0] + p.seed * T.x2[1]) * T.x2[2]) * dt;
    p.vz += Math.cos(t * T.z[0] + h * T.z[1]) * T.z[2] * dt;
    p.vy += lift * dt;
    move(m, p, dt);
  }
}

/** Embers and smoke rise and wander on a slow sway; so do the fog and the falling snow, which ends at its floor. */
function drift(m: DemonStore, q: Pool, dt: number, t: number): void {
  const E = DEMON_FX.ember.sway;
  for (let i = q.n - 1; i >= 0; i--) {
    const p = q.items[i];
    if ((p.age += dt) > p.life || p.y < p.floor) { dead(q, i); continue; }
    p.vx += Math.sin(t * E[0] + p.seed) * dt * E[1]; p.vz += Math.cos(t * E[2] + p.seed) * dt * E[3];
    move(m, p, dt);
  }
}

const rgb: MV3 = [0, 0, 0];

/** Writes what the store holds: tongues, embers, beads and puddles into the blended list, the smoke into the lit one, the soft flames as glows. */
function draw(m: DemonStore, out: FxOut, ctx: FxCtx): void {
  const D = DEMON_FX, U = m.unit, ax = ctx.ax, T = out.tris, al = m.alpha;
  // the puddles first: white-hot, then orange, then a dull red that dies (they do not fade with the figure)
  const P = D.puddle;
  for (let i = 0; i < m.puddles.length; i++) {
    const s = m.puddles[i], k = s.age / P.life;
    if (k > 1) continue;
    const heat = (1 - k) ** 2;
    rgb[0] = 3 * heat + 0.25 * (1 - k); rgb[1] = 2.4 * heat ** 2 + 0.03 * (1 - k); rgb[2] = 1.5 * heat ** 4;
    // the spike adds the disc to the floor: a colour under 1 is its own alpha
    const a = Math.min(1, shown(rgb)[0]);
    if (a <= 0) continue;
    rgb[0] /= a; rgb[1] /= a; rgb[2] /= a;
    // a pool that glows: full to `core` of its radius, then falling off to nothing at `soft` of it
    const r = s.size * (1 + P.grow * Math.min(1, s.age * P.growRate)) * U, y = s.y + (P.lift + P.step * i) * U;
    groundDisc(T, s.x, s.z, y, r * P.core, rgb, a, a, P.sides);
    groundRing(T, s.x, s.z, y, r * P.core, r * P.soft, rgb, a, 0, P.sides);
  }
  const F = D.tongue;
  for (let i = 0; i < m.tongues.n; i++) {
    const p = m.tongues.items[i], k = p.age / p.life;
    tongue(T, ax, p.x, p.y, p.z, p.size * (1 - F.shrink * k) * U, k, p.seed, al, F);
  }
  const G = D.glow;
  for (let i = 0; i < m.glows.n; i++) {
    const p = m.glows.items[i], k = p.age / p.life, a = G.alpha * G.gain * (1 - k) * Math.min(1, k * G.fadeIn) * al;
    rgb[0] = 1; rgb[1] = 0.75 - 0.6 * k; rgb[2] = 0.35 * (1 - k) ** 3;
    if (m.temper === -1) { const r = rgb[0]; rgb[0] = rgb[2]; rgb[2] = r; }
    shown(rgb);
    rgb[0] *= a; rgb[1] *= a; rgb[2] *= a;
    pushGlow(out.glows, p.x, p.y, p.z, (p.size * (1 - G.shrink * k) * U) / 2, rgb, ctx.cam, undefined, 0);
  }
  const Bd = D.bead;
  for (let i = 0; i < m.beads.n; i++) {
    const p = m.beads.items[i], c = p.u >= 0 ? Bd.hang : Bd.drop;
    dot(T, ax, p.x, p.y, p.z, (p.u >= 0 ? p.size * (0.4 + 0.6 * Math.min(1, p.age / p.life)) : p.size) * U, c[0], c[1], c[2], al);
  }
  const E = D.ember;
  for (let i = 0; i < m.embers.n; i++) {
    const p = m.embers.items[i], k = p.age / p.life;
    rgb[0] = 2.4; rgb[1] = 0.9 - 0.6 * k; rgb[2] = 0.15 * (1 - k);
    shown(rgb);
    puff(T, ax, p.x, p.y, p.z, Math.max(E.least, p.size * U) / 2, rgb, (1 - k) * Math.min(1, k * E.fadeIn) * (0.6 + 0.4 * Math.sin(m.clock * E.flicker + p.seed)) * al, E.sides);
  }
  const S = D.smoke;
  for (let i = 0; i < m.smoke.n; i++) {
    const p = m.smoke.items[i], k = p.age / p.life;
    puff(out.lit, ax, p.x, p.y, p.z, (p.size * (1 + S.grow * k) * U) / 2, S.rgb, S.alpha * (1 - k) * Math.min(1, k * S.fadeIn) * al, S.sides);
  }
  const Fg = D.ice.fog;
  for (let i = 0; i < m.fog.n; i++) {
    const p = m.fog.items[i], k = p.age / p.life;
    puff(out.lit, ax, p.x, p.y, p.z, (p.size * (1 + Fg.grow * k) * U) / 2, Fg.rgb, Fg.alpha * (1 - k) * Math.min(1, k * Fg.fadeIn) * al, Fg.sides);
  }
  const Sn = D.ice.snow;
  for (let i = 0; i < m.snow.n; i++) {
    const p = m.snow.items[i], k = p.age / p.life;
    const a = Sn.alpha * (1 - k) * Math.min(1, k * Sn.fadeIn) * smooth(0, Sn.fade * U * m.st, p.y - p.floor) * (1 - Sn.flicker[1] + Sn.flicker[1] * Math.sin(m.clock * Sn.flicker[0] + p.seed)) * al;
    dot(T, ax, p.x, p.y, p.z, Math.max(Sn.least, p.size * U), Sn.rgb[0], Sn.rgb[1], Sn.rgb[2], a);
  }
  const M = D.ice.mist;
  for (let i = 0; i < m.mist.n; i++) {
    const p = m.mist.items[i], k = p.age / p.life, a = M.alpha * M.gain * Math.min(1, k * M.fadeIn) * (1 - k * k) * al;
    const k1 = smooth(0, 0.3, k), k2 = smooth(0.4, 0.9, k);
    for (let c = 0; c < 3; c++) rgb[c] = lerp(lerp(M.pale[c], M.mid[c], k1), M.deep[c], k2);
    shown(rgb);
    rgb[0] *= a; rgb[1] *= a; rgb[2] *= a;
    pushGlow(out.glows, p.x, p.y, p.z, (p.size * (M.grow[0] + M.grow[1] * Math.min(1, k * M.grow[2])) * (1 - M.shrink * k) * U) / 2, rgb, ctx.cam, undefined, 0);
  }
}

const held = (f: DrawnFig): boolean => has(f.effects, EFFECT.Frozen) || has(f.effects, EFFECT.Petrified);

/** The demons' stepped effects of a frame; registered as a frame drawer. */
export function drawDemonFx(out: FxOut, frame: FxFrame): void {
  const ctx = frame.ctx, now = ctx.now, st = stretchOf(ctx), D = DEMON_FX;
  const dtOf = (m: DemonStore): number => Math.max(0, Math.min(D.maxStep, now - m.t));
  for (let i = 0; i < frame.figs.length; i++) {
    const f = frame.figs[i];
    // only a built figure that says so bears them (`air`, `BuiltDrawn.air`: the two demons): a card has a temper for its breath, and
    // none of these; another built figure with a temper (a dragon) has its own look, and a lying body bears none
    if (f.air !== 'demon' || !f.temper || !f.magic || frame.hidden.has(f.id) || f.alpha < 0.05) continue;
    let m = DEMON_STORES.get(f.id);
    const fresh = !m;
    if (!m) DEMON_STORES.set(f.id, (m = newStore(f.id, f.temper)));
    m.unit = f.top / st / SKEL.crown; m.st = st; m.foot = f.foot; m.alpha = f.alpha;
    // a demon that comes into view has burned all along: its flames are up and its puddles lie there
    if (fresh) { if (!held(f)) for (let k = 0; k < D.warm; k++) step(m, f, D.warmStep, true, ctx.detail, frame.floor); }
    else step(m, f, dtOf(m), !held(f), ctx.detail, frame.floor);
    m.t = m.seen = now;
    draw(m, out, ctx);
  }
  for (const [id, m] of DEMON_STORES) {
    if (m.seen === now) continue;
    if (now - m.seen >= D.gone || now < m.seen) { DEMON_STORES.delete(id); continue; }
    // gone from the frame: what is in the air finishes where it was; a hidden one shows nothing
    step(m, null, dtOf(m), false, ctx.detail, frame.floor);
    m.t = now;
    if (!frame.hidden.has(id)) draw(m, out, ctx);
  }
}

/** A column of hot air over a figure, for `FrameInput.figureHeat`: the foot (tiles), the half width and the height (as drawn: stretched like the figure). */
export interface FigureHeat { x: number; y: number; z: number; r: number; h: number }
/** First guesses: the column's half width (tiles) and its height as a share of the figure's. */
// shortcut: the half width is a fixed 1.4 tiles (the demon at its one size); take it from the figure's drawn scale once a demon is drawn at another
const HEAT_COLUMN = { r: 1.4, h: 1.7 } as const;
/**
 * The hot air of the frame's fire demons and of the fire breaths burning at `now`, written into `out` (its objects are reused): none for a cold demon, one held in ice or
 * stone, a hidden or a faint one. The caller passes it to the view only while the heat shimmer is on (`shimmers(params)`).
 */
export function figureHeat(figs: readonly DrawnFig[], hidden: ReadonlySet<number>, out: FigureHeat[], now: number): FigureHeat[] {
  let n = 0;
  for (let i = 0; i < figs.length; i++) {
    const f = figs[i];
    if (f.temper !== 1 || !f.blade || held(f) || hidden.has(f.id) || f.alpha < 0.05) continue;
    const q = (out[n++] ??= { x: 0, y: 0, z: 0, r: 0, h: 0 });
    // `foot` is the drawn body's own (a flier's hangs in the air with it), so the column starts at the body, not on the floor under it
    q.x = f.x; q.y = f.foot; q.z = f.z; q.h = f.top * HEAT_COLUMN.h; q.r = HEAT_COLUMN.r;
  }
  // the fire breaths' columns (#480); `now` is the frame clock the effects pass gets
  n = breathHeat(now, hidden, out, n);
  out.length = n;
  return out;
}

export function registerDemonFx(): void {
  registerFrameFx(drawDemonFx);
}
