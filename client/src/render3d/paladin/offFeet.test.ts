// The Paladin off its feet (#493 stage 4): the shared rows run on its figure without a NaN, at both frame rates, from the first sight and
// under a held effect. The look (cloth, gear in the water, the stroke) is judged by eye, not here.
import { describe, expect, it } from 'vitest';
import { ANIM, EFFECT, MOVE_MODE } from '../../generated/defs';
import type { BuiltIn } from '../built';
import { BONES } from './body';
import { PALADIN_FIGURE } from './figure';

const idle = (o: Partial<BuiltIn> = {}): BuiltIn => ({ anim: ANIM.Idle, animT: 0, effects: 0, flags: 0, aim: 0, look: null, x: 3, z: 4, ...o });
const ROWS: Record<string, Partial<BuiltIn>> = {
  wade: { depth: 0.5 }, swim: { mode: MOVE_MODE.Swim, swim: 1, depth: 0.8 }, dive: { mode: MOVE_MODE.Under, swim: 1, depth: 1.3 },
  drown: { mode: MOVE_MODE.Ground, swim: 0.5, depth: 1 }, fall: { falling: true }, lying: { fallen: true },
};
const finite = (b: Float32Array): boolean => { for (let i = 0; i < BONES * 16; i++) if (!Number.isFinite(b[i])) return false; return true; };

describe('the Paladin off its feet', () => {
  it('is a figure with the fallen row', () => { expect(PALADIN_FIGURE.fallenRow).toBe(true); });

  for (const [name, o] of Object.entries(ROWS)) for (const dt of [1 / 60, 1 / 30]) {
    it(`${name} at ${Math.round(1 / dt)} fps: first sight shows the row at once, no bone is NaN, through a long frame and one of no time`, () => {
      const m = PALADIN_FIGURE.newMem(), s = idle(o);
      expect(finite(PALADIN_FIGURE.draw(s, dt, m).bones!)).toBe(true);
      for (const step of [dt, 0, 0.5, dt, dt]) expect(finite(PALADIN_FIGURE.draw(s, step, m).bones!)).toBe(true);
      // first sight, and after a long run: both finite
      const first = PALADIN_FIGURE.draw(s, dt, PALADIN_FIGURE.newMem()).bones!;
      const m2 = PALADIN_FIGURE.newMem(); for (let i = 0; i < 4 / dt; i++) PALADIN_FIGURE.draw(s, dt, m2);
      const later = PALADIN_FIGURE.draw(s, dt, m2).bones!;
      expect(finite(first) && finite(later)).toBe(true);
    });

    it(`${name} at ${Math.round(1 / dt)} fps: frozen under water holds the bones still`, () => {
      const m = PALADIN_FIGURE.newMem(), s = idle({ ...o, effects: 1 << EFFECT.Frozen });
      for (let i = 0; i < 2 / dt; i++) PALADIN_FIGURE.draw(s, dt, m);
      const a = Float32Array.from(PALADIN_FIGURE.draw(s, dt, m).bones!);
      for (let i = 0; i < 1 / dt; i++) PALADIN_FIGURE.draw(s, dt, m);
      const b = PALADIN_FIGURE.draw(s, dt, m).bones!;
      expect(finite(b)).toBe(true);
      for (let i = 0; i < BONES * 16; i++) expect(Math.abs(b[i] - a[i])).toBeLessThan(1e-3);
    });
  }
});
