import { describe, expect, it } from 'vitest';
import { ANIM, CONST, EFFECT, FLAG, HITBOX, KIND } from '../../generated/defs';
import { builtOf, builtWithKey, type BuiltIn } from '../built';
import { BONES } from './body';
import { DRAGON_FIGURES, GOLD_SIZE, PAINT_OF, standing } from './figure';
import { LOOKS } from './look';
import { PALETTE } from './paintSkin';
import { DRAGON_POSE } from './pose';
import { DRAGON, defsFor, placeOf } from './skeleton';

const idle = (o: Partial<BuiltIn> = {}): BuiltIn => ({ anim: ANIM.Idle, animT: 0, effects: 0, flags: 0, aim: 0, look: null, x: 3, z: 4, ...o });
const kinds = ['red', 'white', 'gold'] as const;

describe('the dragon figures', () => {
  it('are the figures of the two kinds and of the keys; gold is reached by key only', () => {
    expect(builtOf(KIND.RedDragon)).toBe(DRAGON_FIGURES.red);
    expect(builtOf(KIND.WhiteDragon)).toBe(DRAGON_FIGURES.white);
    expect(DRAGON_FIGURES.red.key).toBe('dragon');
    expect(DRAGON_FIGURES.white.key).toBe('whiteDragon');
    expect(builtWithKey('goldDragon')).toBe(DRAGON_FIGURES.gold);
    expect(builtWithKey('whiteDragon')).toBe(DRAGON_FIGURES.white);
    expect(DRAGON_FIGURES.red.outline).toBeUndefined();
    expect(DRAGON_FIGURES.white.outline).toBe('dragon');
  });

  it('two dragons in a frame have their own bones and materials and share nothing but geometry of the same kind', () => {
    const a = DRAGON_FIGURES.red.draw(idle(), 0.016, DRAGON_FIGURES.red.newMem()), b = DRAGON_FIGURES.red.draw(idle({ aim: 2 }), 0.016, DRAGON_FIGURES.red.newMem());
    const w = DRAGON_FIGURES.white.draw(idle(), 0.016, DRAGON_FIGURES.white.newMem());
    for (const [p, q] of [[a, b], [a, w]]) {
      const same = [p === q, p.bones === q.bones, p.body === q.body, p.levels === q.levels, p.anchors.hand === q.anchors.hand, p.anchors.mouth === q.anchors.mouth, p.magic === q.magic];
      expect(same).toEqual(same.map(() => false));
    }
    expect([a.temper, w.temper, DRAGON_FIGURES.gold.draw(idle(), 0, DRAGON_FIGURES.gold.newMem()).temper]).toEqual([1, -1, 1]);
    expect(b.yaw).toBe(2);
    expect(a.bones!.length).toBe(BONES * 16);
    expect(a.bones!.every(Number.isFinite)).toBe(true);
    expect(a.body.verts).toBe(0);
    // the same memory hands back the same drawn object
    const m = DRAGON_FIGURES.red.newMem();
    expect(DRAGON_FIGURES.red.draw(idle(), 0.016, m)).toBe(DRAGON_FIGURES.red.draw(idle(), 0.016, m));
  });

  it('anchors: the mouth lies ahead of the body\'s circle and above the floor; eyes, chest and nostril are finite', () => {
    for (const k of kinds) {
      const f = DRAGON_FIGURES[k], d = f.draw(idle(), 0.016, f.newMem()), a = d.anchors;
      for (const p of [a.hand, a.mouth!, a.chest!, a.eyes!, a.eyeL!, a.eyeR!]) expect(p.every(Number.isFinite), k).toBe(true);
      expect(a.mouth![0] * f.unit, k).toBeGreaterThan(f.hem);
      expect(a.mouth![1], k).toBeGreaterThan(0);
      expect(a.chest![1], k).toBeGreaterThan(0);
      // model z is the dragon's right: the left eye has the smaller z
      expect(a.eyeL![2], k).toBeLessThan(a.eyeR![2]);
      expect(a.hand[1], k).toBeGreaterThanOrEqual(0);
    }
  });

  it('unit: red is 16 px a unit at size 2.5 and follows the exported size; gold is 1.15 of red', () => {
    expect(CONST.RED_DRAGON_SIZE).toBe(2.5);
    expect(DRAGON_FIGURES.red.unit).toBe(16);
    expect(DRAGON_FIGURES.white.unit).toBeCloseTo((16 * CONST.WHITE_DRAGON_SIZE) / CONST.RED_DRAGON_SIZE, 9);
    expect(DRAGON_FIGURES.gold.unit).toBeCloseTo(16 * GOLD_SIZE, 9);
    // the looks' sizes are the server's ratio (one source: they cannot drift)
    expect(LOOKS.white.size).toBeCloseTo(CONST.WHITE_DRAGON_SIZE / CONST.RED_DRAGON_SIZE, 9);
    expect(LOOKS.red.size).toBe(1);
    // `top` is the model's own standing head (the skull's top, horns not counted), per kind: above its back, well under the server's hit height
    for (const k of kinds) {
      const f = DRAGON_FIGURES[k], s = standing(k);
      expect(f.top, k).toBeCloseTo(s.head * f.unit, 9);
      expect(s.head, k).toBeGreaterThan(s.back + 1);
      expect(s.back, k).toBeGreaterThan(1.6);
    }
    expect(DRAGON_FIGURES.red.top).toBeGreaterThan(55);
    expect(DRAGON_FIGURES.red.top).toBeLessThan(0.6 * HITBOX[KIND.RedDragon].h);
    expect(DRAGON_FIGURES.white.top).toBeLessThan(0.6 * HITBOX[KIND.WhiteDragon].h);
    expect(DRAGON_FIGURES.white.outlineScale).toBeCloseTo(0.8, 9);
    expect(DRAGON_FIGURES.gold.outlineScale).toBeCloseTo(1.15, 9);
  });

  it('the rest pose stands on the floor: the withers are the shoulders\' height, and every kind has its own places', () => {
    expect(DRAGON.withers).toBe(placeOf('red', 'shoulders')[1]);
    expect(DRAGON.withers).toBeGreaterThan(1.5);
    expect(DRAGON.withers).toBeLessThan(3);
    expect(defsFor('red')).toBe(defsFor('red'));
    expect(placeOf('white', 'skull')).not.toEqual(placeOf('red', 'skull'));
  });

  it('hands the paint its values: the clock, the breath, the glows, the gaze and each wing\'s fold; a held dragon keeps them', () => {
    const f = DRAGON_FIGURES.red, m = f.newMem(), O = PAINT_OF;
    const d = f.draw(idle(), 0.016, m), w = d.paint!;
    expect(w.length).toBe(12);
    expect(w.every(Number.isFinite)).toBe(true);
    f.draw(idle(), 0.5, m);
    // the figure's own clock runs; at rest the belly's embers and the eyes glow, the mouth does not; the wings lie folded
    expect(w[O.clock]).toBeCloseTo(0.516, 6);
    expect(w[O.belly]).toBeGreaterThan(0.1); expect(w[O.eyes]).toBe(1); expect(w[O.mouth]).toBe(0);
    // (at rest the wings are held `relax` of the way open)
    expect(w[O.foldL]).toBeCloseTo(1 - DRAGON_POSE.relax, 3); expect(w[O.foldR]).toBeCloseTo(1 - DRAGON_POSE.relax, 3);
    // a breath's channel: the mouth glows
    const b = f.newMem(), db = f.draw(idle({ anim: ANIM.Breath, animT: CONST.DRAGON_BREATH_WINDUP + 0.3 }), 0.016, b);
    expect(db.paint![O.mouth]).toBeGreaterThan(0.5);
    expect(db.paint).not.toBe(w);
    // frozen: every value stands, the clock too
    const held = Float32Array.from(w);
    f.draw(idle({ effects: 1 << EFFECT.Frozen }), 0.3, m);
    expect([...w]).toEqual([...held]);
  });

  it('its lights are the paint\'s glows: the chest by the belly, the mouth by the mouth, in the kind\'s own colour, reaching with its size', () => {
    for (const k of kinds) {
      const f = DRAGON_FIGURES[k], m = f.newMem(), O = PAINT_OF;
      const d = f.draw(idle(), 0.016, m);
      expect(d.magic.chest, k).toBe(d.paint![O.belly]);
      expect(d.magic.chest, k).toBeGreaterThan(0.1);
      expect(d.magic.mouth, k).toBe(0);
      expect(d.magic.rgb, k).toEqual(PALETTE[k].fire);
      // 3 tiles per unit of size: 7.5 red, 6 white, 8.625 gold
      expect(d.magic.r, k).toBeCloseTo({ red: 3 * CONST.RED_DRAGON_SIZE, white: 3 * CONST.WHITE_DRAGON_SIZE, gold: 3 * GOLD_SIZE * CONST.RED_DRAGON_SIZE }[k], 9);
      expect(d.magic.r, k).toBeCloseTo({ red: 7.5, white: 6, gold: 8.625 }[k], 9);
      // the ball leaves the mouth: the muzzle is the mouth's point
      expect(d.anchors.muzzle, k).toBe(d.anchors.mouth);
      const b = f.draw(idle({ anim: ANIM.Breath, animT: CONST.DRAGON_BREATH_WINDUP + 0.3 }), 0.016, f.newMem());
      expect(b.magic.mouth, k).toBe(b.paint![O.mouth]);
      expect(b.magic.mouth, k).toBeGreaterThan(0.5);
    }
    // white: cyan to pale blue, never orange
    const w = PALETTE.white.fire;
    expect(w[2]).toBeGreaterThan(w[0]); expect(w[1]).toBeGreaterThan(w[0]);
  });

  it('a dead dragon\'s lights and its own cold go out with its glow', () => {
    const f = DRAGON_FIGURES.white, m = f.newMem(), O = PAINT_OF;
    const d = f.draw(idle(), 0.016, m);
    expect(d.paint![O.alive]).toBe(1);
    for (let i = 0; i < 14; i++) f.draw(idle({ flags: FLAG.DEAD }), 0.05, m);
    expect(d.paint![O.alive]).toBeGreaterThan(0); expect(d.paint![O.alive]).toBeLessThan(1);
    expect(d.magic.chest).toBeLessThan(0.3);
    for (let i = 0; i < 18; i++) f.draw(idle({ flags: FLAG.DEAD }), 0.05, m);
    expect(d.paint![O.alive]).toBe(0);
    expect(d.magic.chest).toBe(0); expect(d.magic.mouth).toBe(0);
  });

  it('held (frozen) keeps its matrices; lift is 0 at rest', () => {
    const f = DRAGON_FIGURES.red, m = f.newMem(), d = f.draw(idle(), 0.016, m), before = Float32Array.from(d.bones!);
    f.draw(idle({ effects: 1 << EFFECT.Frozen, flags: FLAG.AIRBORNE }), 0.016, m);
    expect([...d.bones!]).toEqual([...before]);
    expect(d.lift).toBe(0);
  });
});
