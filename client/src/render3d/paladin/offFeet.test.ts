// The Paladin off its feet (#493 stage 4): the shared rows run on its figure without a NaN, at both frame rates, from the first sight and
// under a held effect; and what its own layer adds (`PALADIN_MOTION.off`): where the shield and the sword are, the cloth in a fall and lying.
import { describe, expect, it } from 'vitest';
import { ANIM, EFFECT, MOVE_MODE } from '../../generated/defs';
import type { BuiltIn } from '../built';
import type { V3 } from '../built';
import { GEAR_SLOT } from '../gear/slots';
import { GEAR_BIT } from '../gear/table';
import { onBone } from '../skin/bones';
import { CLOTH } from '../skin/cloth';
import { CLOTH_DEV } from '../skin/clothDev';
import { B, BONES, GEAR_BASE, RIG } from './body';
import { PALADIN_PIECES } from './cloth';
import { PALADIN_FIGURE } from './figure';
import { PALADIN_STANCE, PALM_R, type PaladinMotion } from './pose';

const idle = (o: Partial<BuiltIn> = {}): BuiltIn => ({ anim: ANIM.Idle, animT: 0, effects: 0, flags: 0, aim: 0, look: null, x: 3, z: 4, ...o });
const ROWS: Record<string, Partial<BuiltIn>> = {
  wade: { depth: 0.5 }, swim: { mode: MOVE_MODE.Swim, swim: 1, depth: 0.8 }, dive: { mode: MOVE_MODE.Under, swim: 1, depth: 1.3 },
  drown: { mode: MOVE_MODE.Ground, swim: 0.5, depth: 1 }, fall: { falling: true }, lying: { fallen: true },
};
const finite = (b: Float32Array): boolean => { for (let i = 0; i < BONES * 16; i++) if (!Number.isFinite(b[i])) return false; return true; };
const slotAt = (b: Float32Array, slot: number): V3 => { const k = (GEAR_BASE + slot) * 16; return [b[k + 12], b[k + 13], b[k + 14]]; };
/** Where bone `name`'s bind place is now. */
const boneAt = (b: Float32Array, name: string): V3 => { const i = B[name], a = RIG.bs.at; return onBone(b, i, [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]], [0, 0, 0]); };
const dist = (a: ArrayLike<number>, b: ArrayLike<number>): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** Draws a Paladin for `secs` at 60 fps with what `s` says. */
function drawn(s: BuiltIn, secs: number, m = PALADIN_FIGURE.newMem()) {
  let d = PALADIN_FIGURE.draw(s, 1 / 60, m);
  for (let i = 1; i < Math.round(secs * 60); i++) d = PALADIN_FIGURE.draw(s, 1 / 60, m);
  return { d, m, b: d.bones! };
}
/** The shield's strap on the left forearm, where the stance's hold puts it. */
const strap = (b: Float32Array): V3 => { const i = B.shield * 3, a = RIG.bs.at, h = PALADIN_STANCE.shield.at; return onBone(b, B.foreArmL, [a[i] + h[0], a[i + 1] + h[1], a[i + 2] + h[2]], [0, 0, 0]); };
const palm = (b: Float32Array): V3 => onBone(b, B.handR, PALM_R, [0, 0, 0]);

describe('the Paladin off its feet', () => {
  it('is a figure with the fallen row', () => { expect(PALADIN_FIGURE.fallenRow).toBe(true); });

  it('swimming and diving, the shield stays on the left forearm and the sword is in the scabbard; back on its feet the sword is in the fist', () => {
    const m = PALADIN_FIGURE.newMem();
    for (const o of [ROWS.swim, { ...ROWS.swim, anim: ANIM.Move, x: 3.4 }, ROWS.dive]) {
      const { b, d } = drawn(idle(o), 1, m);
      expect(dist(slotAt(b, GEAR_SLOT.shield), strap(b))).toBeLessThan(0.05);
      expect(dist(slotAt(b, GEAR_SLOT.blade), slotAt(b, GEAR_SLOT.sheath))).toBeLessThan(1e-3);
      expect(dist(slotAt(b, GEAR_SLOT.blade), palm(b))).toBeGreaterThan(0.2);
      expect(d.show! & GEAR_BIT.knightSword).toBeTruthy();
    }
    const { b } = drawn(idle(), 1.5, m);
    expect(dist(slotAt(b, GEAR_SLOT.blade), palm(b))).toBeLessThan(0.01);
    expect(dist(slotAt(b, GEAR_SLOT.shield), strap(b))).toBeLessThan(0.05);
  });

  it('in a fall the solver is given the fall\'s air and no floor; standing, the floor and no air', () => {
    const seen = (o: Partial<BuiltIn>) => {
      CLOTH_DEV.dbg = true; CLOTH_DEV.seen.length = 0;
      try { drawn(idle(o), 1); return CLOTH_DEV.seen.at(-1)!.f; } finally { CLOTH_DEV.dbg = false; CLOTH_DEV.seen.length = 0; }
    };
    const fall = seen(ROWS.fall), stand = seen({});
    expect([fall.up, fall.ground]).toEqual([CLOTH.fallAir, false]);
    expect([stand.up, stand.ground]).toEqual([0, true]);
  });

  it('in a fall the air lifts the cloth: the tabard\'s and the rear panels\' hem rows sit clearly higher over the hips than standing, and stay finite', () => {
    const hemOver = (o: Partial<BuiltIn>): number[] => {
      const m = PALADIN_FIGURE.newMem(), b = drawn(idle(o), 1.5, m).b, cloth = (m as { motion: PaladinMotion }).motion.cloth;
      return PALADIN_PIECES.map((p, k) => {
        expect(Array.from(cloth[k].pos).every(Number.isFinite), p.name).toBe(true);
        return cloth[k].mp[((p.rows - 1) * p.cols) * 3 + 1] - b[B.hips * 16 + 13];
      });
    };
    const fall = hemOver(ROWS.fall), stand = hemOver({});
    fall.forEach((h, k) => expect(h, PALADIN_PIECES[k].name).toBeGreaterThan(stand[k] + 0.1));
  });

  it('lying, every body bone is low, the sword and the shield lie flat on the floor; standing up, both come back', () => {
    const m = PALADIN_FIGURE.newMem(), { b } = drawn(idle(ROWS.lying), 1.5, m);
    for (const [name, i] of Object.entries(B)) if (i < GEAR_BASE) expect(boneAt(b, name)[1], name).toBeLessThan(0.5);
    const at = (slot: number, i: number): number => b[(GEAR_BASE + slot) * 16 + i];
    expect(slotAt(b, GEAR_SLOT.blade)[1]).toBeLessThan(0.1);
    expect(slotAt(b, GEAR_SLOT.blade)[1]).toBeGreaterThan(0);
    expect(dist(slotAt(b, GEAR_SLOT.blade), palm(b))).toBeGreaterThan(0.1);
    // the blade (the part's y) is level, the shield's face (its z) is up
    expect(Math.abs(at(GEAR_SLOT.blade, 5))).toBeLessThan(1e-3);
    expect(at(GEAR_SLOT.shield, 9)).toBeGreaterThan(0.999);
    expect(slotAt(b, GEAR_SLOT.shield)[1]).toBeLessThan(0.1);
    // the cloth lies on the floor, not in it: every particle is above it (the panels fall to the floor behind the body)
    const cloth = (m as { motion: PaladinMotion }).motion.cloth;
    PALADIN_PIECES.forEach((p, k) => { for (let i = 0; i < p.cols * p.rows; i++) expect(cloth[k].mp[i * 3 + 1], `${p.name} ${i}`).toBeGreaterThanOrEqual(p.look.thick - 1e-3); });
    // the cloth is spread: the outer rear panels' hems lie further apart than standing (the solver's spread: measured 0.80 against 0.53 standing)
    const wide = (x: Float32Array): number => Math.abs(boneAt(x, 'rear03')[2] - boneAt(x, 'rear53')[2]);
    expect(wide(b)).toBeGreaterThan(wide(drawn(idle(), 1).b) + 0.2);
    const up = drawn(idle(), 1.5, m).b;
    expect(dist(slotAt(up, GEAR_SLOT.blade), palm(up))).toBeLessThan(0.01);
    expect(dist(slotAt(up, GEAR_SLOT.shield), strap(up))).toBeLessThan(0.01);
  });

  it('the cloth\'s chains and the plates hold no NaN through a long frame and one of no time, and Frozen under water holds them', () => {
    type Mem = { motion: PaladinMotion };
    const all = (m: unknown): number[] => { const q = (m as Mem).motion; return [...q.cloth.flatMap((c) => [c.pos, c.prev]), ...q.plume, ...q.plumeV].flatMap((a) => Array.from(a)).concat(Array.from(q.thigh), Array.from(q.knee)); };
    const PLATES = ['pauldronL', 'pauldronR', 'elbowL', 'elbowR', 'kneeL', 'kneeR', 'tassetL', 'tassetR'];
    for (const o of Object.values(ROWS)) {
      const m = PALADIN_FIGURE.newMem(), s = idle(o);
      for (const dt of [1 / 60, 0.5, 0, 1 / 60, 0.5, 0]) {
        const b = PALADIN_FIGURE.draw(s, dt, m).bones!;
        for (const v of all(m)) expect(Number.isFinite(v)).toBe(true);
        for (const p of PLATES) for (let i = 0; i < 16; i++) expect(Number.isFinite(b[B[p] * 16 + i])).toBe(true);
      }
      drawn(s, 1, m);
      const frozen = idle({ ...o, effects: 1 << EFFECT.Frozen }), was = (PALADIN_FIGURE.draw(frozen, 1 / 60, m), all(m));
      for (const dt of [1 / 60, 0.5, 0, 1 / 30]) PALADIN_FIGURE.draw(frozen, dt, m);
      expect(all(m)).toEqual(was);
    }
  });

  it('drowning and falling, the sword stays in the closed fist', () => {
    for (const o of [ROWS.drown, ROWS.fall]) {
      const { b, m } = drawn(idle(o), 1);
      expect(dist(slotAt(b, GEAR_SLOT.blade), palm(b))).toBeLessThan(0.01);
      expect((m as { pose: { arm: Float64Array } }).pose.arm[13]).toBeGreaterThan(0.8);
    }
  });

  it('swimming, diving and drowning, the cloth stays near the hips (within 1.6)', () => {
    for (const name of ['swim', 'dive', 'drown']) {
      const { b } = drawn(idle(ROWS[name]), 2), hips = boneAt(b, 'hips');
      for (const p of PALADIN_PIECES) for (const bone of p.bone) if (bone >= 0) {
        const at = (bone: number): V3 => { const a = RIG.bs.at; return onBone(b, bone, [a[bone * 3], a[bone * 3 + 1], a[bone * 3 + 2]], [0, 0, 0]); };
        expect(dist(at(bone), hips), `${name} ${p.name} ${bone}`).toBeLessThan(1.6);
      }
    }
  });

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
