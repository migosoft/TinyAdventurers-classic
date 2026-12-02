import { beforeEach, describe, expect, it } from 'vitest';
import { ANIM, EFFECT, KIND } from '../../generated/defs';
import { FIGURES } from '../../game/anim/defs';
import { TileMap } from '../../sim/map';
import { newGlowBuf } from '../cards';
import { DRAGON_STORES, clearDragonFx, registerDragonFx } from './dragonFx';
import { Effects3d, clearFxRegistry, type FxFrame } from './effects3d';
import { newSmokeBuf } from './smoke';
import { FxTris } from './tris';
import type { DrawnFig, FxOut } from './types';

const map = new TileMap(4, 4, new Uint8Array(16));
const cam = { x: 0, z: 0, pitch: 0.9, yaw: 0.3 };
const newOut = (): FxOut => ({ tris: new FxTris(24000), lit: new FxTris(6000), glows: newGlowBuf(), lights: [], smoke: newSmokeBuf() });
/** A built dragon at (5, 5) facing east, its head 3 tiles up. */
const dragon = (id: number, temper: 1 | -1, o: Partial<DrawnFig> = {}): DrawnFig => ({
  id, kind: temper === 1 ? KIND.RedDragon : KIND.WhiteDragon, x: 5, z: 5, top: 4, foot: 0, hand: [5, 1, 5], aim: 0, anim: ANIM.Idle, animT: 0, effects: 0, alpha: 1, dashing: false, model: true, side: 0,
  def: FIGURES[KIND.RedDragon], yaw: 0, swingY: 1, arc: 0, bite: -1, spectre: null, form: 1, rig: null, temper, breath: 2.5,
  mouth: [8, 3, 5], vents: [[8.2, 3.1, 5.1], [8.2, 3.1, 4.9], [7.6, 3, 5.2], [7.6, 3, 4.8]], magic: { gem: 0, flare: 0, chest: 0.3, mouth: 0 }, air: 'dragon', ...o,
});
const frameOf = (now: number, figs: DrawnFig[]): FxFrame => ({
  ctx: { cam, ax: { right: [Math.cos(cam.yaw), 0, Math.sin(cam.yaw)], up: [Math.sin(cam.yaw) * Math.sin(cam.pitch), Math.cos(cam.pitch), -Math.cos(cam.yaw) * Math.sin(cam.pitch)] }, now, detail: 1, ballDetail: 2, smokeTone: null },
  figs, ents: new Map(), shots: [], hiddenShots: new Set(), snap: undefined, hidden: new Set(), you: 0, ownCast: null,
});
function run(fx: Effects3d, from: number, seconds: number, figs: DrawnFig[]): FxOut {
  let out = newOut();
  for (let i = 1; i <= Math.round(seconds * 30); i++) { out = newOut(); fx.frame(frameOf(from + i / 30, figs), out); }
  return out;
}
const ys = (id: number): number[] => { const m = DRAGON_STORES.get(id)!; return m.items.slice(0, m.n).map((p) => p.y); };

beforeEach(() => { clearFxRegistry(); clearDragonFx(); registerDragonFx(); });

describe('the dragons\' smoke and fog (#377)', () => {
  it('a fire breather smokes from its head: lit puffs, none below the vents, none in the blended list', () => {
    const out = run(new Effects3d(map), 0, 2, [dragon(1, 1)]);
    expect(DRAGON_STORES.get(1)!.n).toBeGreaterThan(10);
    expect(Math.min(...ys(1))).toBeGreaterThanOrEqual(3);
    expect(Math.max(...ys(1))).toBeGreaterThan(3.5);
    expect(out.lit.n).toBeGreaterThan(0); expect(out.tris.n).toBe(0);
  });
  it('fog falls from the white dragon\'s mouth and stays on the floor', () => {
    run(new Effects3d(map), 0, 4, [dragon(2, -1)]);
    const y = ys(2);
    expect(y.length).toBeGreaterThan(20);
    expect(Math.max(...y)).toBeLessThanOrEqual(3);
    expect(Math.min(...y)).toBeGreaterThan(0); expect(Math.min(...y)).toBeLessThan(1);
  });
  it('more smoke while the mouth glows; none new from a dragon held in ice; a card and a lying body bear none', () => {
    const fx = new Effects3d(map);
    run(fx, 0, 3, [dragon(3, 1), dragon(4, 1, { magic: { gem: 0, flare: 0, chest: 1, mouth: 1 } })]);
    expect(DRAGON_STORES.get(4)!.n).toBeGreaterThan(DRAGON_STORES.get(3)!.n * 1.3);
    run(fx, 3, 5, [dragon(3, 1, { effects: 1 << EFFECT.Frozen })]);
    expect(DRAGON_STORES.get(3)!.n).toBe(0);
    run(new Effects3d(map), 0, 1, [dragon(5, 1, { air: undefined }), dragon(6, -1, { air: undefined })]);
    expect(DRAGON_STORES.has(5) || DRAGON_STORES.has(6)).toBe(false);
  });
});
