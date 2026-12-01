import { describe, expect, it } from 'vitest';
import { pickZoom } from './quality';
import { BOSS_CUE, WheelZoom, labelZoom, wakeCue, wheelFactor, zoomLimits } from './zoom';

function settle(z: WheelZoom, w: number, h: number, frames = 600): number {
  let v = 0;
  for (let i = 0; i < frames; i++) v = z.frame(1 / 60, w, h);
  return v;
}

describe('zoomLimits', () => {
  it('spans the far and near views', () => {
    const l = zoomLimits(1280, 768, 5);
    expect(l.min).toBeCloseTo(1280 / 448, 3);
    expect(l.max).toBeCloseTo(768 / 60.8, 3);
  });
  it('widens to contain the start zoom', () => {
    const a = zoomLimits(300, 200, 2);
    expect(a.min).toBeLessThanOrEqual(2);
    expect(a.max).toBeGreaterThanOrEqual(2);
    const b = zoomLimits(8000, 8000, 8);
    expect(b.min).toBeLessThanOrEqual(8);
    expect(b.max).toBeGreaterThanOrEqual(8);
  });
});

describe('wheelFactor', () => {
  it('is one notch per 100 px, 3 lines or 1 page', () => {
    expect(wheelFactor(-100, 0)).toBeCloseTo(1.12, 6);
    expect(wheelFactor(100, 0)).toBeCloseTo(1 / 1.12, 6);
    expect(wheelFactor(-3, 1)).toBeCloseTo(1.12, 6);
    expect(wheelFactor(-1, 2)).toBeCloseTo(1.12, 6);
    expect(wheelFactor(-10, 0)).toBeCloseTo(1.12 ** 0.1, 6);
    expect(wheelFactor(0, 0)).toBe(1);
  });
});

describe('labelZoom', () => {
  it('follows the square root of the zoom ratio, capped', () => {
    expect(labelZoom(5, 5)).toBe(5);
    expect(labelZoom(20, 5)).toBeCloseTo(6.5, 6);
    expect(labelZoom(3, 5)).toBeCloseTo(5 * Math.sqrt(0.6), 6);
    expect(labelZoom(2.5, 5)).toBeCloseTo(3.75, 6);
    expect(labelZoom(1, 5)).toBeCloseTo(3.75, 6);
  });
});

describe('WheelZoom', () => {
  it('stays at the start zoom without wheel input', () => {
    const z = new WheelZoom();
    for (let i = 0; i < 10; i++) expect(z.frame(1 / 60, 1280, 768)).toBeCloseTo(5, 6);
  });
  it('glides to one notch', () => {
    const z = new WheelZoom();
    z.wheel(-100, 0);
    const first = z.frame(1 / 60, 1280, 768);
    expect(first).toBeGreaterThan(5);
    expect(first).toBeLessThan(5.6);
    let v = first;
    for (let i = 0; i < 30; i++) v = z.frame(1 / 60, 1280, 768);
    expect(v).toBeCloseTo(5 * 1.12, 3);
  });
  it('stops at the limits', () => {
    const l = zoomLimits(1280, 768, 5);
    const a = new WheelZoom();
    for (let i = 0; i < 40; i++) a.wheel(-100, 0);
    expect(settle(a, 1280, 768)).toBeCloseTo(l.max, 3);
    const b = new WheelZoom();
    for (let i = 0; i < 40; i++) b.wheel(100, 0);
    expect(settle(b, 1280, 768)).toBeCloseTo(l.min, 3);
  });
  it('adds small deltas up', () => {
    const a = new WheelZoom();
    for (let i = 0; i < 10; i++) a.wheel(-10, 0);
    const b = new WheelZoom();
    b.wheel(-100, 0);
    expect(settle(a, 1280, 768)).toBeCloseTo(settle(b, 1280, 768), 4);
  });
  it('n notches in and n out return exactly to the start zoom', () => {
    const z = new WheelZoom();
    for (let i = 0; i < 7; i++) z.wheel(-100, 0);
    for (let i = 0; i < 7; i++) z.wheel(100, 0);
    expect(settle(z, 1280, 768)).toBe(pickZoom(1280, 768));
  });
  it('keeps the ratio on resize', () => {
    const z = new WheelZoom();
    z.wheel(-100, 0);
    z.wheel(-100, 0);
    settle(z, 1280, 768);
    expect(settle(z, 1920, 1080)).toBeCloseTo(7 * 1.12 ** 2, 3);
  });
  it('re-clamps the ratio on resize', () => {
    const z = new WheelZoom();
    for (let i = 0; i < 40; i++) z.wheel(100, 0);
    settle(z, 1280, 768);
    expect(settle(z, 1920, 1080)).toBeCloseTo(zoomLimits(1920, 1080, 7).min, 3);
  });
});

describe('WheelZoom.cue (#377)', () => {
  const CUE = { tiles: 24, secs: 1.5 };
  const END = 1280 / (16 * 24);
  const run = (z: WheelZoom, n: number, w = 1280, h = 768): number[] => Array.from({ length: n }, () => z.frame(1 / 60, w, h));
  it('eases out to the cue: after secs the view is 24 tiles across, and it is monotonic on the way', () => {
    const z = new WheelZoom();
    z.cue(CUE);
    const v = run(z, 91);
    expect(v[0]).toBeLessThanOrEqual(5);
    for (let i = 1; i < v.length; i++) expect(v[i]).toBeLessThanOrEqual(v[i - 1] + 1e-12);
    expect(v[45]).toBeGreaterThan(END + 0.05);
    expect(v[90]).toBeCloseTo(END, 6);
  });
  it('never zooms in: a player already showing 26 tiles is left alone', () => {
    const z = new WheelZoom();
    const far = 1280 / (16 * 26);
    for (let i = 0; i < 40; i++) z.wheel(100, 0);
    const before = settle(z, 1280, 768);
    expect(before).toBeLessThan(far + 0.2);
    for (let i = 0; i < 40; i++) z.wheel(100, 0);
    settle(z, 1280, 768);
    z.cue(CUE);
    const l = zoomLimits(1280, 768, 5);
    for (const x of run(z, 120)) expect(x).toBeLessThanOrEqual(l.min + 1e-9);
  });
  it('a wheel turn during the ease ends the cue; the zoom goes on from where it is, by that notch', () => {
    const z = new WheelZoom();
    z.cue(CUE);
    const mid = run(z, 30).at(-1)!;
    z.wheel(-100, 0);
    const after = run(z, 300).at(-1)!;
    expect(after).toBeCloseTo(mid * 1.12, 2);
  });
  it('stays there afterwards: 10 s of frames later the zoom is the cue\'s end', () => {
    const z = new WheelZoom();
    z.cue(CUE);
    expect(run(z, 600).at(-1)).toBeCloseTo(END, 6);
  });
  it('is clamped to the window\'s far limit: in a 900 px wide window the end is the limit, not beyond', () => {
    const z = new WheelZoom();
    z.cue(CUE);
    const l = zoomLimits(900, 768, pickZoom(900, 768));
    expect(900 / (16 * 24)).toBeLessThan(l.min);
    expect(run(z, 200, 900, 768).at(-1)).toBeCloseTo(l.min, 6);
  });
  it('a cue of 0 s is at its end on the next frame, even with dt 0, and finite', () => {
    const z = new WheelZoom();
    z.cue({ tiles: 24, secs: 0 });
    const v = z.frame(0, 1280, 768);
    expect(Number.isFinite(v)).toBe(true);
    expect(v).toBeCloseTo(END, 6);
  });
  it('a second cue while one runs replaces it, and still never zooms in', () => {
    const z = new WheelZoom();
    z.cue(CUE);
    const mid = run(z, 30).at(-1)!;
    z.cue({ tiles: 20, secs: 1 });
    const v = run(z, 200);
    expect(v[0]).toBeLessThanOrEqual(mid);
    expect(v.at(-1)).toBeCloseTo(END, 6);
  });
});

describe('wakeCue (#377)', () => {
  it('fires on the bar appearing after a snapshot without one, if the boss has a cue', () => {
    expect(wakeCue(false, 'RedDragon')).toBe(BOSS_CUE.RedDragon);
    expect(wakeCue(false, 'Lich')).toBeUndefined();
  });
  it('does not fire on the first snapshot of a run, nor while the bar stays', () => {
    expect(wakeCue(null, 'RedDragon')).toBeUndefined();
    expect(wakeCue(true, 'RedDragon')).toBeUndefined();
    expect(wakeCue(false, undefined)).toBeUndefined();
  });
});
