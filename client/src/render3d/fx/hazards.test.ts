import { newSmokeBuf } from './smoke';
import { beforeEach, describe, expect, it } from 'vitest';
import { ANIM, KIND, MOVE_MODE } from '../../generated/defs';
import { isHazardKind } from '../../game/anim/defs';
import { HAZARD_LOOKS } from '../../game/fxLooks';
import type { EntState } from '../../game/world';
import { TileMap } from '../../sim/map';
import { TILE } from '../../sim/map';
import { newGlowBuf } from '../cards';
import { Effects3d, clearFxRegistry, type FxFrame } from './effects3d';
import { hazardRadii, hazardStrength, registerHazards } from './hazards';
import { FxTris } from './tris';
import type { FxOut } from './types';

const map = new TileMap(4, 4, new Uint8Array(16));
const newOut = (): FxOut => ({ tris: new FxTris(20000), lit: new FxTris(5000), glows: newGlowBuf(), lights: [], smoke: newSmokeBuf() });
const cam = { x: 0, z: 0, pitch: 0.9, yaw: 0.3 };
const ent = (id: number, kind: number, o: Partial<EntState> = {}): EntState => ({ id, kind, x: 5 * TILE, y: 5 * TILE, hp: 1, anim: ANIM.Idle, aim: 0, animMs: 0, flags: 0, extra: 500, effects: 0, side: 1, entangled: 0, mode: MOVE_MODE.Ground, ...o });
const frameOf = (now: number, ents: EntState[], o: { hidden?: number[]; fp?: FxFrame['fp'] } = {}): FxFrame => ({
  ctx: { cam, ax: { right: [Math.cos(cam.yaw), 0, Math.sin(cam.yaw)], up: [0, 1, 0] }, now, detail: 1, ballDetail: 2, smokeTone: null },
  figs: [], ents: new Map(ents.map((e) => [e.id, e])), shots: [], hiddenShots: new Set(), snap: undefined, hidden: new Set(o.hidden ?? []), you: 0, ownCast: null, fp: o.fp,
});

beforeEach(() => { clearFxRegistry(); registerHazards(); });

describe('hazards', () => {
  it('hazard fades with its life', () => {
    const l = HAZARD_LOOKS[KIND.FirePatch];
    expect(hazardStrength(250, 1, 3, l.alpha)).toBeCloseTo(hazardStrength(500, 1, 3, l.alpha) / 2, 9);
    expect(hazardStrength(900, 1, 3, l.alpha)).toBe(hazardStrength(500, 1, 3, l.alpha));
  });

  it('fire patch is squashed', () => {
    const r = hazardRadii(KIND.FirePatch, 20);
    expect(r.rx / r.rz).toBeCloseTo(1.75 / 0.98, 6);
    expect(r.rx).toBeCloseTo((20 * 1.75) / TILE, 6);
  });

  it('draws each kind, and nothing outside the footprint or for a hidden one', () => {
    for (const k of [KIND.FirePatch, KIND.FrostPatch, KIND.HolyGround, KIND.Roots]) {
      const fx = new Effects3d(map), out = newOut();
      fx.frame(frameOf(1, [ent(1, k)]), out);
      expect(out.tris.n + out.lit.n).toBeGreaterThan(0);
      const far = newOut();
      fx.frame(frameOf(1, [ent(1, k)], { fp: { x0: 20, x1: 30, z0: 20, z1: 30 } }), far);
      expect(far.tris.n + far.lit.n).toBe(0);
      const hid = newOut();
      fx.frame(frameOf(1, [ent(1, k)], { hidden: [1] }), hid);
      expect(hid.tris.n + hid.lit.n).toBe(0);
    }
  });

  it('every hazard kind has a look', () => {
    const kinds = Object.values(KIND).filter(isHazardKind);
    expect(kinds.length).toBeGreaterThan(0);
    for (const k of kinds) expect(HAZARD_LOOKS[k], `kind ${k}`).toBeTruthy();
  });

  it('a frost patch draws rime on the lit floor and crystals above it, at the fire patch\'s size, and nothing after its life', () => {
    expect(hazardRadii(KIND.FrostPatch, 20)).toEqual(hazardRadii(KIND.FirePatch, 20));
    const fx = new Effects3d(map);
    for (const now of [0.3, 1, 7.7]) {
      const out = newOut();
      fx.frame(frameOf(now, [ent(1, KIND.FrostPatch, { aim: 20 })]), out);
      expect(out.lit.n).toBeGreaterThan(0);
      expect(out.tris.n).toBeGreaterThan(0);
      for (const T of [out.lit, out.tris]) {
        const buf = { position: [] as number[], rgba: [] as number[], n: 0 };
        T.flush(buf, cam, false);
        for (const v of buf.position) expect(Number.isFinite(v)).toBe(true);
        for (const v of buf.rgba) expect(Number.isFinite(v)).toBe(true);
        // cold: no vertex is redder than it is blue
        for (let i = 0; i < buf.rgba.length; i += 4) expect(buf.rgba[i]).toBeLessThanOrEqual(buf.rgba[i + 2]);
      }
    }
    // it holds still: with the fire's flicker at its low (clock 0.3) and near its high (clock 1) the rime is the same
    const rimeAt = (now: number): number[] => {
      const out = newOut(), buf = { position: [] as number[], rgba: [] as number[], n: 0 };
      fx.frame(frameOf(now, [ent(1, KIND.FrostPatch, { aim: 20 })]), out);
      out.lit.flush(buf, cam, false);
      return buf.rgba;
    };
    expect(hazardStrength(500, 0.3, 1, 1)).not.toBeCloseTo(hazardStrength(500, 1, 1, 1), 1);
    expect(rimeAt(0.3)).toEqual(rimeAt(1));
    const spent = newOut();
    fx.frame(frameOf(1, [ent(1, KIND.FrostPatch, { aim: 20, extra: 0 })]), spent);
    expect(spent.tris.n + spent.lit.n).toBe(0);
  });

  it('a spent patch draws nothing', () => {
    const out = newOut();
    new Effects3d(map).frame(frameOf(1, [ent(1, KIND.Roots, { extra: 0 })]), out);
    expect(out.tris.n + out.lit.n).toBe(0);
  });
});
