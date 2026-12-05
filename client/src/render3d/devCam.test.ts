import { describe, expect, it } from 'vitest';
import { DevCam, PITCH_MAX, PITCH_MIN, ZOOM_MAX, ZOOM_MIN, clampZoom, panBy } from './devCam';

const cam = { x: 10, z: 10, pitch: 1, yaw: 0 };

describe('panBy', () => {
  it('W goes north at yaw 0 and follows the yaw', () => {
    const n = panBy(0, ['KeyW'], 1, 10);
    expect(n.x).toBeCloseTo(0); expect(n.z).toBeLessThan(0);
    const t = panBy(Math.PI / 2, ['KeyW'], 1, 10);
    expect(Math.abs(t.x)).toBeCloseTo(Math.abs(n.z)); expect(t.z).toBeCloseTo(0);
  });
  it('a diagonal is no faster; no key, no move', () => {
    const d = panBy(0, ['KeyW', 'KeyD'], 1, 10);
    expect(Math.hypot(d.x, d.z)).toBeCloseTo(Math.abs(panBy(0, ['KeyW'], 1, 10).z));
    expect(panBy(0, ['ArrowUp'], 1, 10)).toEqual({ x: 0, z: 0 });
  });
});

describe('DevCam', () => {
  it('hands the page its own camera and zoom until touched', () => {
    const d = new DevCam();
    expect(d.apply(cam, [], 0.016, 20)).toEqual(cam);
    expect(d.zoomOf(4)).toBe(4);
  });
  it('clamps the zoom to the range of &zoom', () => {
    const d = new DevCam();
    d.wheel(40, -100000, 0); expect(d.zoom).toBe(ZOOM_MAX);
    d.wheel(40, 100000, 0); expect(d.zoom).toBe(ZOOM_MIN);
    expect(clampZoom(0)).toBe(ZOOM_MIN);
  });
  it('the first key stops the following; Home goes back', () => {
    const d = new DevCam();
    d.apply(cam, ['KeyD'], 0.5, 20);
    const moved = d.apply({ ...cam, x: 99, z: 99 }, [], 0.016, 20); // the figure ran off
    expect(moved.x).toBeGreaterThan(10); expect(moved.x).toBeLessThan(20);
    d.reset();
    expect(d.apply(cam, [], 0.016, 20)).toEqual(cam);
  });
  it('keeps the pitch within its limits', () => {
    const d = new DevCam();
    d.drag(0, -100000, 1); expect(1 + d.dpitch).toBeCloseTo((PITCH_MAX * Math.PI) / 180);
    d.drag(0, 100000, 1); expect(1 + d.dpitch).toBeCloseTo((PITCH_MIN * Math.PI) / 180);
  });
});
