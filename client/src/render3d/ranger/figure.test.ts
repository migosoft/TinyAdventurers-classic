import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ANIM, KIND } from '../../generated/defs';
import { builtOf, type BuiltIn } from '../built';
import { BOW, buildGearSkin } from '../gear/shapes';
import { setGearSkin } from '../gear/skinFile';
import { GEAR_BIT } from '../gear/table';
import type { FigureKit } from '../models/kit';
import { onBone } from '../skin/bones';
import type { V3 } from '../built';
import { B, BONES, FACE, GEAR_BASE, RIG, buildRangerSkin } from './body';
import { RANGER, RANGER_DEV, RANGER_FIGURE } from './figure';
import { PAINT_OF } from './paint';
import { setRangerSkin } from './skinFile';

const idle = (o: Partial<BuiltIn> = {}): BuiltIn => ({ anim: ANIM.Idle, animT: 0, effects: 0, flags: 0, aim: 0, look: null, x: 3, z: 4, ...o });
const kit = { picture: () => { throw new Error('no picture is read'); } } as unknown as FigureKit;
const reset = (): void => { RANGER_DEV.ranged = undefined; RANGER_DEV.melee = undefined; RANGER_DEV.outline = false; };
beforeEach(reset);
afterEach(() => { reset(); setRangerSkin(null); setGearSkin(null); });

describe('the Ranger figure', () => {
  it('is the figure of the Elven Ranger kind: 18 px tall, no picture, key ranger', () => {
    expect(builtOf(KIND.ElvenRanger)).toBe(RANGER_FIGURE);
    expect(RANGER_FIGURE).toMatchObject({ key: 'ranger', picture: null, unit: RANGER.unit, top: 18, hem: 6 });
    expect(RANGER.unit).toBeCloseTo(10, 12);
  });

  it('is ready when both skin files are loaded, and not before', () => {
    setRangerSkin(null); setGearSkin(null);
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    try {
      expect(RANGER_FIGURE.ready(kit)).toBe(false);
      setRangerSkin(buildRangerSkin(0.2));
      expect(RANGER_FIGURE.ready(kit)).toBe(false);
      setGearSkin(buildGearSkin());
      expect(RANGER_FIGURE.ready(kit)).toBe(true);
      setRangerSkin(null);
      expect(RANGER_FIGURE.ready(kit)).toBe(false);
    } finally { vi.unstubAllGlobals(); }
  });

  it('keeps two memories apart: no shared bone array, anchor, level or paint', () => {
    const a = RANGER_FIGURE.draw(idle(), 0.016, RANGER_FIGURE.newMem()), b = RANGER_FIGURE.draw(idle({ aim: 2 }), 0.016, RANGER_FIGURE.newMem());
    const same = [a === b, a.bones === b.bones, a.body === b.body, a.levels === b.levels, a.paint === b.paint, a.anchors.hand === b.anchors.hand, a.anchors.muzzle === b.anchors.muzzle, a.magic === b.magic];
    expect(same).toEqual(same.map(() => false));
    expect([a.yaw, b.yaw]).toEqual([0, 2]);
  });

  it('draw hands back the memory\'s own finite bone matrices, an empty body and no halo, and the clock in the paint', () => {
    const m = RANGER_FIGURE.newMem(), d = RANGER_FIGURE.draw(idle(), 0.5, m);
    expect(RANGER_FIGURE.draw(idle(), 0.25, m)).toBe(d);
    expect(d.bones!.length).toBe(BONES * 16);
    expect(d.bones!.every(Number.isFinite)).toBe(true);
    expect([d.body.verts, d.body.indices, d.glow, d.halos.length]).toEqual([0, 0, null, 0]);
    expect(d.paint![PAINT_OF.clock]).toBeCloseTo(0.75, 6);
    expect(d.paint![PAINT_OF.shimmer]).toBe(1);
  });

  it('shows the bow, its string, the quiver and the Rapier with its sheath, and no second bow, no other blade, no arrow', () => {
    const d = RANGER_FIGURE.draw(idle(), 0.016, RANGER_FIGURE.newMem());
    const want = GEAR_BIT.bow | GEAR_BIT.string | GEAR_BIT.quiver | GEAR_BIT.rapier | GEAR_BIT.rapierSheath;
    expect(d.show).toBe(want);
    expect(d.show! & (GEAR_BIT.longbow | GEAR_BIT.knife | GEAR_BIT.knifeSheath | GEAR_BIT.arrow)).toBe(0);
  });

  it('the dev page\'s weapons decide the gear: the longbow, the Knife, and no bow at all', () => {
    const show = (): number => RANGER_FIGURE.draw(idle(), 0.016, RANGER_FIGURE.newMem()).show!;
    RANGER_DEV.ranged = 'longbow'; RANGER_DEV.melee = 'knife';
    expect(show()).toBe(GEAR_BIT.longbow | GEAR_BIT.string | GEAR_BIT.quiver | GEAR_BIT.knife | GEAR_BIT.knifeSheath);
    RANGER_DEV.ranged = null;
    expect(show() & (GEAR_BIT.bow | GEAR_BIT.longbow | GEAR_BIT.string | GEAR_BIT.arrow | GEAR_BIT.quiver)).toBe(0);
    expect(show() & GEAR_BIT.knife).not.toBe(0);
  });

  it('the anchors ride the bones: eyes at the head, chest on the trunk, the muzzle at the bow\'s arrow rest, all in the model frame', () => {
    const m = RANGER_FIGURE.newMem(), d = RANGER_FIGURE.draw(idle(), 0.016, m), a = d.anchors, b = d.bones!;
    expect(a.eyes![1]).toBeGreaterThan(1.55);
    expect(a.eyes![1]).toBeLessThan(1.75);
    expect(a.chest![1]).toBeGreaterThan(1.1);
    expect(a.chest![1]).toBeLessThan(1.5);
    expect(a.hand[1]).toBeGreaterThan(0.6);
    expect(a.hand[1]).toBeLessThan(1.2);
    const muzzle = onBone(b, GEAR_BASE, BOW.bow.rest, [0, 0, 0]);
    expect(a.muzzle).toEqual(muzzle);
    // each anchor is its bind point carried by its own bone
    const bind = (name: string): V3 => { const at = RIG.bs.at, i = B[name] * 3; return [at[i], at[i + 1], at[i + 2]]; };
    expect(a.hand).toEqual(onBone(b, B.handR, bind('handR'), [0, 0, 0]));
    expect(a.chest).toEqual(onBone(b, B.chest, bind('chest'), [0, 0, 0]));
    expect(a.eyes).toEqual(onBone(b, B.head, [0, FACE.eyeL[1], FACE.eyeL[2]], [0, 0, 0]));
    for (const p of [a.hand, a.eyes!, a.chest!, a.muzzle!]) expect(p.every(Number.isFinite)).toBe(true);
    // the left hand holds the bow, so the muzzle lies by the left hand and not by the right one (model z is the builder's right: the left hand is at -z)
    expect(a.muzzle![2]).toBeLessThan(a.chest![2]);
    // another bow has its rest elsewhere
    RANGER_DEV.ranged = 'longbow';
    const l = RANGER_FIGURE.draw(idle(), 0.016, RANGER_FIGURE.newMem()).anchors.muzzle!;
    expect(l).not.toEqual(a.muzzle);
  });

  it('the yaw is the entity\'s aim', () => {
    expect(RANGER_FIGURE.draw(idle({ aim: 1.25 }), 0.016, RANGER_FIGURE.newMem()).yaw).toBe(1.25);
  });

  it('the rest outline is a body without the cape and the gear: some vertices, all finite, built once', () => {
    const r = RANGER_FIGURE.rest();
    expect(r.verts).toBeGreaterThan(100);
    expect(r.position.subarray(0, r.verts * 3).every(Number.isFinite)).toBe(true);
    expect(RANGER_FIGURE.rest()).toBe(r);
  });
});
