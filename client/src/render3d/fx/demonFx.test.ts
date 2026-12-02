import { beforeEach, describe, expect, it } from 'vitest';
import { ANIM, EFFECT, KIND } from '../../generated/defs';
import { FIGURES } from '../../game/anim/defs';
import { TileMap } from '../../sim/map';
import { newGlowBuf } from '../cards';
import { newFxBuf } from '../models/fx';
import { shown } from '../film';
import { clearBreaths, feedBreath } from './breath';
import { DEMON_FX, DEMON_STORES, clearDemonFx, figureHeat, registerDemonFx } from './demonFx';
import { Effects3d, clearFxRegistry, type FxFrame } from './effects3d';
import { newSmokeBuf } from './smoke';
import { FxTris } from './tris';
import type { DrawnFig, FxOut } from './types';

const map = new TileMap(4, 4, new Uint8Array(16));
const cam = { x: 0, z: 0, pitch: 0.9, yaw: 0.3 };
const ST = 1 / Math.cos(cam.pitch), STEP = 1 / 30;
const newOut = (): FxOut => ({ tris: new FxTris(24000), lit: new FxTris(6000), glows: newGlowBuf(), lights: [], smoke: newSmokeBuf() });

/** A demon at (x, 5): its blade's edge runs east from its right hand, a little bent; `swing` lifts the tip. */
const demon = (id: number, o: Partial<DrawnFig> = {}, x = 5, swing = 0): DrawnFig => ({
  id, kind: KIND.FireDemon, x, z: 5, top: 3.375 * ST, foot: 0, hand: [x, 1, 5], aim: 0, anim: ANIM.Idle, animT: 0, effects: 0, alpha: 1, dashing: false, model: true, side: 0,
  def: FIGURES[KIND.FireDemon], yaw: 0, swingY: 1, arc: 0, bite: -1, spectre: null, form: 1, rig: null, temper: 1,
  blade: [0, 0.25, 0.5, 0.75, 1].map((u): [number, number, number] => [x + 0.6 + 2.2 * u, (1.6 + 0.5 * u * u + swing * u) * ST, 5.4]),
  chest: [x + 0.25, 2.2 * ST, 5], mouth: [x + 0.45, 3 * ST, 5], nostril: [x + 0.45, 3 * ST, 5], eyeL: [x + 0.4, 3.1 * ST, 4.9], eyeR: [x + 0.4, 3.1 * ST, 5.1],
  magic: { gem: 0, flare: 0, chest: 1, mouth: 0 }, air: 'demon', ...o,
});

const frameOf = (now: number, figs: DrawnFig[], o: { hidden?: number[]; detail?: number; floor?: (x: number, z: number) => number } = {}): FxFrame => ({
  ctx: { cam, ax: { right: [Math.cos(cam.yaw), 0, Math.sin(cam.yaw)], up: [Math.sin(cam.yaw) * Math.sin(cam.pitch), Math.cos(cam.pitch), -Math.cos(cam.yaw) * Math.sin(cam.pitch)] }, now, detail: o.detail ?? 1, ballDetail: 2, smokeTone: null },
  figs, ents: new Map(), shots: [], hiddenShots: new Set(), snap: undefined, hidden: new Set(o.hidden ?? []), you: 0, ownCast: null, floor: o.floor,
});

/** Runs `seconds` of frames from `from`; `figs(t)` is the frame's figures. Returns the last frame's output. */
function run(fx: Effects3d, from: number, seconds: number, figs: (t: number) => DrawnFig[], o: Parameters<typeof frameOf>[2] = {}, each?: (out: FxOut) => void): FxOut {
  let out = newOut();
  for (let i = 1; i <= Math.round(seconds / STEP); i++) {
    out = newOut();
    const t = from + i * STEP;
    fx.frame(frameOf(t, figs(t), o), out);
    each?.(out);
  }
  return out;
}
const flat = (out: FxOut): number[] => {
  const a = newFxBuf(), b = newFxBuf();
  out.tris.flush(a, cam, false); out.lit.flush(b, cam, false);
  return [...a.position, ...a.rgba, ...b.position, ...b.rgba, ...out.glows.position, ...out.glows.color];
};
/** A demon whose blade swings up and down, so the beads let go fast. */
const swinging = (id: number, o: Partial<DrawnFig> = {}) => (t: number): DrawnFig[] => [demon(id, o, 5, 0.4 * Math.sin(t * 5))];
const counts = (id: number): number[] => { const m = DEMON_STORES.get(id)!; return [m.tongues.n, m.glows.n, m.embers.n, m.smoke.n, m.beads.n, m.puddles.filter((p) => p.age < DEMON_FX.puddle.life).length]; };

/** The cold demon's own: mist, fog, snow. */
const cold = (id: number): number[] => { const m = DEMON_STORES.get(id)!; return [m.mist.n, m.fog.n, m.snow.n]; };

/** What only the fire demon bears: tongues, embers, smoke, beads, puddles (the soft glows along the blade both have, each in its colours). */
const fireOnly = (id: number): number[] => counts(id).filter((_, i) => i !== 1);

beforeEach(() => { clearFxRegistry(); clearDemonFx(); registerDemonFx(); });

describe('the fire demon\'s effects', () => {
  it('stays within the budgets at every detail, and every number it writes is finite at every age', () => {
    const B = DEMON_FX.budget;
    for (const detail of [1, 0.7, 0.5]) {
      clearDemonFx();
      const peak = [0, 0, 0, 0, 0, 0];
      run(new Effects3d(map), 0, 8, swinging(1, { anim: ANIM.Breath, animT: 1 }), { detail }, (out) => {
        counts(1).forEach((n, i) => { peak[i] = Math.max(peak[i], n); });
        expect(flat(out).every(Number.isFinite)).toBe(true);
        expect(out.tris.dropped + out.lit.dropped).toBe(0);
      });
      const caps = [B.tongues, B.glows, B.embers, B.smoke, Infinity, B.puddles].map((n) => Math.round(n * detail));
      peak.forEach((n, i) => { expect(n).toBeLessThanOrEqual(caps[i]); expect(n).toBeGreaterThan(0); });
    }
  });

  it('is the same picture for the same steps (no Math.random)', () => {
    const once = (): number[] => { clearDemonFx(); return flat(run(new Effects3d(map), 0, 3, swinging(1))); };
    const a = once();
    expect(a.length).toBeGreaterThan(1000);
    expect(once()).toEqual(a);
  });

  it('a frozen and a stone demon bear nothing new; what is in the air finishes', () => {
    for (const e of [EFFECT.Frozen, EFFECT.Petrified]) {
      clearDemonFx();
      const fx = new Effects3d(map);
      // held from the first frame: nothing at all
      run(fx, 0, 1, swinging(1, { effects: 1 << e }));
      expect(counts(1)).toEqual([0, 0, 0, 0, 0, 0]);
      clearDemonFx();
      run(fx, 0, 3, swinging(1));
      expect(counts(1).slice(0, 3).every((n) => n > 0)).toBe(true);
      const held = (): DrawnFig[] => [demon(1, { effects: 1 << e })];
      const before = counts(1);
      run(fx, 3, 0.2, held);
      counts(1).slice(0, 4).forEach((n, i) => expect(n).toBeLessThanOrEqual(before[i]));
      run(fx, 3.2, 7, held);
      expect(counts(1)).toEqual([0, 0, 0, 0, 0, 0]);
    }
  });

  it('shows the spike\'s linear colours as its page does: black stays black, orange turns yellower, light above 1 stays above 1', () => {
    expect(shown([0, 0, 0])).toEqual([0, 0, 0]);
    const mid = shown([0.5, 0.2, 0.02]);
    expect(mid[0]).toBeGreaterThan(0.6); expect(mid[0]).toBeLessThan(1);
    expect(mid[1] / mid[0]).toBeGreaterThan(0.2 / 0.5);
    const hot = shown([3, 2.6, 1.9]);
    expect(Math.min(...hot)).toBeGreaterThan(1);
    expect(shown([1, 0.5, 0.1], 2)).toEqual(shown([2, 1, 0.2]));
  });

  it('a drop that lands in a puddle heats it again instead of lying across it', () => {
    run(new Effects3d(map), 0, 12, () => [demon(1)]);
    const live = DEMON_STORES.get(1)!.puddles.filter((p) => p.age < DEMON_FX.puddle.life), U = 3.375 / 2.68;
    expect(live.length).toBeGreaterThan(0);
    for (const a of live) for (const b of live) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(Math.min(a.size, b.size) * U);
  });

  it('makes nothing for a hidden id', () => {
    const out = run(new Effects3d(map), 0, 1, swinging(1), { hidden: [1] });
    expect(DEMON_STORES.has(1)).toBe(false);
    expect(out.tris.n + out.lit.n + out.glows.n).toBe(0);
  });

  it('two demons have two stores, and the cold one gets nothing of the fire\'s', () => {
    run(new Effects3d(map), 0, 6, (t) => [...swinging(1)(t), demon(2, { temper: -1, kind: KIND.IceDemon }, 12, 0.4 * Math.sin(t * 5))]);
    const a = DEMON_STORES.get(1)!, b = DEMON_STORES.get(2)!;
    expect(a).not.toBe(b);
    for (const k of ['tongues', 'glows', 'embers', 'smoke', 'beads', 'puddles', 'mist', 'fog', 'snow'] as const) expect(a[k]).not.toBe(b[k]);
    expect(counts(1)[5]).toBeGreaterThan(0);
    expect(fireOnly(2)).toEqual([0, 0, 0, 0, 0]);
    // and the fire one nothing of the cold's
    expect(cold(1)).toEqual([0, 0, 0]);
  });

  it('the ice demon\'s blade bears a mist that sinks, within its budget at every detail; no flame, bead or puddle', () => {
    for (const detail of [1, 0.7, 0.5]) {
      clearDemonFx();
      let peak = 0;
      const out = run(new Effects3d(map), 0, 6, () => [demon(2, { temper: -1, kind: KIND.IceDemon })], { detail }, (o) => {
        peak = Math.max(peak, cold(2)[0]);
        expect(flat(o).every(Number.isFinite)).toBe(true);
      });
      expect(peak).toBeGreaterThan(100 * detail);
      expect(peak).toBeLessThanOrEqual(Math.round(DEMON_FX.ice.budget.mist * detail));
      expect(fireOnly(2)).toEqual([0, 0, 0, 0, 0]);
      const m = DEMON_STORES.get(2)!;
      // the blade stands still: every wisp sinks
      for (let i = 0; i < m.mist.n; i++) expect(m.mist.items[i].vy).toBeLessThan(0);
      // drawn as cold light: bluer than red, every one
      expect(out.glows.n).toBeGreaterThanOrEqual(m.mist.n);
      for (let i = 0; i < out.glows.color.length; i += 3) expect(out.glows.color[i + 2]).toBeGreaterThanOrEqual(out.glows.color[i]);
    }
  });

  it('the mist sinks whatever the blade does, and soft cold glows sink with it, within the glows\' budget', () => {
    const ice = (t: number): DrawnFig[] => [demon(2, { temper: -1, kind: KIND.IceDemon }, 5, 0.4 * Math.sin(t * 5))];
    let rising = 0, peak = 0, moved = 0;
    const out = run(new Effects3d(map), 0, 6, ice, {}, () => {
      const m = DEMON_STORES.get(2)!;
      // at birth a wisp only sinks (the sway and the sink act on it afterwards, never upward)
      for (let i = 0; i < m.mist.n; i++) { const p = m.mist.items[i]; if (p.vy >= 0) rising++; moved = Math.max(moved, Math.abs(p.vx) + Math.abs(p.vz)); }
      peak = Math.max(peak, m.glows.n);
    });
    expect(rising).toBe(0);
    // it still keeps the blade's speed sideways
    expect(moved).toBeGreaterThan(0.16);
    expect(peak).toBeGreaterThan(30);
    expect(peak).toBeLessThanOrEqual(DEMON_FX.budget.glows);
    // every glow of the cold demon is bluer than red
    expect(out.glows.n).toBeGreaterThan(cold(2)[0]);
    for (let i = 0; i < out.glows.color.length; i += 3) expect(out.glows.color[i + 2]).toBeGreaterThanOrEqual(out.glows.color[i]);
  });

  it('fog and snow belong to the body: a cold demon without a blade has them, and no mist or glow', () => {
    run(new Effects3d(map), 0, 6, () => [demon(2, { temper: -1, kind: KIND.IceDemon, blade: undefined })]);
    const [mist, fog, snow] = cold(2);
    expect(mist).toBe(0);
    expect(fog).toBeGreaterThan(20);
    expect(snow).toBeGreaterThan(20);
    expect(counts(2)).toEqual([0, 0, 0, 0, 0, 0]);
    // a fire demon without its blade bears nothing
    clearDemonFx();
    run(new Effects3d(map), 0, 2, () => [demon(1, { blade: undefined })]);
    expect(counts(1)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(cold(1)).toEqual([0, 0, 0]);
  });

  it('only a built figure bears them: a card with a temper (no `magic`) gets no store and draws nothing', () => {
    // a card as `Figures3d` lists it: the def's temper and the frame's mouth, none of the built figure's anchors or levels
    const card = (id: number, temper: 1 | -1): DrawnFig => demon(id, { temper, model: false, magic: undefined, blade: undefined, chest: undefined, eyeL: undefined, eyeR: undefined });
    for (const temper of [-1, 1] as const) {
      clearDemonFx();
      let drawn = 0;
      run(new Effects3d(map), 0, 3, () => [card(3, temper)], {}, (out) => { drawn += out.tris.n + out.lit.n + out.glows.n; });
      expect(DEMON_STORES.has(3)).toBe(false);
      expect(drawn).toBe(0);
    }
  });

  it('only a built figure that says so bears them (`air`): a dragon, built with a temper and lights, gets no store, standing or lying (#377)', () => {
    // a built dragon as `Figures3d` lists it: temper, anchors and `magic`, no blade and no `air`; a lying body has no `magic` either
    const dragon = (temper: 1 | -1, lying: boolean): DrawnFig => demon(4, { kind: temper === -1 ? KIND.WhiteDragon : KIND.RedDragon, def: FIGURES[temper === -1 ? KIND.WhiteDragon : KIND.RedDragon], temper, blade: undefined, air: undefined, ...(lying ? { magic: undefined } : {}) });
    for (const temper of [-1, 1] as const) for (const lying of [false, true]) {
      clearDemonFx();
      let drawn = 0;
      run(new Effects3d(map), 0, 3, () => [dragon(temper, lying)], {}, (out) => { drawn += out.tris.n + out.lit.n + out.glows.n + out.lights.length; });
      expect(DEMON_STORES.has(4), `${temper} ${lying}`).toBe(false);
      // (a standing one casts its chest's light, which is the figure effects' and not registered here: nothing at all is drawn)
      expect(drawn, `${temper} ${lying}`).toBe(0);
    }
  });

  it('frosty fog hugs the ice demon\'s body: slow puffs in the lit list, within its budget; none while it is held', () => {
    const F = DEMON_FX.ice.fog, U = 3.375 / 2.68;
    for (const detail of [1, 0.5]) {
      clearDemonFx();
      let peak = 0;
      const out = run(new Effects3d(map), 0, 8, () => [demon(2, { temper: -1, kind: KIND.IceDemon })], { detail }, () => { peak = Math.max(peak, cold(2)[1]); });
      expect(peak).toBeGreaterThan(40 * detail);
      expect(peak).toBeLessThanOrEqual(Math.round(DEMON_FX.ice.budget.fog * detail));
      // the lit list holds the fog and nothing else (a cold demon makes no smoke); a puff just born has no alpha yet and is not written
      expect(out.lit.n).toBeGreaterThan(cold(2)[1] * F.sides * 0.8);
      expect(out.lit.n).toBeLessThanOrEqual(cold(2)[1] * F.sides);
      const m = DEMON_STORES.get(2)!;
      for (let i = 0; i < m.fog.n; i++) {
        const p = m.fog.items[i];
        expect(Math.hypot(p.x - 5, p.z - 5)).toBeLessThan((F.ring[0] + F.ring[1] + 1) * U);
        expect(p.y).toBeGreaterThan(-0.5); expect(p.y).toBeLessThan(3.375 * ST);
        expect(Math.hypot(p.vx, p.vy, p.vz)).toBeLessThan(0.5);
      }
    }
    clearDemonFx();
    run(new Effects3d(map), 0, 1, () => [demon(2, { temper: -1, kind: KIND.IceDemon, effects: 1 << EFFECT.Frozen })]);
    expect(cold(2)).toEqual([0, 0, 0]);
  });

  it('snow falls from the ice demon: small dots that drift down and end at the floor under them, within the budget', () => {
    const S = DEMON_FX.ice.snow, floor = (x: number): number => (x < 5 ? -0.5 : 0);
    for (const detail of [1, 0.5]) {
      clearDemonFx();
      let peak = 0, low = Infinity;
      const out = run(new Effects3d(map), 0, 12, () => [demon(2, { temper: -1, kind: KIND.IceDemon })], { detail, floor }, () => {
        const m = DEMON_STORES.get(2)!;
        peak = Math.max(peak, m.snow.n);
        for (let i = 0; i < m.snow.n; i++) {
          const p = m.snow.items[i];
          expect(p.vy).toBeLessThan(0);
          // the floor under where it was born
          expect([-0.5, 0]).toContain(p.floor);
          expect(p.y).toBeGreaterThanOrEqual(p.floor - 0.05);
          low = Math.min(low, p.y - p.floor);
        }
      });
      expect(peak).toBeGreaterThan(30 * detail);
      expect(peak).toBeLessThanOrEqual(Math.round(DEMON_FX.ice.budget.snow * detail));
      // some reach the floor
      expect(low).toBeLessThan(0.3);
      // the blended list holds the snow and nothing else
      expect(out.tris.n).toBeGreaterThan(0);
      // a flake is one square, at least most of a picture pixel across
      expect(out.tris.n).toBeLessThanOrEqual(cold(2)[2] * 2);
      expect(S.least).toBeGreaterThanOrEqual(0.5 / 16);
      expect(fireOnly(2)).toEqual([0, 0, 0, 0, 0]);
    }
  });

  it('forgets a demon 1 s after it left the frame; until then its flames burn out where they were', () => {
    const fx = new Effects3d(map);
    run(fx, 0, 2, swinging(1));
    const out = run(fx, 2, 0.1, () => []);
    expect(DEMON_STORES.has(1)).toBe(true);
    expect(out.tris.n).toBeGreaterThan(0);
    run(fx, 2.1, DEMON_FX.gone + 0.1, () => []);
    expect(DEMON_STORES.has(1)).toBe(false);
  });

  it('a puddle lies where its drop fell, on the floor\'s height there, not where the blade is now', () => {
    const fx = new Effects3d(map), floor = (x: number): number => (x < 9 ? -0.5 : 0);
    run(fx, 0, 4, swinging(1), { floor });
    const live = (): { x: number; y: number; z: number }[] => DEMON_STORES.get(1)!.puddles.filter((p) => p.age < 0.5).map((p) => ({ x: p.x, y: p.y, z: p.z }));
    const was = live();
    expect(was.length).toBeGreaterThan(0);
    // under the blade (x 5.6 to 7.8), on the floor there
    for (const p of was) { expect(p.x).toBeGreaterThan(5); expect(p.x).toBeLessThan(8.5); expect(p.y).toBeCloseTo(-0.5, 9); }
    // the demon steps 0.5 tiles east: the puddles stay
    fx.frame(frameOf(4 + STEP, [demon(1, {}, 5.5)], { floor }), newOut());
    const now = DEMON_STORES.get(1)!.puddles.filter((p) => p.age < 0.5 + 2 * STEP && p.age > STEP).map((p) => ({ x: p.x, y: p.y, z: p.z }));
    for (const p of was) expect(now).toContainEqual(p);
  });

  it('heat for a fire demon that is neither stone nor ice nor hidden, none for a cold one', () => {
    const list = (figs: DrawnFig[], hidden: number[] = []): unknown[] => figureHeat(figs, new Set(hidden), [], 0);
    const one = list([demon(1)]) as { x: number; y: number; z: number; r: number; h: number }[];
    expect(one).toHaveLength(1);
    expect([one[0].x, one[0].y, one[0].z]).toEqual([5, 0, 5]);
    expect(one[0].h).toBeGreaterThan(3.375 * ST);
    expect(one[0].r).toBeGreaterThan(0.5);
    expect(list([demon(1, { temper: -1 })])).toHaveLength(0);
    expect(list([demon(1, { effects: 1 << EFFECT.Frozen })])).toHaveLength(0);
    expect(list([demon(1, { effects: 1 << EFFECT.Petrified })])).toHaveLength(0);
    expect(list([demon(1)], [1])).toHaveLength(0);
    expect(list([demon(1, { alpha: 0.02 })])).toHaveLength(0);
    expect(list([demon(1), demon(2, {}, 9)])).toHaveLength(2);
  });

  it('a fire breath adds two columns to the heat, none once it has stopped', () => {
    clearBreaths();
    const heat = (now: number): number => figureHeat([demon(1)], new Set(), [], now).length;
    expect(heat(0.5)).toBe(1);
    feedBreath({ id: 7, cold: false, mouth: [0, 2, 0], x: 0, z: 0, aim: 0, reach: 7, half: 0.38, radius: 0.1 }, 0.5, 0.5);
    expect(heat(0.5)).toBe(3);
    expect(heat(5)).toBe(1);
    clearBreaths();
  });
});
