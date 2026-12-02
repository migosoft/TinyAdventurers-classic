import { beforeEach, describe, expect, it } from 'vitest';
import { LIGHT_KIND } from '../../generated/defs';
import { newGlowBuf } from '../cards';
import { beamPoint, beamRadius, BREATHS, breathCount, breathHeat, breathLanding, breathLight, clearBreaths, drawBreaths, feedBreath, type BreathSource } from './breath';
import type { FigureHeat } from './demonFx';
import type { FxFrame } from './effects3d';
import { newSmokeBuf } from './smoke';
import { FxTris } from './tris';
import { FX_LIT_CAP, FX_TRI_CAP, type FxOut } from './types';

const newOut = (): FxOut => ({ tris: new FxTris(FX_TRI_CAP), lit: new FxTris(FX_LIT_CAP), glows: newGlowBuf(), lights: [], smoke: newSmokeBuf() });
const cam = { x: 0, z: 0, pitch: 0.9, yaw: 0.3 };
const src = (o: Partial<BreathSource> = {}): BreathSource => ({ id: 1, cold: false, mouth: [0, 2, 0], x: 0, z: 0, aim: 0, reach: 7, half: 0.38, radius: 0.1, ...o });
const frame = (now: number, detail = 1, hidden: number[] = []): FxFrame => ({
  ctx: { cam, ax: { right: [Math.cos(cam.yaw), 0, Math.sin(cam.yaw)], up: [0, 1, 0] }, now, detail, ballDetail: 2, smokeTone: null },
  figs: [], ents: new Map(), shots: [], hiddenShots: new Set(), snap: undefined, hidden: new Set(hidden), you: 0, ownCast: null,
});

const STEP = 1 / 30;
/** Feeds and draws every 1/30 s from `from` to `to`; the breath began at `began`. Returns the last frame's output. */
function run(srcs: BreathSource[], from: number, to: number, began = from, detail = 1): FxOut {
  let out = newOut();
  for (let k = 0; from + k * STEP <= to + 1e-9; k++) {
    const now = from + k * STEP;
    for (const s of srcs) feedBreath(s, now, now - began);
    out = newOut();
    drawBreaths(out, frame(now, detail));
  }
  return out;
}
const draw = (now: number, detail = 1, hidden: number[] = []): FxOut => { const out = newOut(); drawBreaths(out, frame(now, detail, hidden)); return out; };
const positions = (out: FxOut): number[] => { const buf = { position: [] as number[], rgba: [] as number[], n: 0 }; out.tris.flush(buf, cam, false); return buf.position; };

beforeEach(clearBreaths);

describe('breath', () => {
  it('a puff keeps its place after a turn', () => {
    run([src()], 0, 1);
    const land = { x: 0, z: 0 };
    expect(breathLanding(1, land)).toBe(true);
    expect(land.x).toBeCloseTo(2.8, 5);
    expect(land.z).toBeCloseTo(0, 5);
    const out = run([src({ aim: 1.5 })], 1 + STEP, 1.2, 0);
    const p = positions(out);
    let cx = 0;
    for (let i = 0; i < p.length; i += 3) cx += p[i];
    // the new aim points along z (x 0.2 at the landing): only what landed before the turn can hold the middle this far out in x
    expect(cx / (p.length / 3)).toBeGreaterThan(1);
    expect(breathLanding(1, land)).toBe(true);
    expect(land.x).toBeCloseTo(Math.cos(1.5) * 2.8, 5);
    expect(land.z).toBeCloseTo(Math.sin(1.5) * 2.8, 5);
    expect(breathLanding(9, land)).toBe(false);
  });

  it('the history stays bounded', () => {
    for (let k = 0; k <= 20 * 60; k++) feedBreath(src(), k / 60, k / 60);
    expect(BREATHS.get(1)!.hist.length).toBeLessThanOrEqual((1.4 + 1.5 + 0.1) * 60 * 5);
    expect(BREATHS.get(1)!.hist.length).toBeGreaterThan(1.5 * 60 * 5);
  });

  it('a record is dropped after its linger and when the clock goes back', () => {
    run([src()], 0, 1);
    draw(2.5);
    expect(breathCount()).toBe(1);
    draw(3);
    expect(breathCount()).toBe(0);
    run([src()], 5, 5.5);
    expect(breathCount()).toBe(1);
    draw(4.9);
    expect(breathCount()).toBe(0);
  });

  it('a second breath has a start of its own', () => {
    const before = run([src()], 0, 1).tris.n;
    feedBreath(src(), 2, 0);
    expect(BREATHS.get(1)!.start).toBe(2);
    const again = draw(2).tris.n;
    // the new beam has not left the mouth yet
    expect(again).toBeLessThan(before);
    expect(run([src()], 2 + STEP, 2.5, 2).tris.n).toBeGreaterThan(again);
  });

  it('a pinned clock gives the same triangles twice', () => {
    const a = run([src()], 0, 1.2), pa = positions(a);
    clearBreaths();
    const b = run([src()], 0, 1.2), pb = positions(b);
    expect(a.tris.n).toBeGreaterThan(0);
    expect(b.tris.n).toBe(a.tris.n);
    expect(pb.slice(0, 300)).toEqual(pa.slice(0, 300));
  });

  /** The most triangles of any fed frame from 0 to 3 s (`all`), and of those from 1.5 s on (`steady`: the first burst is gone). */
  const peak = (srcs: BreathSource[], detail: number, ballDetail: 1 | 2): { all: number; steady: number } => {
    clearBreaths();
    const most = { all: 0, steady: 0 };
    for (let k = 0; k <= 90; k++) {
      const now = k * STEP, f = frame(now, detail), out = newOut();
      for (const s of srcs) feedBreath(s, now, now);
      drawBreaths(out, { ...f, ctx: { ...f.ctx, ballDetail } });
      if (out.tris.dropped) throw new Error('triangles dropped');
      most.all = Math.max(most.all, out.tris.n);
      if (now >= 1.5) most.steady = Math.max(most.steady, out.tris.n);
    }
    return most;
  };
  const QUALITIES = [[0.7, 2], [0.5, 1]] as const;
  const pair = (): BreathSource[] => [src(), src({ id: 2, cold: true, x: 3, mouth: [3, 2, 0] })];

  // The budget of 13,000 is the steady breath's. While the first burst lives (the first 1.3 s) a breath at detail 1 is over it
  // (measured: fire 13,840, frost 16,061): the burst's balls are the approved look, and drawn coarser they looked like boulders.
  it('the steady breath stays in the budget at every quality; the first burst may take 16,500 at detail 1', { timeout: 30000 }, () => {
    for (const cold of [false, true]) {
      const high = peak([src({ cold })], 1, 2);
      expect(high.steady).toBeGreaterThan(1000);
      expect(high.steady).toBeLessThan(13000);
      expect(high.all).toBeLessThan(16500);
      for (const [detail, ball] of QUALITIES) expect(peak([src({ cold })], detail, ball).all).toBeLessThan(13000);
    }
  });

  // Two breaths share one breath's detail, but each draws its tubes, glow rounds and white ball in full (about 1,540 triangles),
  // and every further breath adds about as much (three: about 14,900 steady).
  it('two breaths together stay near one breath\'s budget at every frame', { timeout: 30000 }, () => {
    const high = peak(pair(), 1, 2);
    expect(high.steady).toBeLessThan(13000);
    expect(high.all).toBeLessThan(16500);
    for (const [detail, ball] of QUALITIES) expect(peak(pair(), detail, ball).all).toBeLessThan(13000);
    expect(BREATHS.get(1)!.share).toBe(0.5);
    expect(BREATHS.get(2)!.share).toBe(0.5);
  });

  it('a second breath that starts later leaves the first as it is', () => {
    const alone = positions(run([src()], 0, 1));
    clearBreaths();
    const far = src({ id: 2, cold: true, x: 30, mouth: [30, 2, 0] });
    run([src()], 0, 0.5 - STEP);
    for (let k = 15; k <= 30; k++) {
      feedBreath(src(), k * STEP, k * STEP);
      feedBreath(far, k * STEP, (k - 15) * STEP);
      draw(k * STEP);
    }
    expect(BREATHS.get(1)!.share).toBe(1);
    expect(BREATHS.get(2)!.share).toBe(0.5);
    // the second one hidden, the frame holds the first alone: the same triangles as without a second breath
    expect(positions(draw(30 * STEP, 1, [2]))).toEqual(alone);
  });

  it('a long neck: the beam still lands ahead of the mouth, within the reach', () => {
    const out = run([src({ mouth: [6.3, 2, 0] })], 0, 1), land = { x: 0, z: 0 };
    expect(breathLanding(1, land)).toBe(true);
    expect(land.x).toBeGreaterThan(6.3);
    expect(land.x).toBeLessThanOrEqual(7);
    expect(out.tris.n).toBeGreaterThan(0);
    // a mouth halfway out: the beam lands 0.3 of the rest of the way on, and the cloud does not roll back to the body
    // (its balls' middles start 1.4 tiles before the landing; a ball is up to a tile wide)
    clearBreaths();
    const half = run([src({ mouth: [3.5, 2, 0] })], 0, 2), p = positions(half);
    breathLanding(1, land);
    expect(land.x).toBeCloseTo(3.5 + 0.3 * 3.5, 9);
    let back = 0;
    for (let i = 0; i < p.length; i += 3) if (p[i] < land.x - 2.5) back++;
    expect(back / (p.length / 3)).toBeLessThan(0.02);
    // a mouth near the body (the demons): the landing stays at 0.4 of the reach
    clearBreaths();
    run([src({ mouth: [0.5, 2, 0] })], 0, 1);
    breathLanding(1, land);
    expect(land.x).toBeCloseTo(2.8, 9);
  });

  it('nothing is drawn far past the reach, and a cold breath is not redder than it is blue', () => {
    for (const cold of [false, true]) {
      clearBreaths();
      const buf = { position: [] as number[], rgba: [] as number[], n: 0 };
      run([src({ cold })], 0, 2).tris.flush(buf, cam, false);
      let far = 0, red = 0, blue = 0;
      for (let i = 0; i < buf.position.length; i += 3) far = Math.max(far, Math.hypot(buf.position[i], buf.position[i + 2]));
      for (let i = 0; i < buf.rgba.length; i += 4) { red += buf.rgba[i]; blue += buf.rgba[i + 2]; }
      // (a ball at the rim is up to a tile and a half wide, and the smoke drifts off it)
      expect(far).toBeGreaterThan(5); expect(far).toBeLessThan(7 * 1.5);
      if (cold) expect(blue).toBeGreaterThanOrEqual(red); else expect(red).toBeGreaterThan(blue);
    }
  });

  it('a high mouth lands within the reach', () => {
    run([src({ mouth: [0, 6, 0] })], 0, 0.5);
    const land = { x: 0, z: 0 };
    expect(breathLanding(1, land)).toBe(true);
    expect(Math.hypot(land.x, land.z)).toBeLessThanOrEqual(7);
    expect(land.x).toBeCloseTo(2.8, 5);
  });

  it('the beam is straight', () => {
    run([src({ aim: 0.7, mouth: [0.4, 2, 0.3] })], 0, 0.5);
    const b = BREATHS.get(1)!, land = { x: 0, z: 0 }, p: [number, number, number] = [0, 0, 0];
    breathLanding(1, land);
    beamPoint(b, 0, p);
    expect(p).toEqual([0.4, 2, 0.3]);
    beamPoint(b, 1, p);
    expect(p[0]).toBeCloseTo(land.x, 6);
    expect(p[2]).toBeCloseTo(land.z, 6);
    const dx = p[0] - 0.4, dy = p[1] - 2, dz = p[2] - 0.3;
    for (const s of [0, 0.25, 0.5, 0.75, 1]) {
      beamPoint(b, s, p);
      const ex = p[0] - 0.4, ey = p[1] - 2, ez = p[2] - 0.3;
      expect(Math.hypot(dy * ez - dz * ey, dz * ex - dx * ez, dx * ey - dy * ex)).toBeLessThan(1e-6);
      expect(Math.hypot(ex, ey, ez)).toBeCloseTo(s * Math.hypot(dx, dy, dz), 6);
    }
  });

  it('the radius has a floor', () => {
    expect(beamRadius(0.5, 1, false)).toBeCloseTo(0.03, 9);
    expect(beamRadius(4, 1, false)).toBeCloseTo(0.1, 9);
    expect(beamRadius(4, 1, true)).toBeCloseTo(0.085, 9);
    expect(beamRadius(4, 2, false)).toBeCloseTo(0.05, 9);
    expect(beamRadius(4, 1, false, 0.2)).toBeCloseTo(0.2, 9);
  });

  it('hot air: two columns for fire, none for frost or a hidden breather', () => {
    const heat: FigureHeat[] = [], none = new Set<number>();
    run([src()], 0, 0.5);
    expect(breathHeat(0.5, none, heat, 0)).toBe(2);
    expect(heat[0].r).toBeGreaterThan(0);
    expect(heat[1].h).toBeGreaterThan(0);
    expect(breathHeat(0.5, none, heat, 3)).toBe(5);
    expect(breathHeat(0.5, new Set([1]), heat, 0)).toBe(0);
    // the air cools once the breath has stopped
    expect(breathHeat(1.2, none, heat, 0)).toBe(0);
    clearBreaths();
    run([src({ cold: true })], 0, 0.5);
    expect(breathHeat(0.5, none, heat, 0)).toBe(0);
  });

  it('a hidden breather draws nothing and keeps its record', () => {
    run([src()], 0, 0.5);
    const out = draw(0.5, 1, [1]);
    expect(out.tris.n).toBe(0);
    expect(out.lit.n).toBe(0);
    expect(breathLight(out, frame(0.5, 1, [1]), 1)).toBe(0);
    expect(out.lights.length).toBe(0);
    expect(breathCount()).toBe(1);
    expect(draw(0.5).tris.n).toBeGreaterThan(0);
  });

  it('the light comes with the landing, in the temper\'s kind', () => {
    for (const cold of [false, true]) {
      clearBreaths();
      feedBreath(src({ cold }), 0, 0);
      const early = newOut();
      expect(breathLight(early, frame(0), 1)).toBe(0);
      expect(early.lights.length).toBe(0);
      run([src({ cold })], STEP, 0.5, 0);
      const out = newOut();
      expect(breathLight(out, frame(0.5), 1)).toBe(1);
      expect(out.lights.length).toBe(1);
      expect(out.lights[0].id).toBe('br1');
      expect(out.lights[0].kind).toBe(cold ? LIGHT_KIND.Magic : LIGHT_KIND.Fire);
      expect(out.lights[0].radius).toBeCloseTo(6.3, 6);
      expect(out.lights[0].x).toBeCloseTo(2.8, 6);
    }
    expect(breathLight(newOut(), frame(0.5), 9)).toBe(0);
  });

  it('everything on the ground sits on the floor it is given', () => {
    const flat = positions(run([src()], 0, 0.6));
    clearBreaths();
    let out = newOut();
    for (let k = 0; k * STEP <= 0.6 + 1e-9; k++) {
      feedBreath(src({ mouth: [0, 5, 0] }), k * STEP, k * STEP);
      out = newOut();
      drawBreaths(out, { ...frame(k * STEP), floor: () => 3 });
    }
    // the mouth is 3 higher too, so the whole picture is the flat one lifted by 3: the beam ends on the floor and every ground part stands on it
    const high = positions(out);
    expect(high.length).toBe(flat.length);
    let off = 0;
    for (let i = 1; i < high.length; i += 3) off = Math.max(off, Math.abs(high[i] - flat[i] - 3));
    expect(off).toBeLessThan(1e-4);
  });
});
