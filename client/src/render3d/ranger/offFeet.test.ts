// The Ranger off its feet (#486 stage 4): what its own layer adds to the shared rows (the bow's place, the acts put aside, the cloth).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ANIM, MOVE_MODE } from '../../generated/defs';
import type { BuiltIn, V3 } from '../built';
import { GEAR_SLOT } from '../gear/slots';
import { GEAR_BIT } from '../gear/table';
import { onBone } from '../skin/bones';
import { CLOTH } from '../skin/cloth';
import { CLOTH_DEV } from '../skin/clothDev';
import { B, BONES, GEAR_BASE, RIG } from './body';
import { RANGER_DEV, RANGER_FIGURE } from './figure';
import type { RangerMotion } from './pose';

const idle = (o: Partial<BuiltIn> = {}): BuiltIn => ({ anim: ANIM.Idle, animT: 0, effects: 0, flags: 0, aim: 0, look: null, x: 3, z: 4, ...o });
const reset = (): void => { RANGER_DEV.ranged = undefined; RANGER_DEV.melee = undefined; RANGER_DEV.outline = false; RANGER_DEV.hood = false; };
beforeEach(reset);
afterEach(reset);

const SWIM: Partial<BuiltIn> = { mode: MOVE_MODE.Swim, swim: 1, depth: 0.8 };
const slotAt = (b: Float32Array, slot: number): V3 => { const k = (GEAR_BASE + slot) * 16; return [b[k + 12], b[k + 13], b[k + 14]]; };
const boneAt = (b: Float32Array, name: string): V3 => { const i = B[name], a = RIG.bs.at; return onBone(b, i, [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]], [0, 0, 0]); };
const dist = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** Draws a Ranger for `secs` at 60 fps with what `s` says. */
function drawn(s: BuiltIn, secs: number, m = RANGER_FIGURE.newMem()) {
  let d = RANGER_FIGURE.draw(s, 1 / 60, m);
  for (let i = 1; i < Math.round(secs * 60); i++) d = RANGER_FIGURE.draw(s, 1 / 60, m);
  return { d, m, b: d.bones! };
}

describe('the Ranger off its feet', () => {
  it('standing, the bow is in the left hand; swimming it is slung on the back; lying it lies on the floor', () => {
    const stand = drawn(idle(), 0.5);
    expect(dist(slotAt(stand.b, GEAR_SLOT.bowGrip), boneAt(stand.b, 'handL'))).toBeLessThan(0.15);
    const swim = drawn(idle(SWIM), 0.5);
    expect(dist(slotAt(swim.b, GEAR_SLOT.bowGrip), boneAt(swim.b, 'handL'))).toBeGreaterThan(0.3);
    expect(dist(slotAt(swim.b, GEAR_SLOT.bowGrip), boneAt(swim.b, 'chest'))).toBeLessThan(0.35);
    const lying = drawn(idle({ fallen: true }), 0.5);
    expect(slotAt(lying.b, GEAR_SLOT.bowGrip)[1]).toBeLessThan(0.1);
    expect(slotAt(lying.b, GEAR_SLOT.bowGrip)[1]).toBeGreaterThan(0);
    // still shown, with its string, and no arrow on it
    for (const w of [swim, lying]) { expect(w.d.show! & GEAR_BIT.bow).toBeTruthy(); expect(w.d.show! & GEAR_BIT.arrow).toBe(0); }
  });

  it('a shot does not take the arms of a swimmer: no arrow, no draw, the blade stays in its sheath', () => {
    const m = RANGER_FIGURE.newMem();
    drawn(idle(SWIM), 0.5, m);
    const { d } = drawn(idle({ ...SWIM, anim: ANIM.Shoot, animT: 0.1 }), 0.2, m), act = (m as { motion: RangerMotion }).motion.act;
    expect([act.fight, act.armed, act.draw, act.arrow, act.inHand]).toEqual([0, 0, 0, false, false]);
    expect(d.show! & GEAR_BIT.arrow).toBe(0);
    drawn(idle({ ...SWIM, anim: ANIM.Melee, animT: 0.05 }), 0.1, m);
    expect(act.inHand).toBe(false);
  });

  it('back on its feet the bow comes back to the hand', () => {
    const m = RANGER_FIGURE.newMem();
    drawn(idle(SWIM), 0.5, m);
    const { b } = drawn(idle(), 1.5, m);
    expect(dist(slotAt(b, GEAR_SLOT.bowGrip), boneAt(b, 'handL'))).toBeLessThan(0.15);
  });

  it('in every row, through a long frame and a frame of no time, no bone is NaN and the cloth stays near the body', () => {
    const rows: Partial<BuiltIn>[] = [{ depth: 0.5 }, SWIM, { mode: MOVE_MODE.Under, swim: 1, depth: 1.3 }, { mode: MOVE_MODE.Ground, swim: 0.5, depth: 1 }, { falling: true }, { fallen: true }];
    for (const o of rows) {
      const m = RANGER_FIGURE.newMem(), s = idle(o);
      for (const dt of [1 / 60, 0, 0.5, 1 / 60, 1 / 30, 1 / 60]) {
        const b = RANGER_FIGURE.draw(s, dt, m).bones!;
        for (let i = 0; i < BONES * 16; i++) expect(Number.isFinite(b[i])).toBe(true);
      }
      const { b } = drawn(s, 2, m), hips = boneAt(b, 'hips');
      for (const name of ['cape03', 'cape23', 'cape43', 'skirtF', 'hair2']) expect(dist(boneAt(b, name), hips), `${JSON.stringify(o)} ${name}`).toBeLessThan(1.6);
    }
  });

  it('in a fall the solver is given the fall\'s air and no floor; standing, the floor and no air', () => {
    const seen = (o: Partial<BuiltIn>) => {
      CLOTH_DEV.dbg = true; CLOTH_DEV.seen.length = 0;
      try { drawn(idle(o), 1); return CLOTH_DEV.seen.at(-1)!.f; } finally { CLOTH_DEV.dbg = false; CLOTH_DEV.seen.length = 0; }
    };
    const fall = seen({ falling: true }), stand = seen({});
    expect([fall.up, fall.ground]).toEqual([CLOTH.fallAir, false]);
    expect([stand.up, stand.ground]).toEqual([0, true]);
  });

  it('in a fall the air lifts the cloak: its hem row sits clearly higher over the hips than standing, and stays finite', () => {
    const hemOver = (o: Partial<BuiltIn>): number => {
      const m = RANGER_FIGURE.newMem(), b = drawn(idle(o), 1.5, m).b, s = (m as { motion: RangerMotion }).motion.cloth[0];
      expect(Array.from(s.pos).every(Number.isFinite)).toBe(true);
      return s.mp[(4 * 5 + 2) * 3 + 1] - b[B.hips * 16 + 13];
    };
    expect(hemOver({ falling: true })).toBeGreaterThan(hemOver({}) + 0.1);
  });
});
