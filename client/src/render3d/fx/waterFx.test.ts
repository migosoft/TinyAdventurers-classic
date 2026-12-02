import { newSmokeBuf } from './smoke';
import { beforeEach, describe, expect, it } from 'vitest';
import { TileMap } from '../../sim/map';
import { newGlowBuf } from '../cards';
import type { WaterCues } from '../water/water';
import { Effects3d, FX_KIND, FX_LIFE, clearFxRegistry, type FxFrame } from './effects3d';
import { FxTris } from './tris';
import type { FxOut } from './types';
import { BUBBLES, bubbleAt, bubbleLife, registerWaterFx } from './waterFx';
import { newFxBuf } from '../models/fx';
import { WATER_Y } from '../air/drips';
import { PX, screenAxes } from './shapes';

const map = new TileMap(4, 4, new Uint8Array(16));
const newOut = (): FxOut => ({ tris: new FxTris(20000), lit: new FxTris(5000), glows: newGlowBuf(), lights: [], smoke: newSmokeBuf() });
const cam = { x: 0, z: 0, pitch: 0.9, yaw: 0.3 };
const cues = (o: Partial<WaterCues> = {}): WaterCues => ({ enters: [], plunges: [], spray: [], bubbles: [], ...o });
const frameOf = (now: number, water?: WaterCues, hidden: number[] = []): FxFrame => ({
  ctx: { cam, ax: screenAxes(cam, { right: [0, 0, 0], up: [0, 0, 0] }), now, detail: 1, ballDetail: 2, smokeTone: null },
  figs: [], ents: new Map(), shots: [], hiddenShots: new Set(), snap: undefined, hidden: new Set(hidden), you: 0, ownCast: null, water,
});

beforeEach(() => { clearFxRegistry(); registerWaterFx(); });

describe('water effects', () => {
  it('lives', () => {
    expect(FX_KIND.WaterSplash).toBe(24);
    expect(FX_KIND.WaterDrop).toBe(25);
    expect(FX_LIFE[FX_KIND.WaterSplash]).toBe(0.45);
    expect(FX_LIFE[FX_KIND.WaterDrop]).toBe(0.3);
    expect(FX_KIND.Bubble).toBe(28);
    // a bubble's record outlives its longest picture, by little
    expect(FX_LIFE[FX_KIND.Bubble]).toBeGreaterThanOrEqual(bubbleLife());
    expect(FX_LIFE[FX_KIND.Bubble] - bubbleLife()).toBeLessThan(0.2);
  });

  it('one enters cue makes one splash, lit, gone after its life', () => {
    const fx = new Effects3d(map);
    fx.frame(frameOf(1, cues({ enters: [{ id: 3, x: 2, z: 2 }] })), newOut());
    expect(fx.records).toBe(1);
    const young = newOut();
    fx.frame(frameOf(1.1), young);
    expect(young.lit.n).toBeGreaterThan(0);
    expect(young.tris.n).toBe(0);
    const old = newOut();
    fx.frame(frameOf(1 + FX_LIFE[FX_KIND.WaterSplash] + 0.01), old);
    expect(old.lit.n + old.tris.n).toBe(0);
    expect(fx.records).toBe(0);
  });

  it('a plunge makes a bigger splash than an entering', () => {
    const a = new Effects3d(map), b = new Effects3d(map);
    a.frame(frameOf(1, cues({ enters: [{ id: 3, x: 2, z: 2 }] })), newOut());
    b.frame(frameOf(1, cues({ plunges: [{ id: 3, x: 2, z: 2 }] })), newOut());
    const oa = newOut(), ob = newOut();
    a.frame(frameOf(1.02), oa);
    b.frame(frameOf(1.02), ob);
    expect(ob.lit.n).toBeGreaterThan(oa.lit.n);
  });

  it('a hidden id makes none', () => {
    const fx = new Effects3d(map);
    fx.frame(frameOf(1, cues({ enters: [{ id: 3, x: 2, z: 2 }], plunges: [{ id: 3, x: 2, z: 2 }], spray: [{ id: 3, x: 2, z: 2 }], bubbles: [{ id: 3, x: 2, z: 2, y: -0.5 }] }), [3]), newOut());
    expect(fx.records).toBe(0);
  });

  it('every droplet is finite, born on the water and never below it', () => {
    const spot = { id: 3, x: 2, z: 2 };
    const shapes: Array<[string, Partial<WaterCues>, number]> = [
      ['enter', { enters: [spot] }, FX_LIFE[FX_KIND.WaterSplash]], ['plunge', { plunges: [spot] }, FX_LIFE[FX_KIND.WaterSplash]],
      ['spray', { spray: [spot] }, FX_LIFE[FX_KIND.WaterDrop]],
    ];
    const SIZE = PX * 2 * 1.5;   // a generous bound on a mote's quad corners around its centre
    for (const [name, cu, life] of shapes) {
      for (let seed = 0; seed < 6; seed++) {
        const fx = new Effects3d(map);
        for (let k = 0; k < seed; k++) fx.frame(frameOf(0.5 + k * 0.01), newOut());
        const t0 = 1 + seed;
        fx.frame(frameOf(t0, cues(cu)), newOut());
        for (const age of [0, 0.1, life - 0.02]) {
          const out = newOut();
          fx.frame(frameOf(t0 + age), out);
          const o = newFxBuf();
          out.lit.flush(o, cam, false);
          const p = o.position;
          if (age < life - 0.1) expect(p.length, name).toBeGreaterThan(0);
          for (let i = 0; i < p.length; i++) expect(Number.isFinite(p[i]), `${name} ${seed} ${age}`).toBe(true);
          for (let i = 1; i < p.length; i += 3) expect(p[i], name).toBeGreaterThanOrEqual(WATER_Y - SIZE);
          if (age === 0) {
            // a mote's quad is symmetric about its centre: the mean height of all corners is the motes' mean height
            let sum = 0, n = 0;
            for (let i = 1; i < p.length; i += 3) { sum += p[i]; n++; }
            expect(Math.abs(sum / n - WATER_Y), name).toBeLessThan(0.02);
          }
        }
      }
    }
  });

  it('a spray and a bubble make one record each, lit; the bubble outlives the spray', () => {
    const fx = new Effects3d(map);
    fx.frame(frameOf(1, cues({ spray: [{ id: 3, x: 2, z: 2 }], bubbles: [{ id: 3, x: 1, z: 1, y: -0.5 }] })), newOut());
    expect(fx.records).toBe(2);
    const out = newOut();
    fx.frame(frameOf(1.1), out);
    expect(out.lit.n).toBeGreaterThan(0);
    expect(out.tris.n).toBe(0);
    fx.frame(frameOf(1 + FX_LIFE[FX_KIND.WaterDrop] + 0.01), newOut());
    expect(fx.records).toBe(1);
    const old = newOut();
    fx.frame(frameOf(1 + FX_LIFE[FX_KIND.Bubble] + 0.01), old);
    expect(old.lit.n).toBe(0);
    expect(fx.records).toBe(0);
  });

  it('a bubble rises from its depth, stops at the surface, floats away from its spot and pops (#452)', () => {
    const ax = { right: [1, 0, 0], up: [0, 0.7, -0.7] } as const;
    const at = (seed: number, age: number) => bubbleAt({ x: 2, z: 2, a: 0.6, seed }, age, ax, { x: 0, y: 0, z: 0, r: 0, stage: 0, k: 0 });
    for (let seed = 1; seed < 40; seed++) {
      const start = at(seed, 0);
      expect(start.stage).toBe(0);
      expect(start.y).toBeCloseTo(WATER_Y - 0.6);
      expect(Math.hypot(start.x - 2, start.z - 2)).toBeLessThanOrEqual(BUBBLES.scatter * PX + 1e-9);
      expect(start.r).toBeGreaterThanOrEqual(BUBBLES.r[0] * PX);
      expect(start.r).toBeLessThanOrEqual(BUBBLES.r[1] * PX);
      let last = start.y, stage = 0, floated: { x: number; z: number } | null = null, far = 0;
      for (let age = 0.02; age < FX_LIFE[FX_KIND.Bubble] + 0.1; age += 0.02) {
        const b = at(seed, age);
        expect(b.stage).toBeGreaterThanOrEqual(stage);   // rise, float, pop, gone: never back
        stage = b.stage;
        expect(b.y).toBeLessThanOrEqual(WATER_Y + 1e-9);   // never above the surface
        expect(b.y).toBeGreaterThanOrEqual(last - 1e-9);   // never down again
        last = b.y;
        if (b.stage >= 1) {
          expect(b.y).toBe(WATER_Y);
          const d = Math.hypot(b.x - 2, b.z - 2);
          floated ??= { x: b.x, z: b.z };
          expect(d).toBeGreaterThanOrEqual(far - 1e-9);   // away from the creature's spot, never back
          far = d;
        }
      }
      expect(stage).toBe(3);
      expect(floated).not.toBeNull();
      expect(far).toBeGreaterThan(Math.hypot(floated!.x - 2, floated!.z - 2));   // it moved along the surface
    }
  });

  it('a bubble is drawn above the water line in every stage (the surface hides what is under it), a dome only while it floats', () => {
    const fx = new Effects3d(map);
    fx.frame(frameOf(1, cues({ bubbles: [{ id: 3, x: 2, z: 2, y: -0.6 }] })), newOut());
    const tris: number[] = [];
    for (let age = 0.05; age < FX_LIFE[FX_KIND.Bubble]; age += 0.05) {
      const out = newOut();
      fx.frame(frameOf(1 + age), out);
      const o = newFxBuf();
      out.lit.flush(o, cam, false);
      for (let i = 0; i < o.position.length; i++) expect(Number.isFinite(o.position[i])).toBe(true);
      for (let i = 1; i < o.position.length; i += 3) expect(o.position[i]).toBeGreaterThanOrEqual(WATER_Y - PX / 2);   // but for half a pop droplet
      tris.push(out.lit.n);
    }
    expect(tris[0]).toBeGreaterThan(0);                       // rising: seen at once
    expect(Math.max(...tris)).toBeGreaterThan(tris[0]);       // the dome has more triangles than the rising round
    expect(tris[tris.length - 1]).toBe(0);                    // popped and gone
  });

  it('bubbles have their own cap: more than a kind\'s 12 live at once', () => {
    const fx = new Effects3d(map);
    for (let i = 0; i < 30; i++) fx.frame(frameOf(1 + i * 0.01, cues({ bubbles: [{ id: 3, x: 2, z: 2, y: -0.6 }] })), newOut());
    expect(fx.records).toBe(30);
  });
});
