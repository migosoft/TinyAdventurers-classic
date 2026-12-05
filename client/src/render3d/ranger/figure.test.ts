import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ANIM, EFFECT, KIND } from '../../generated/defs';
import { builtOf, type BuiltIn } from '../built';
import { BOW } from '../gear/shapes';
import { setGearSkin } from '../gear/skinFile';
import { GEAR_BIT } from '../gear/table';
import type { FigureKit } from '../models/kit';
import { onBone } from '../skin/bones';
import type { V3 } from '../built';
import { B, BONES, FACE, GEAR_BASE, HOOD_BIT, RIG } from './body';
import { RANGER, RANGER_DEV, RANGER_FIGURE } from './figure';
import { PAINT_OF } from './paint';
import { PALM_L } from './pose';
import { setRangerSkin } from './skinFile';
import { testGearSkin } from '../paladin/skins.testutil';
import { testRangerSkin } from './skins.testutil';

const idle = (o: Partial<BuiltIn> = {}): BuiltIn => ({ anim: ANIM.Idle, animT: 0, effects: 0, flags: 0, aim: 0, look: null, x: 3, z: 4, ...o });
const kit = { picture: () => { throw new Error('no picture is read'); } } as unknown as FigureKit;
const reset = (): void => { RANGER_DEV.ranged = undefined; RANGER_DEV.melee = undefined; RANGER_DEV.outline = false; RANGER_DEV.hood = false; };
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
      setRangerSkin(testRangerSkin());
      expect(RANGER_FIGURE.ready(kit)).toBe(false);
      setGearSkin(testGearSkin());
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
    // the hood is down until the dev page puts it up
    RANGER_DEV.hood = true;
    expect(RANGER_FIGURE.draw(idle(), 0.016, RANGER_FIGURE.newMem()).show).toBe(want | HOOD_BIT);
  });

  it('the dev page\'s weapons decide the gear: the longbow, the Knife, and no bow at all', () => {
    const show = (): number => RANGER_FIGURE.draw(idle(), 0.016, RANGER_FIGURE.newMem()).show!;
    RANGER_DEV.ranged = 'longbow'; RANGER_DEV.melee = 'knife';
    expect(show()).toBe(GEAR_BIT.longbow | GEAR_BIT.string | GEAR_BIT.quiver | GEAR_BIT.knife | GEAR_BIT.knifeSheath);
    RANGER_DEV.ranged = null;
    expect(show() & (GEAR_BIT.bow | GEAR_BIT.longbow | GEAR_BIT.string | GEAR_BIT.arrow | GEAR_BIT.quiver)).toBe(0);
    expect(show() & GEAR_BIT.knife).not.toBe(0);
  });

  it('the weapon frames of the snapshot decide the gear: the longbow, the Knife, a melee-only loadout has no bow, an unknown frame is the bow and the Rapier', () => {
    const show = (weapon?: string, meleeWeapon?: string): number => RANGER_FIGURE.draw(idle({ weapon, meleeWeapon }), 0.016, RANGER_FIGURE.newMem()).show!;
    const bowBits = GEAR_BIT.bow | GEAR_BIT.longbow | GEAR_BIT.string | GEAR_BIT.quiver;
    expect(show('weapon_bow_2', 'weapon_knife')).toBe(GEAR_BIT.longbow | GEAR_BIT.string | GEAR_BIT.quiver | GEAR_BIT.knife | GEAR_BIT.knifeSheath);
    expect(show('weapon_knife', 'weapon_knife')).toBe(GEAR_BIT.knife | GEAR_BIT.knifeSheath);
    expect(show('weapon_double_axe', 'weapon_big_hammer')).toBe(GEAR_BIT.bow | GEAR_BIT.string | GEAR_BIT.quiver | GEAR_BIT.rapier | GEAR_BIT.rapierSheath);
    // the dev page's choice goes over the snapshot's
    RANGER_DEV.ranged = null;
    expect(show('weapon_bow_2', 'weapon_knife') & bowBits).toBe(0);
  });

  it('a sword frame shows that sword in its scabbard, and no Rapier (#493)', () => {
    const show = (meleeWeapon?: string): number => RANGER_FIGURE.draw(idle({ weapon: 'weapon_bow', meleeWeapon }), 0.016, RANGER_FIGURE.newMem()).show!;
    const bow = GEAR_BIT.bow | GEAR_BIT.string | GEAR_BIT.quiver;
    expect(show('weapon_rusty_sword')).toBe(bow | GEAR_BIT.rustySword | GEAR_BIT.scabbard);
    expect(show('weapon_golden_sword')).toBe(bow | GEAR_BIT.goldenSword | GEAR_BIT.scabbard);
    expect(show('weapon_red_gem_sword')).toBe(bow | GEAR_BIT.knightSword | GEAR_BIT.scabbard);
    expect(show('weapon_knight_sword') & (GEAR_BIT.rapier | GEAR_BIT.rapierSheath)).toBe(0);
  });

  /** A Ranger run east for `secs` at 60 fps, 72 px/s. */
  const ran = (secs: number, m = RANGER_FIGURE.newMem(), s = idle()) => {
    let d = RANGER_FIGURE.draw(s, 1 / 60, m);
    for (let i = 0; i < secs * 60; i++) { s.x += 72 / 60 / 16; d = RANGER_FIGURE.draw(s, 1 / 60, m); }
    return { d, m, s };
  };
  /** The cape's hem at the spine and the chest, in the model frame (front +x, up +y). */
  const hem = (b: Float32Array) => { const at = RIG.bs.at, c = B.cape23 * 3, h = B.chest * 3; return { hem: onBone(b, B.cape23, [at[c], at[c + 1] - 0.3, at[c + 2]], [0, 0, 0]), chest: onBone(b, B.chest, [at[h], at[h + 1], at[h + 2]], [0, 0, 0]) }; };

  it('running, the cape trails behind and the figure\'s yaw is the way its legs head', () => {
    const still = hem(RANGER_FIGURE.draw(idle(), 0.016, RANGER_FIGURE.newMem()).bones!), { d } = ran(1.5), going = hem(d.bones!);
    expect(going.hem[0] - going.chest[0]).toBeLessThan(still.hem[0] - still.chest[0] - 0.15);
    expect(d.yaw).toBeCloseTo(0, 2);
    expect(d.bones!.every(Number.isFinite)).toBe(true);
    // it aims north while it runs east: the legs head between, the trunk turns the rest
    const north = ran(1.5, RANGER_FIGURE.newMem(), idle({ aim: -Math.PI / 2 })).d;
    expect(north.yaw).toBeGreaterThan(-Math.PI / 2 + 0.5);
    expect(north.yaw).toBeLessThan(-0.3);
  });

  it('Frozen holds the bones, the cloth and the paint\'s clock, and two Rangers\' cloth is their own', () => {
    const { d, m, s } = ran(0.7), bones = Float32Array.from(d.bones!), clock = d.paint![PAINT_OF.clock];
    // another Ranger is drawn between its frames (the module's scratch is shared)
    const other = RANGER_FIGURE.newMem();
    s.effects = 1 << EFFECT.Frozen;
    for (let i = 0; i < 10; i++) { RANGER_FIGURE.draw(idle({ aim: 2, x: 9 }), 1 / 60, other); RANGER_FIGURE.draw(s, 1 / 60, m); }
    expect(Array.from(d.bones!)).toEqual(Array.from(bones));
    expect(d.paint![PAINT_OF.clock]).toBe(clock);
    // the standing one's cape hangs still
    // both warmed up for 2 s of ordinary frames, so the cloth's own settling is over and what is compared is its rest
    const warm = (s: ReturnType<typeof idle>, m: ReturnType<typeof RANGER_FIGURE.newMem>) => { let d = RANGER_FIGURE.draw(s, 1 / 60, m); for (let i = 0; i < 120; i++) d = RANGER_FIGURE.draw(s, 1 / 60, m); return d; };
    const o = hem(warm(idle({ aim: 2, x: 9 }), other).bones!), rest = hem(warm(idle(), RANGER_FIGURE.newMem()).bones!);
    expect(o.hem[0] - o.chest[0]).toBeCloseTo(rest.hem[0] - rest.chest[0], 1);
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

  it('allocates nothing per frame: the gear options and every object draw hands back are the memory\'s own', () => {
    const m = RANGER_FIGURE.newMem() as { gear: object; pose: object; bones: Float32Array };
    const gear = m.gear, pose = m.pose, bones = m.bones, d = RANGER_FIGURE.draw(idle(), 0.016, m);
    const kept = [d, d.anchors, d.anchors.muzzle, d.paint, d.levels, d.magic, d.halos];
    RANGER_DEV.ranged = null;
    const e = RANGER_FIGURE.draw(idle(), 0.016, m);
    expect(m.gear === gear && m.pose === pose && m.bones === bones).toBe(true);
    expect([e, e.anchors, e.anchors.muzzle, e.paint, e.levels, e.magic, e.halos].map((x, i) => x === kept[i])).toEqual(kept.map(() => true));
  });

  it('with no ranged weapon the muzzle is the left hand\'s palm point, by the left hand and not near the model\'s origin', () => {
    RANGER_DEV.ranged = null;
    const d = RANGER_FIGURE.draw(idle(), 0.016, RANGER_FIGURE.newMem()), b = d.bones!;
    const at = RIG.bs.at, i = B.handL * 3, hand = onBone(b, B.handL, [at[i], at[i + 1], at[i + 2]], [0, 0, 0]);
    expect(Math.hypot(...(d.anchors.muzzle!.map((v, k) => v - hand[k]) as V3))).toBeLessThan(0.2);
    expect(Math.hypot(...d.anchors.muzzle!)).toBeGreaterThan(0.4);
    expect(d.anchors.muzzle).toEqual(onBone(b, B.handL, PALM_L, [0, 0, 0]));
  });

  it('the yaw is the entity\'s aim', () => {
    expect(RANGER_FIGURE.draw(idle({ aim: 1.25 }), 0.016, RANGER_FIGURE.newMem()).yaw).toBe(1.25);
  });

  it('the rest outline is a body without the cape and the gear: some vertices, all finite, built once', () => {
    setRangerSkin(testRangerSkin());
    const r = RANGER_FIGURE.rest();
    expect(r.verts).toBeGreaterThan(100);
    expect(r.position.subarray(0, r.verts * 3).every(Number.isFinite)).toBe(true);
    expect(RANGER_FIGURE.rest()).toBe(r);
  });
});
