import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ANIM, EFFECT, KIND } from '../../generated/defs';
import { builtOf, builtWithKey, figureKeyOf, type BuiltIn, type V3 } from '../built';
import { SWORD } from '../gear/shapes';
import { GEAR_SLOT } from '../gear/slots';
import { setGearSkin } from '../gear/skinFile';
import { GEAR_BIT } from '../gear/table';
import type { FigureKit } from '../models/kit';
import { onBone } from '../skin/bones';
import { B, BONES, FACE, GEAR_BASE, HELM_BIT, RIG } from './body';
import { PALADIN, PALADIN_DEV, PALADIN_FIGURE } from './figure';
import { PAINT_OF } from './paint';
import { setPaladinSkin } from './skinFile';
import { testGearSkin, testPaladinSkin } from './skins.testutil';

const idle = (o: Partial<BuiltIn> = {}): BuiltIn => ({ anim: ANIM.Idle, animT: 0, effects: 0, flags: 0, aim: 0, look: null, x: 3, z: 4, ...o });
const kit = { picture: () => { throw new Error('no picture is read'); } } as unknown as FigureKit;
const reset = (): void => { Object.assign(PALADIN_DEV, { outline: false, helmet: undefined, runes: true, shield: undefined, melee: undefined, castLen: undefined, helmetBelow: undefined }); };
beforeEach(reset);
afterEach(() => { reset(); setPaladinSkin(null); setGearSkin(null); });

const draw = (s: BuiltIn = idle()) => PALADIN_FIGURE.draw(s, 0.016, PALADIN_FIGURE.newMem());
const SWORDS = GEAR_BIT.knightSword | GEAR_BIT.goldenSword | GEAR_BIT.rustySword | GEAR_BIT.rapier | GEAR_BIT.knife;
const bind = (name: string): V3 => { const at = RIG.bs.at, i = B[name] * 3; return [at[i], at[i + 1], at[i + 2]]; };

describe('the Paladin figure', () => {
  it('is the figure of the Paladin kind: 18 px tall, no picture, key paladin', () => {
    // found by its key, in no kind's slot until it has motion (#493): the other pages keep the model
    expect(builtWithKey('paladin')).toBe(PALADIN_FIGURE);
    expect(builtOf(KIND.Paladin)).toBeNull();
    expect(figureKeyOf(KIND.Paladin)).toBe('knight');
    expect(PALADIN_FIGURE).toMatchObject({ key: 'paladin', picture: null, unit: PALADIN.unit, top: 18, hem: 6 });
    expect(PALADIN.unit).toBeCloseTo(10, 12);
  });

  it('is ready when both skin files are loaded, and not before', () => {
    setPaladinSkin(null); setGearSkin(null);
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    try {
      expect(PALADIN_FIGURE.ready(kit)).toBe(false);
      setPaladinSkin(testPaladinSkin());
      expect(PALADIN_FIGURE.ready(kit)).toBe(false);
      setGearSkin(testGearSkin());
      expect(PALADIN_FIGURE.ready(kit)).toBe(true);
      setPaladinSkin(null);
      expect(PALADIN_FIGURE.ready(kit)).toBe(false);
    } finally { vi.unstubAllGlobals(); }
  });

  it('keeps two memories apart: no shared bone array, anchor, level or paint', () => {
    const a = PALADIN_FIGURE.draw(idle(), 0.016, PALADIN_FIGURE.newMem()), b = PALADIN_FIGURE.draw(idle({ aim: 2 }), 0.016, PALADIN_FIGURE.newMem());
    const same = [a === b, a.bones === b.bones, a.body === b.body, a.levels === b.levels, a.paint === b.paint, a.anchors.hand === b.anchors.hand, a.anchors.muzzle === b.anchors.muzzle, a.magic === b.magic];
    expect(same).toEqual(same.map(() => false));
    expect([a.yaw, b.yaw]).toEqual([0, 2]);
  });

  it('draw hands back the memory\'s own finite bone matrices, an empty body, no halo, and the clock and the rune lines in the paint', () => {
    const m = PALADIN_FIGURE.newMem(), d = PALADIN_FIGURE.draw(idle(), 0.5, m);
    expect(PALADIN_FIGURE.draw(idle(), 0.25, m)).toBe(d);
    expect(d.bones!.length).toBe(BONES * 16);
    expect(d.bones!.every(Number.isFinite)).toBe(true);
    expect([d.body.verts, d.body.indices, d.glow, d.halos.length]).toEqual([0, 0, null, 0]);
    expect(d.paint![PAINT_OF.clock]).toBeCloseTo(0.75, 6);
    expect([d.paint![PAINT_OF.runes], d.paint![PAINT_OF.cast], d.paint![PAINT_OF.wet]]).toEqual([1, 0, 0]);
  });

  it('shows the Knight Sword, the scabbard, the shield and the helmet, and no bow, quiver or other blade', () => {
    const d = draw();
    expect(d.show).toBe(GEAR_BIT.knightSword | GEAR_BIT.scabbard | GEAR_BIT.kiteShield | HELM_BIT);
    expect(d.show! & (GEAR_BIT.bow | GEAR_BIT.longbow | GEAR_BIT.string | GEAR_BIT.arrow | GEAR_BIT.quiver | SWORDS & ~GEAR_BIT.knightSword)).toBe(0);
  });

  it('an empty off-hand holds no shield; an unknown one holds the kite shield; helmet false is the bare head', () => {
    expect(draw(idle({ offHand: null })).show! & GEAR_BIT.kiteShield).toBe(0);
    expect(draw(idle({ offHand: 'shield_nope' })).show! & GEAR_BIT.kiteShield).not.toBe(0);
    expect(draw(idle({ helmet: false })).show! & HELM_BIT).toBe(0);
    expect(draw(idle({ helmet: true })).show! & HELM_BIT).toBe(HELM_BIT);
    PALADIN_DEV.helmet = false;
    expect(draw(idle({ helmet: true })).show! & HELM_BIT).toBe(0);
  });

  it('the weapon frames decide the sword: a hammer, an unknown name and nothing are the Knight Sword, the golden and rusty ones are their own', () => {
    const sword = (weapon?: string, meleeWeapon?: string): number => draw(idle({ weapon, meleeWeapon })).show! & SWORDS;
    for (const w of ['weapon_hammer', 'weapon_red_gem_sword', 'nope', undefined]) expect(sword(w), String(w)).toBe(GEAR_BIT.knightSword);
    expect(sword('weapon_golden_sword')).toBe(GEAR_BIT.goldenSword);
    expect(sword('weapon_rusty_sword')).toBe(GEAR_BIT.rustySword);
    // a melee frame goes over the weapon's
    expect(sword('weapon_hammer', 'weapon_golden_sword')).toBe(GEAR_BIT.goldenSword);
    PALADIN_DEV.melee = 'rustySword';
    expect(sword('weapon_golden_sword')).toBe(GEAR_BIT.rustySword);
  });

  it('`&two=1`: the one west of the page\'s x wears the helmet, the one east of it the bare head', () => {
    PALADIN_DEV.helmetBelow = 3;
    expect(draw(idle({ x: 2.4 })).show! & HELM_BIT).toBe(HELM_BIT);
    expect(draw(idle({ x: 3.6 })).show! & HELM_BIT).toBe(0);
  });

  it('a stone Paladin, and the dev switch, put the rune lines out; the clock holds when Frozen or stone', () => {
    expect(draw(idle({ effects: 1 << EFFECT.Petrified })).paint![PAINT_OF.runes]).toBe(0);
    PALADIN_DEV.runes = false;
    expect(draw().paint![PAINT_OF.runes]).toBe(0);
    reset();
    const m = PALADIN_FIGURE.newMem();
    PALADIN_FIGURE.draw(idle(), 0.5, m);
    for (const e of [EFFECT.Frozen, EFFECT.Petrified]) expect(PALADIN_FIGURE.draw(idle({ effects: 1 << e }), 0.5, m).paint![PAINT_OF.clock]).toBeCloseTo(0.5, 6);
    expect(PALADIN_FIGURE.draw(idle(), 0.5, m).paint![PAINT_OF.clock]).toBeCloseTo(1, 6);
  });

  it('the anchors ride the bones: hand at the right hand, eyes at the head, chest on the trunk, the muzzle at the sword\'s point', () => {
    const d = draw(), a = d.anchors, b = d.bones!;
    expect(a.hand).toEqual(onBone(b, B.handR, bind('handR'), [0, 0, 0]));
    expect(a.chest).toEqual(onBone(b, B.chest, bind('chest'), [0, 0, 0]));
    expect(a.eyes).toEqual(onBone(b, B.head, [0, FACE.eyeL[1], FACE.eyeL[2]], [0, 0, 0]));
    expect(a.muzzle).toEqual(onBone(b, GEAR_BASE + GEAR_SLOT.blade, SWORD.tip, [0, 0, 0]));
    for (const p of [a.hand, a.eyes!, a.chest!, a.muzzle!]) expect(p.every(Number.isFinite)).toBe(true);
    expect(a.eyes![1]).toBeGreaterThan(1.55);
    expect(a.eyes![1]).toBeLessThan(1.8);
    expect(a.chest![1]).toBeGreaterThan(1.1);
    expect(a.chest![1]).toBeLessThan(1.5);
    // the point hangs near the floor, the hand at the hip: the anchors move with the bones
    expect(a.muzzle![1]).toBeLessThan(a.hand[1] - 0.4);
    const turned = draw(idle({ aim: 1 })).anchors;
    expect(turned.hand).toEqual(a.hand);
  });

  it('allocates nothing per frame: the gear options and every object draw hands back are the memory\'s own', () => {
    const m = PALADIN_FIGURE.newMem() as { gear: object; pose: object; bones: Float32Array };
    const gear = m.gear, pose = m.pose, bones = m.bones, d = PALADIN_FIGURE.draw(idle(), 0.016, m);
    const kept = [d, d.anchors, d.anchors.muzzle, d.paint, d.levels, d.magic, d.halos];
    PALADIN_DEV.shield = null;
    const e = PALADIN_FIGURE.draw(idle(), 0.016, m);
    expect(m.gear === gear && m.pose === pose && m.bones === bones).toBe(true);
    expect([e, e.anchors, e.anchors.muzzle, e.paint, e.levels, e.magic, e.halos].map((x, i) => x === kept[i])).toEqual(kept.map(() => true));
  });

  it('the yaw is the entity\'s aim', () => {
    expect(draw(idle({ aim: 1.25 })).yaw).toBe(1.25);
  });

  it('the rest outline is the body skinned by the stance: empty without the skin, some vertices with it, built once', () => {
    expect(PALADIN_FIGURE.rest().verts).toBe(0);
    setPaladinSkin(testPaladinSkin());
    const r = PALADIN_FIGURE.rest();
    expect(r.verts).toBeGreaterThan(100);
    expect(r.position.subarray(0, r.verts * 3).every(Number.isFinite)).toBe(true);
    expect(PALADIN_FIGURE.rest()).toBe(r);
  });
});
