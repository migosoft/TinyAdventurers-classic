// What drifts from a dragon's head (#377, the user's look round of 2026-12-02): the fire breathers (red, gold) smoke all the time from
// the nostrils and the corners of the mouth; frosty fog falls from the white dragon's mouth, sinks to the floor and spreads there.
// Stepped like the demons' air (a puff lies where it drifted to), one store per dragon id, seeded from the id and a counter; nothing
// here comes from the demon. Only a built figure that says `air: 'dragon'` bears them: a card and a lying body bear none.
import { CONST, EFFECT } from '../../generated/defs';
import { has } from '../../game/effectBits';
import { registerFrameFx, type FxFrame } from './effects3d';
import { stretchOf } from './figureFx';
import { hash3 } from './rand';
import { puff } from './shapes';
import type { DrawnFig, FxCtx, FxOut } from './types';

/**
 * First guesses, judged on `?r3d=dragon` (builder units of the dragon and seconds; a pair is [least, spread]).
 * - `budget`: the most puffs a dragon has at detail 1. `gone`: s after it left the frame until its store is forgotten; `maxStep` the
 *   longest step; a new store is warmed with `warm` steps of `warmStep`.
 * - `smoke`: `rate` puffs/s of the nostrils (both) and of the mouth's corners (both), `breath` how many times more while the mouth
 *   glows (a breath charges or runs), `gust` [the least share, the swing, rad/s]: it comes in slow gusts, as breathing does; a puff
 *   leaves `out` units/s ahead and `side` to its side, rises at `up`, grows by `grow` of its size over its life.
 * - `fog`: born at the mouth, `wide` units to either side, it falls at `down`, is slowed to `settle` of its speed a second once it
 *   is within `low` units of the floor and spreads there (`spread` units/s); `more`: as `smoke.breath`.
 */
export const DRAGON_FX = {
  budget: { smoke: 130, fog: 220 }, gone: 3, maxStep: 0.05, warm: 90, warmStep: 1 / 30,
  smoke: { rate: [11, 8], breath: 2.5, gust: [0.5, 0.5, 1.65], life: [1.8, 1.6], out: 0.18, side: 0.12, up: [0.3, 0.25], size: [0.15, 0.1], grow: 3.2, rgb: [0.11, 0.095, 0.09], alpha: 0.42, fadeIn: 10, sides: 8, sway: [2.6, 0.2, 2.1, 0.16] },
  fog: { rate: 30, more: 2, life: [3.5, 2.5], wide: 0.24, out: [0, 0.12], side: 0.3, down: [-0.22, -0.3], low: 0.3, settle: 0.02, spread: 0.45, size: [0.2, 0.26], grow: 3, rgb: [0.72, 0.84, 0.98], alpha: 0.2, fadeIn: 3, sides: 8, sway: [1.9, 0.3, 1.5, 0.26] },
} as const;

interface Part { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; seed: number; /** The floor under its birth place. */ floor: number }
export interface DragonStore {
  id: number; temper: 1 | -1; items: Part[]; /** The first `n` are alive. */ n: number;
  rolls: number; /** Births owed: nostrils, corners (or the fog). */ due: [number, number];
  t: number; seen: number; clock: number; /** Tiles per builder unit, the stretch and the alpha of the last frame it was drawn. */ unit: number; st: number; alpha: number;
}
export const DRAGON_STORES = new Map<number, DragonStore>();
/** Forgets every store (tests). */
export function clearDragonFx(): void { DRAGON_STORES.clear(); }

const roll = (m: DragonStore): number => hash3(m.id * 6151 + 29, m.rolls++, 41);
function born(m: DragonStore, cap: number): Part | null {
  if (m.n >= cap) return null;
  const p = (m.items[m.n] ??= { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1, size: 0, seed: 0, floor: 0 });
  m.n++;
  p.age = 0;
  return p;
}

/** Steps a store by `dt` s. `f`: the figure this frame, or null once it left or may bear nothing new (held in ice or stone). */
function step(m: DragonStore, f: DrawnFig | null, dt: number, detail: number, floor: ((x: number, z: number) => number) | undefined): void {
  if (!(dt > 0)) return;
  const D = DRAGON_FX, U = m.unit, V = U * m.st, t = (m.clock += dt), hot = m.temper === 1, S = hot ? D.smoke : D.fog;
  if (f) {
    const fx = Math.cos(f.yaw), fz = Math.sin(f.yaw), more = f.magic?.mouth ?? 0;   // its front; its side is (-fz, fx)
    if (hot && f.vents) {
      const K = D.smoke, gust = (K.gust[0] + K.gust[1] * Math.max(0, Math.sin(t * K.gust[2]))) * (1 + (K.breath - 1) * more) * detail;
      for (let pair = 0; pair < 2; pair++) {
        m.due[pair] += dt * K.rate[pair] * gust;
        for (; m.due[pair] > 1; m.due[pair]--) {
          const p = born(m, Math.round(D.budget.smoke * detail)), at = f.vents[pair * 2 + (roll(m) < 0.5 ? 0 : 1)];
          if (!p || !at) continue;
          const vs = (roll(m) - 0.5) * K.side;
          p.x = at[0]; p.y = at[1]; p.z = at[2];
          p.vx = -fz * vs + fx * K.out; p.vy = K.up[0] + roll(m) * K.up[1]; p.vz = fx * vs + fz * K.out;
          p.life = K.life[0] + roll(m) * K.life[1]; p.size = K.size[0] + roll(m) * K.size[1]; p.seed = roll(m) * 20; p.floor = -Infinity;
        }
      }
    } else if (!hot && f.mouth) {
      const K = D.fog;
      m.due[0] += dt * K.rate * (1 + (K.more - 1) * more) * detail;
      for (; m.due[0] > 1; m.due[0]--) {
        const p = born(m, Math.round(D.budget.fog * detail));
        if (!p) continue;
        const dx = (roll(m) - 0.5) * 2 * K.wide * U, vs = (roll(m) - 0.5) * K.side, vo = K.out[0] + roll(m) * K.out[1];
        p.x = f.mouth[0] - fz * dx; p.y = f.mouth[1]; p.z = f.mouth[2] + fx * dx;
        p.vx = -fz * vs + fx * vo; p.vy = K.down[0] + roll(m) * K.down[1]; p.vz = fx * vs + fz * vo;
        p.life = K.life[0] + roll(m) * K.life[1]; p.size = K.size[0] + roll(m) * K.size[1]; p.seed = roll(m) * 20;
        p.floor = floor ? floor(p.x, p.z) : 0;
      }
    }
    m.due[0] = Math.min(m.due[0], 3); m.due[1] = Math.min(m.due[1], 3);
  }
  for (let i = m.n - 1; i >= 0; i--) {
    const p = m.items[i];
    if ((p.age += dt) > p.life) { const last = --m.n; m.items[i] = m.items[last]; m.items[last] = p; continue; }
    p.vx += Math.sin(t * S.sway[0] + p.seed) * dt * S.sway[1]; p.vz += Math.cos(t * S.sway[2] + p.seed) * dt * S.sway[3];
    if (!hot && p.y - p.floor < D.fog.low * V) {
      // near the floor the fog stops falling and creeps outward along it
      const k = Math.pow(D.fog.settle, dt), l = Math.hypot(p.vx, p.vz) || 1;
      p.vy *= k; p.vx += (p.vx / l) * D.fog.spread * dt; p.vz += (p.vz / l) * D.fog.spread * dt;
    }
    p.x += p.vx * U * dt; p.y = Math.max(p.floor + 0.02, p.y + p.vy * V * dt); p.z += p.vz * U * dt;
  }
}

/** Writes the store's puffs into the lit list: the view's lights show them. */
function draw(m: DragonStore, out: FxOut, ctx: FxCtx): void {
  const S = m.temper === 1 ? DRAGON_FX.smoke : DRAGON_FX.fog;
  for (let i = 0; i < m.n; i++) {
    const p = m.items[i], k = p.age / p.life;
    puff(out.lit, ctx.ax, p.x, p.y, p.z, (p.size * (1 + S.grow * k) * m.unit) / 2, S.rgb, S.alpha * (1 - k) * Math.min(1, k * S.fadeIn) * m.alpha, S.sides);
  }
}

const held = (f: DrawnFig): boolean => has(f.effects, EFFECT.Frozen) || has(f.effects, EFFECT.Petrified);

/** The dragons' smoke and fog of a frame; registered as a frame drawer. */
export function drawDragonFx(out: FxOut, frame: FxFrame): void {
  const ctx = frame.ctx, now = ctx.now, D = DRAGON_FX;
  const dtOf = (m: DragonStore): number => Math.max(0, Math.min(D.maxStep, now - m.t));
  for (let i = 0; i < frame.figs.length; i++) {
    const f = frame.figs[i];
    if (f.air !== 'dragon' || !f.temper || frame.hidden.has(f.id) || f.alpha < 0.05) continue;
    let m = DRAGON_STORES.get(f.id);
    const fresh = !m;
    if (!m) DRAGON_STORES.set(f.id, (m = { id: f.id, temper: f.temper, items: [], n: 0, rolls: 0, due: [0, 0], t: 0, seen: 0, clock: 0, unit: 1, st: 1, alpha: 1 }));
    // (a dragon's breath size is its size against the old sprite: one builder unit is one tile at the red size)
    m.unit = (f.breath ?? CONST.RED_DRAGON_SIZE) / CONST.RED_DRAGON_SIZE; m.st = stretchOf(ctx); m.alpha = f.alpha;
    const bearer = held(f) ? null : f;
    // a dragon that comes into view has smoked all along
    if (fresh) for (let k = 0; k < D.warm; k++) step(m, bearer, D.warmStep, ctx.detail, frame.floor);
    else step(m, bearer, dtOf(m), ctx.detail, frame.floor);
    m.t = m.seen = now;
    draw(m, out, ctx);
  }
  for (const [id, m] of DRAGON_STORES) {
    if (m.seen === now) continue;
    if (now - m.seen >= D.gone || now < m.seen) { DRAGON_STORES.delete(id); continue; }
    // gone from the frame (or lying dead): what is in the air finishes where it was; a hidden one shows nothing
    step(m, null, dtOf(m), ctx.detail, frame.floor);
    m.t = now;
    if (!frame.hidden.has(id)) draw(m, out, ctx);
  }
}

export function registerDragonFx(): void {
  registerFrameFx(drawDragonFx);
}
