import { describe, expect, it } from 'vitest';
import { ANIM, CONST, EFFECT, FLAG } from '../../generated/defs';
import type { BuiltIn } from '../built';
import { GEAR_SLOT } from '../gear/slots';
import { GEAR_BIT } from '../gear/table';
import { HUMAN_BONES, newHumanPose, placeHuman } from '../human/skeleton';
import { onBone } from '../skin/bones';
import { B, BONES, GEAR_BASE, RIG } from './body';
import { PALADIN_PIECES } from './cloth';
import { PALADIN_FIGURE } from './figure';
import { PALADIN_MOTION, PALADIN_STANCE, PALADIN_STYLE, newPaladinMotion, paladinPose, placeGear, ridePlates, standStance, type PaladinMotion } from './pose';
import { PALADIN_UNIT } from './body';

const placed = (shield: 'kiteShield' | null, o: Partial<Parameters<typeof placeGear>[2]> = {}) => {
  const pose = newHumanPose(), bones = new Float32Array(BONES * 16);
  standStance(pose, shield !== null);
  placeHuman(RIG, pose, bones);
  const show = placeGear(RIG, bones, { blade: 'knightSword', shield, onBack: false, ...o });
  return { pose, bones, show };
};
/** Where the bone's pivot is in the placed pose (its bind place carried by its matrix; a matrix's own translation is not a place). */
const joint = (bones: Float32Array, n: string): number[] => { const at = RIG.bs.at, i = B[n] * 3; return onBone(bones, B[n], [at[i], at[i + 1], at[i + 2]], [0, 0, 0]); };

describe('the Paladin\'s stance and gear places', () => {
  it('the stance is whole: every bone matrix is finite, with the shield and without', () => {
    for (const shield of ['kiteShield', null] as const) expect(placed(shield).bones.every(Number.isFinite)).toBe(true);
  });

  it('the weight is on the right leg, the left foot forward of it', () => {
    const { bones } = placed('kiteShield');
    // model frame: x front, z right
    expect(joint(bones, 'toeL')[0]).toBeGreaterThan(joint(bones, 'toeR')[0] + 0.05);
  });

  it('a free left arm hangs lower than one that carries the shield (which hangs low itself)', () => {
    expect(joint(placed(null).bones, 'handL')[1]).toBeLessThan(joint(placed('kiteShield').bones, 'handL')[1]);
  });

  it('the show mask is the blade, its scabbard and the shield when held', () => {
    expect(placed('kiteShield').show).toBe(GEAR_BIT.knightSword | GEAR_BIT.scabbard | GEAR_BIT.kiteShield);
    expect(placed(null, { blade: 'rustySword' }).show).toBe(GEAR_BIT.rustySword | GEAR_BIT.scabbard);
  });

  it('an unused slot rides the hips or the chest, every gear slot is finite and a proper transform', () => {
    const { bones } = placed('kiteShield', { onBack: true });
    for (let s = 0; s < 10; s++) {
      const m = bones.subarray((GEAR_BASE + s) * 16, (GEAR_BASE + s) * 16 + 16);
      expect(Array.from(m).every(Number.isFinite), `slot ${s}`).toBe(true);
      expect(m[15], `slot ${s}`).toBe(1);
    }
    expect(Array.from(bones.subarray((GEAR_BASE + GEAR_SLOT.arrow) * 16, (GEAR_BASE + GEAR_SLOT.arrow) * 16 + 16))).toEqual(Array.from(bones.subarray(B.hips * 16, B.hips * 16 + 16)));
  });

  it('the stance table is the one place of the numbers the stance task tunes', () => {
    expect(Object.keys(PALADIN_STANCE)).toEqual(['hips', 'spine', 'head', 'footL', 'footR', 'armShield', 'armFree', 'armR', 'plates', 'hand', 'sheath', 'shield', 'slung']);
  });
});

// ---------------------------------------------------------------- motion
const U = CONST.TILE / PALADIN_UNIT;
const ent = (o: Partial<BuiltIn> = {}): BuiltIn => ({ anim: ANIM.Idle, animT: 0, effects: 0, flags: 0, aim: 0, look: null, x: 5, z: 5, ...o });
const bit = (e: number): number => 1 << e;
/** The turn between two bones' matrices (rad): the angle of Ra^T Rb. */
function turnBetween(a: Float32Array, ao: number, b: Float32Array, bo: number): number {
  let tr = 0;
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) tr += a[ao + c * 4 + r] * b[bo + c * 4 + r];
  return Math.acos(Math.max(-1, Math.min(1, (tr - 1) / 2)));
}
/** The turn of own bone `k` off its parent, as a 3x3 (column-major), into `o`. */
function local(b: Float32Array, k: number, o: Float64Array): void {
  const p = RIG.bs.parent[k] * 16, q = k * 16;
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) o[c * 3 + r] = b[p + r * 4] * b[q + c * 4] + b[p + r * 4 + 1] * b[q + c * 4 + 1] + b[p + r * 4 + 2] * b[q + c * 4 + 2];
}
/** Every angle the shared motion writes (the trunk, the head, the arms, the feet's yaw, pitch and toe) and the own bones' local turns: what must not snap. */
function snapshot(w: Run): number[] {
  const p = w.m.pose, o = [...p.hips.slice(3), ...p.spine, ...p.head, ...p.arm, p.foot[3], p.foot[4], p.foot[5], p.foot[9], p.foot[10], p.foot[11]], t = new Float64Array(9);
  for (let k = HUMAN_BONES.length; k < GEAR_BASE; k++) { local(w.b, k, t); o.push(...t); }
  return o;
}
/** The most any angle of `a` and `b` (two `snapshot`s) differs: the first block by value, the own bones' by the turn between the two matrices (`own` false: the trunk, head and arms only). */
function snap(a: number[], b: number[], own = true): number {
  const n = a.length - (GEAR_BASE - HUMAN_BONES.length) * 9;
  let most = 0;
  for (let i = 0; i < (own ? n : 29); i++) most = Math.max(most, Math.abs(a[i] - b[i]));
  for (let k = 0; own && k < GEAR_BASE - HUMAN_BONES.length; k++) {
    let tr = 0;
    for (let i = 0; i < 9; i++) tr += a[n + k * 9 + i] * b[n + k * 9 + i];
    most = Math.max(most, Math.acos(Math.max(-1, Math.min(1, (tr - 1) / 2))));
  }
  return most;
}
const finite = (m: PaladinMotion, b: Float32Array): boolean => b.every(Number.isFinite) && [...m.plume, ...m.cloth.map((c) => c.pos)].every((l) => l.every(Number.isFinite));
interface Run { m: PaladinMotion; s: BuiltIn; b: Float32Array }
const run = (s: BuiltIn = ent()): Run => ({ m: newPaladinMotion(), s, b: new Float32Array(BONES * 16) });
/** One frame; `v` units/s along the world's x. */
const frame = (w: Run, dt: number, v = 0) => { w.s.x += (v * dt) / U; return paladinPose(w.s, dt, w.m, true, w.b); };

describe('paladinPose', () => {
  const rows: [string, Partial<BuiltIn>, number][] = [
    ['stand', {}, 0], ['walk', { anim: ANIM.Move }, 7], ['entangled', { effects: bit(EFFECT.Entangled) }, 0], ['sleep', { effects: bit(EFFECT.Sleep) }, 0],
    ['hurt from the front', { flags: FLAG.HURT, hurtDir: Math.PI }, 0], ['hurt from the left', { flags: FLAG.HURT, hurtDir: Math.PI / 2 }, 0],
    ['frozen', { effects: bit(EFFECT.Frozen) }, 0], ['petrified', { effects: bit(EFFECT.Petrified) }, 0],
  ];
  for (const fps of [60, 30]) for (const [name, o, v] of rows) {
    it(`${name} at ${fps} fps for 3 s: no joint snaps, nothing is NaN`, () => {
      const hit = !!o.flags, held = !!(o.effects && o.effects & (bit(EFFECT.Frozen) | bit(EFFECT.Petrified)));
      // a held row walks first and is held mid-stride; a blow comes after 0.4 s and is told for 3 frames
      const w = run(ent(hit || held ? { anim: held ? ANIM.Move : ANIM.Idle } : o)), dt = 1 / fps;
      let last: number[] | null = null, most = 0;
      for (let i = 0; i < Math.round(3 * fps); i++) {
        if (held && i === fps) w.s.effects = o.effects!;
        if (hit) { w.s.flags = i >= Math.round(0.4 * fps) && i < Math.round(0.4 * fps) + 3 ? FLAG.HURT : 0; w.s.hurtDir = o.hurtDir; }
        frame(w, dt, held ? (i < fps ? 7 : 0) : v);
        expect(finite(w.m, w.b)).toBe(true);
        const now = snapshot(w);
        if (last) most = Math.max(most, snap(last, now));
        last = now;
      }
      // (the plates ride the thighs and the knees, and a thigh pushes its cloth, as fast as the legs go: at 30 fps a step turns a thigh by 0.5 rad)
      expect(most).toBeLessThan(fps === 60 ? 0.25 : 0.4);
    });
  }

  it('a frame of no time and a long frame leave every bone finite', () => {
    const w = run(ent({ anim: ANIM.Move }));
    for (const dt of [1 / 60, 0, 0.5, 1 / 60, 0, 1 / 30]) { frame(w, dt, 7); expect(finite(w.m, w.b)).toBe(true); }
  });

  it('the pauldron turns by half the upper arm\'s raise, the knee guard by half the knee\'s bend, the same way', () => {
    const stance = newHumanPose(), pose = newHumanPose(), bones = new Float32Array(BONES * 16), still = new Float32Array(BONES * 16);
    standStance(stance, true); standStance(pose, true);
    ridePlates(pose, stance, [0, 0], [0, 0]);
    placeHuman(RIG, pose, still);
    pose.arm[0] += 1; pose.arm[7] += 1;
    ridePlates(pose, stance, [0, 0], [0.8, 0.4]);
    placeHuman(RIG, pose, bones);
    for (const [paul, up] of [[B.pauldronL, B.upperArmL], [B.pauldronR, B.upperArmR]] as const) {
      expect(turnBetween(still, paul * 16, bones, paul * 16)).toBeCloseTo(0.5, 3);
      // the arm's own turn from the stance is the whole raise, the plate's the same way (its axis is the arm's)
      expect(turnBetween(still, up * 16, bones, up * 16)).toBeCloseTo(1, 2);
    }
    expect(turnBetween(still, B.kneeL * 16, bones, B.kneeL * 16)).toBeCloseTo(0.4, 3);
    expect(turnBetween(still, B.kneeR * 16, bones, B.kneeR * 16)).toBeCloseTo(0.2, 3);
    // same way: a plate turned on top of the arm's raise adds up (the upper arm's turn is the plate's and the arm's own, about one axis)
    const p2 = newHumanPose(), b2 = new Float32Array(BONES * 16);
    standStance(p2, true); p2.arm[0] += 1; ridePlates(p2, stance, [0, 0], [0, 0]); placeHuman(RIG, p2, b2);
    const chestUp = turnBetween(still, B.upperArmL * 16, b2, B.upperArmL * 16), chestPaul = turnBetween(still, B.pauldronL * 16, b2, B.pauldronL * 16);
    expect(chestPaul / chestUp).toBeCloseTo(PALADIN_MOTION.plates.pauldron, 2);
  });

  // (the tabard and rear panels' rule, no particle inside a thigh and each on its side of it, is `cloth.test.ts`: the solver runs in `draw`)
  it('walking, the thighs swing forward and back of the hips, so the cloth has legs to keep out of', () => {
    const w = run(ent({ anim: ANIM.Move }));
    let raised = 0, back = 0;
    for (let i = 0; i < 240; i++) { frame(w, 1 / 60, 7); raised = Math.max(raised, w.m.thigh[0], w.m.thigh[1]); back = Math.min(back, w.m.thigh[0], w.m.thigh[1]); }
    expect(raised).toBeGreaterThan(0.3);
    expect(back).toBeLessThan(-0.15);
  });

  it('walking east and aiming north, the chest turns from the hips by at most the style\'s twist', () => {
    const w = run(ent({ anim: ANIM.Move, aim: -Math.PI / 2 }));
    for (let i = 0; i < 120; i++) frame(w, 1 / 60, 7);
    expect(Math.abs(w.m.human.out.twist)).toBeLessThanOrEqual(PALADIN_STYLE.twist + 1e-6);
    expect(Math.abs(w.m.human.out.twist)).toBeGreaterThan(0.1);
  });

  for (const e of [EFFECT.Frozen, EFFECT.Petrified]) {
    it(`${e === EFFECT.Frozen ? 'Frozen' : 'Petrified'} holds every bone bit for bit, and the next free frame moves less than 0.05 rad`, () => {
      const w = run(ent({ anim: ANIM.Move }));
      for (let i = 0; i < 100; i++) frame(w, 1 / 60, 7);
      w.s.effects = bit(e);
      frame(w, 1 / 60, 7);
      const held = Float32Array.from(w.b), was = snapshot(w);
      for (let i = 0; i < 60; i++) { frame(w, 1 / 60, 7); expect(Array.from(w.b)).toEqual(Array.from(held)); }
      w.s.effects = 0;
      frame(w, 1 / 60, 0);
      // (the trunk, the head and the arms: the feet, the plates and the cloth ride the legs, which walk on as soon as they are free)
      const most = snap(was, snapshot(w), false);
      expect(most).toBeLessThan(0.05);
      // the plates and the cloth too: the first free frame turns each own bone by under 0.2 rad (measured 0.17: the legs walk on at once)
      expect(snap(was, snapshot(w))).toBeLessThan(0.2);
    });
  }

  it('a blow from the front or the left raises the shield against a no-blow baseline, from the right or from behind it does not', () => {
    const shieldY = (dir: number | null): number => {
      const w = run(ent());
      for (let i = 0; i < 30; i++) frame(w, 1 / 60);
      if (dir !== null) { w.s.flags = FLAG.HURT; w.s.hurtDir = dir; }
      for (let i = 0; i < 6; i++) { frame(w, 1 / 60); w.s.flags = 0; }
      placeGear(RIG, w.b, { blade: 'knightSword', shield: 'kiteShield', onBack: false });
      return w.b[(GEAR_BASE + GEAR_SLOT.shield) * 16 + 13];
    };
    const base = shieldY(null);
    // (measured against the baseline: front +0.19, left +0.24, right -0.05, behind +0.06, the last from the trunk's own give)
    expect(shieldY(Math.PI)).toBeGreaterThan(base + 0.15);
    expect(shieldY(Math.PI / 2)).toBeGreaterThan(base + 0.15);
    expect(shieldY(-Math.PI / 2)).toBeLessThan(base + 0.01);
    expect(shieldY(0)).toBeLessThan(base + 0.1);
  });

  it('a second blow from behind while the brace of the first is up turns the trunk and shield over without a jump', () => {
    const w = run(ent());
    for (let i = 0; i < 30; i++) frame(w, 1 / 60);
    w.s.flags = FLAG.HURT; w.s.hurtDir = Math.PI;
    for (let i = 0; i < 12; i++) { frame(w, 1 / 60); w.s.flags = 0; }
    expect(w.m.brace).toBeGreaterThan(0.1);
    w.s.flags = FLAG.HURT; w.s.hurtDir = 0;
    // the trunk (hips' turns, spine) and the shield arm's elbow less the shared jolt's own 0.2 of it (which the shared motion restarts at a second blow)
    const trunk = (): number[] => [...w.m.pose.hips.slice(3), ...w.m.pose.spine.slice(0, 6), w.m.pose.arm[3] - 0.2 * w.m.human.out.hurt];
    let last = trunk(), most = 0;
    for (let i = 0; i < 90; i++) {
      frame(w, 1 / 60); w.s.flags = 0;
      const now = trunk();
      most = Math.max(most, ...now.map((v, j) => Math.abs(v - last[j])));
      last = now;
    }
    expect(most).toBeLessThan(0.1);
  });

  it('first sight in walk is the walk at full weight, not a blend from standing, with no brace and the cloth settled', () => {
    const w = run(ent({ anim: ANIM.Move }));
    const mv = frame(w, 1 / 60, 7);
    expect(mv.gait).toBeGreaterThan(0.9);
    expect(mv.row).toBe('walk');
    expect(w.m.gait).toBe(mv.gait);
    expect(w.m.brace).toBe(0);
    // (the solver runs in `draw`: its first frame settles the cloth, the pieces' state is whole and untouched before it)
    const m = PALADIN_FIGURE.newMem();
    PALADIN_FIGURE.draw(ent({ anim: ANIM.Move }), 1 / 60, m);
    const cloth = (m as { motion: PaladinMotion }).motion.cloth;
    expect(cloth.length).toBe(PALADIN_PIECES.length);
    // A settle in a mid-stride pose may lay a rear panel on the back-swung thigh (a link up to 15 % long); it clears within a second, so the 10 % bound holds after 0.5 s of walking.
    PALADIN_PIECES.forEach((p, k) => {
      expect(cloth[k].started, p.name).toBe(true);
      for (let i = 0; i < p.cols * p.rows * 3; i++) expect(Number.isFinite(cloth[k].pos[i])).toBe(true);
    });
    for (let i = 0; i < 30; i++) PALADIN_FIGURE.draw(ent({ anim: ANIM.Move }), 1 / 60, m);
    PALADIN_PIECES.forEach((p, k) => {
      // settled: no link of the piece is stretched by more than 10 % (gathering is cloth, not failure; measured 5.2 % on the tabard's links over the legs)
      for (let l = 0; l < p.linkRest.length; l++) {
        if (p.linkBend[l]) continue;
        const a = p.links[l * 2] * 3, b = p.links[l * 2 + 1] * 3, s = cloth[k].pos;
        expect(Math.hypot(s[a] - s[b], s[a + 1] - s[b + 1], s[a + 2] - s[b + 2]) / p.linkRest[l] - 1, `${p.name} link ${l}`).toBeLessThan(0.1);
      }
    });
  });

  it('a frame with dt NaN or negative changes nothing and leaves everything finite', () => {
    const w = run(ent({ anim: ANIM.Move }));
    for (let i = 0; i < 20; i++) frame(w, 1 / 60, 7);
    w.s.flags = FLAG.HURT; w.s.hurtDir = Math.PI;
    frame(w, 1 / 60, 7); w.s.flags = 0;
    for (const dt of [NaN, -1]) {
      const before = Array.from(w.b), brace = w.m.brace;
      paladinPose(w.s, dt, w.m, true, w.b);
      expect(finite(w.m, w.b)).toBe(true);
      expect(Array.from(w.b)).toEqual(before);
      expect(w.m.brace).toBe(brace);
    }
    frame(w, 1 / 60, 7);
    expect(finite(w.m, w.b) && Number.isFinite(w.m.brace)).toBe(true);
  });

  it('a long frame lets go of the brace', () => {
    const w = run(ent());
    for (let i = 0; i < 10; i++) frame(w, 1 / 60);
    w.s.flags = FLAG.HURT; w.s.hurtDir = Math.PI;
    for (let i = 0; i < 6; i++) { frame(w, 1 / 60); w.s.flags = 0; }
    expect(w.m.brace).toBeGreaterThan(0);
    frame(w, 0.5);
    expect(w.m.brace).toBe(0);
  });

  it('standStance writes the whole of pose.extra: a draw first leaves nothing stale in a fresh stance', () => {
    const table = (p: ReturnType<typeof newHumanPose>): number[] => {
      const o = new Float64Array(9), all: number[] = [];
      for (let k = HUMAN_BONES.length; k < GEAR_BASE; k++) { p.extra(k, o); all.push(...o); }
      return all;
    };
    const fresh = newHumanPose(); standStance(fresh, true);
    const before = table(fresh);
    const w = run(ent({ anim: ANIM.Move }));
    for (let i = 0; i < 40; i++) frame(w, 1 / 60, 7);
    const later = newHumanPose(); standStance(later, true);
    expect(table(later)).toEqual(before);
    // the entries the stance does not turn are the identity, not the last draw's
    const o = new Float64Array(9);
    for (const k of [B.kneeL, B.kneeR, B.pauldronL, B.rear00, B.rear13, B.plume00]) {
      later.extra(k, o);
      expect(Array.from(o), `bone ${k}`).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    }
  });

  it('allocates nothing: the memory\'s arrays keep their identity', () => {
    const all = (m: PaladinMotion) => [m.pose, m.pose.arm, m.thigh, m.knee, ...m.cloth, ...m.cloth.map((c) => c.pos), ...m.cloth.map((c) => c.prev), ...m.plume, ...m.plumeV];
    const w = run(ent({ anim: ANIM.Move })), keep = all(w.m);
    for (let i = 0; i < 30; i++) frame(w, 1 / 60, 7);
    expect(all(w.m).every((a, i) => a === keep[i])).toBe(true);
  });
});
