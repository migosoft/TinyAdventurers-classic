import { describe, expect, it } from 'vitest';
import { ANIM, CONST, EFFECT, FLAG, MOVE_MODE } from '../../generated/defs';
import type { BuiltIn } from '../built';
import { onBone } from '../skin/bones';
import { HUMAN_MOTION, freeLegs, humanMotion, newHumanMem, type HumanMem } from './motion';
import { HUMAN_BONES, humanRig, newHumanPose, placeHuman, restHuman, type HumanPose, type Proportions } from './skeleton';
import type { HumanStyle } from './style';

const PROPS: Proportions = { crown: 1.8, hip: 1, hipWidth: 0.2, spine: 0.17, chest: 0.22, neck: 0.09, head: 0.2, shoulderWidth: 0.4, upperArm: 0.29, foreArm: 0.25, hand: 0.2, thigh: 0.46, shin: 0.43, ankle: 0.07, foot: 0.25 };
const RIG = humanRig(PROPS, []), B = RIG.B, PX = 10, U = CONST.TILE / PX;
const STYLE: HumanStyle = { stride: 3.2, track: 0.1, bounce: 0.03, sway: 0.05, upright: 0.4, shiftEvery: [1, 2], settle: 2, twist: 0.8, toes: 0.8, breath: 0.02, armSwing: 0.5 };
/** A test stance: the bind pose, the knees a little bent, the left foot ahead. */
function stanceOf(): HumanPose {
  const p = restHuman(RIG, newHumanPose());
  p.hips[1] = -0.05; p.foot[2] += 0.12; p.foot[8] -= 0.08; p.arm[0] = -0.3; p.arm[7] = -0.3;
  return p;
}
const STANCE = stanceOf();
const ent = (o: Partial<BuiltIn> = {}): BuiltIn => ({ anim: ANIM.Idle, animT: 0, effects: 0, flags: 0, aim: 0, look: null, x: 5, z: 5, ...o });
const bit = (e: number): number => 1 << e;

interface Sim { m: HumanMem; pose: HumanPose; bones: Float32Array; s: BuiltIn }
const sim = (o: Partial<BuiltIn> = {}): Sim => ({ m: newHumanMem(PX), pose: newHumanPose(), bones: new Float32Array(RIG.n * 16), s: ent(o) });
const step = (w: Sim, dt: number) => humanMotion(w.s, dt, w.m, STYLE, RIG, STANCE, w.pose);
/** The ball of foot `k` in the world (builder units), read off the placed bones. */
function ball(w: Sim, k: number): [number, number, number] {
  placeHuman(RIG, w.pose, w.bones);
  const toe = k ? B.toeR : B.toeL, at = RIG.bs.at, p = onBone(w.bones, toe, [at[toe * 3], at[toe * 3 + 1], at[toe * 3 + 2]], [0, 0, 0]);
  const c = Math.cos(w.m.face), sn = Math.sin(w.m.face);
  return [w.s.x * U + c * p[0] - sn * p[2], p[1], w.s.z * U + sn * p[0] + c * p[2]];
}
/** Every angle of a pose (the trunk, the head, the arms, the feet's yaw, pitch and toes), and the feet's points. */
const angles = (p: HumanPose): number[] => [...p.hips.slice(3), ...p.spine, ...p.head, ...p.arm, p.foot[3], p.foot[4], p.foot[5], p.foot[9], p.foot[10], p.foot[11]];
const all = (p: HumanPose): number[] => [...p.hips, ...p.spine, ...p.head, ...p.arm, ...p.foot, ...p.kneeOut];
const finite = (p: HumanPose): boolean => all(p).every(Number.isFinite);
/** Runs `w` for `secs` at `fps`, moving it `v` units/s along `way` (world rad); `each` sees every frame. */
function run(w: Sim, secs: number, fps: number, v = 0, way = 0, each?: (i: number) => void): void {
  const dt = 1 / fps;
  for (let i = 0; i < Math.round(secs * fps); i++) {
    w.s.x += (Math.cos(way) * v * dt) / U; w.s.z += (Math.sin(way) * v * dt) / U;
    step(w, dt);
    each?.(i);
  }
}
/** The largest change of any angle between two frames over a run. */
function wildest(w: Sim, secs: number, fps: number, v = 0, way = 0, before?: (i: number) => void): number {
  let last: number[] | null = null, most = 0, which = -1;
  run(w, secs, fps, v, way, (i) => {
    before?.(i);
    const now = angles(w.pose);
    expect(finite(w.pose)).toBe(true);
    if (last) for (let k = 0; k < now.length; k++) if (Math.abs(now[k] - last[k]) > most) { most = Math.abs(now[k] - last[k]); which = k; }
    last = now;
  });
  if (most >= 0.35) console.log(`angle ${which} of [hips 0-2, spine 3-11, head 12-14, arm 15-28, footL 29-31, footR 32-34] turned ${most}`);
  return most;
}

describe('humanMotion', () => {
  it('first sight standing is the stance itself, facing the aim', () => {
    const w = sim({ aim: 1.1 }), r = step(w, 1 / 60);
    expect(r.row).toBe('stand');
    expect(r.face).toBeCloseTo(1.1, 12);
    expect(r.twist).toBeCloseTo(0, 12);
    for (let i = 0; i < 12; i++) expect(w.pose.foot[i]).toBeCloseTo(STANCE.foot[i], 9);
    expect(w.pose.hips[1]).toBeCloseTo(STANCE.hips[1], 2);
  });

  for (const fps of [60, 30]) {
    it(`no joint snaps at ${fps} fps: standing, going, entangled, asleep, hit`, () => {
      expect(wildest(sim(), 3, fps)).toBeLessThan(0.35);
      expect(wildest(sim(), 3, fps, 5, 0)).toBeLessThan(0.35);
      // setting off, stopping and going on
      const stops = sim();
      expect(wildest(stops, 1, fps, 5, 0)).toBeLessThan(0.35);
      expect(wildest(stops, 1, fps)).toBeLessThan(0.35);
      expect(wildest(stops, 1, fps, 5, 2)).toBeLessThan(0.35);
      // the rows that come over a standing figure
      for (const e of [EFFECT.Entangled, EFFECT.Sleep]) { const w = sim(); run(w, 0.5, fps); w.s.effects = bit(e); expect(wildest(w, 3, fps)).toBeLessThan(0.35); }
      const hit = sim();
      run(hit, 0.5, fps);
      expect(wildest(hit, 1.5, fps, 0, 0, (i) => { hit.s.flags = i % 30 < 6 ? FLAG.HURT : 0; hit.s.hurtDir = i; })).toBeLessThan(0.35);
    });
  }

  it('going at 50 px/s, a foot that is down stays where it was set', () => {
    for (const fps of [60, 30]) for (const [way, aim] of [[0, 0], [0, Math.PI / 2], [1, -2.5]]) {
      const w = sim({ aim }), last = [null, null] as ([number, number, number] | null)[], set = [NaN, NaN];
      let most = 0, steps = 0, air = 0;
      run(w, 3, fps, 5, way, (i) => {
        if (!w.m.down[0] && !w.m.down[1]) air++;
        for (let k = 0; k < 2; k++) {
          const at = ball(w, k), same = w.m.down[k] && w.m.plant[k * 4] === set[k];
          if (same && last[k] && i > 5) most = Math.max(most, Math.hypot(at[0] - last[k]![0], at[1] - last[k]![1], at[2] - last[k]![2]));
          if (w.m.down[k] && !same) steps++;
          last[k] = at; set[k] = w.m.down[k] ? w.m.plant[k * 4] : NaN;
        }
      });
      expect(most, `${fps} fps, way ${way}, aim ${aim}`).toBeLessThan(0.02);
      // it runs: steps were taken, and between them both feet are in the air
      expect(steps).toBeGreaterThan(8);
      expect(air).toBeGreaterThan(0);
    }
  });

  it('going east while it aims north: the legs head between, the trunk turns to the aim by the style\'s twist at most, the hips do not', () => {
    const w = sim({ aim: -Math.PI / 2 });
    let hips = 0, n = 0;
    run(w, 2, 60, 5, 0, (i) => { if (i > 60) { hips += w.pose.hips[3]; n++; } });
    const r = step(w, 0);
    expect(Math.abs(r.twist)).toBeLessThanOrEqual(STYLE.twist + 1e-9);
    expect(Math.abs(r.twist)).toBeGreaterThan(STYLE.twist * 0.9);
    // the legs' heading is the twist short of the aim, on the side it goes to
    expect(r.face).toBeCloseTo(-Math.PI / 2 + STYLE.twist, 1);
    // the hips only turn with the stride, about the legs' heading
    expect(Math.abs(hips / n)).toBeLessThan(0.03);
    expect(Math.abs(w.pose.hips[3])).toBeLessThanOrEqual(HUMAN_MOTION.hipYaw + 1e-9);
  });

  it('backing off from what it aims at, the legs head the other way', () => {
    const w = sim({ aim: 0 });
    run(w, 1.5, 60, 5, Math.PI);
    expect(Math.abs(step(w, 0).face)).toBeLessThan(0.1);
  });

  it('first seen on its way it is going at once', () => {
    const w = sim({ anim: ANIM.Move, aim: 0.4 }), r = step(w, 1 / 60);
    expect(r.row).toBe('walk');
    expect(r.gait).toBe(1);
    expect(w.m.down[0] + w.m.down[1]).toBeLessThan(2);
    expect(finite(w.pose)).toBe(true);
  });

  it('Frozen and Petrified hold every value, and it goes on without a jump', () => {
    for (const e of [EFFECT.Frozen, EFFECT.Petrified]) {
      const w = sim();
      run(w, 0.8, 60, 5, 0.3);
      const clocks = (): string => JSON.stringify([w.m.t, w.m.phase, w.m.plant, w.m.swing, w.m.down, w.m.face, w.m.aim, w.m.gait, w.m.shift]);
      const held = all(w.pose), mem = clocks();
      w.s.effects = bit(e);
      for (let i = 0; i < 20; i++) { w.s.aim += 0.2; expect(step(w, 1 / 60).held).toBe(true); }
      expect(all(w.pose)).toEqual(held);
      expect(clocks()).toBe(mem);
      w.s.effects = 0; w.s.aim -= 4;
      // frozen mid-stride, it then stands (and eases out of the stride) or runs on: no faster than a stride's own frame
      const free = 0.15;
      if (e === EFFECT.Petrified) { w.s.x += (5 / 60 / U) * Math.cos(0.3); w.s.z += (5 / 60 / U) * Math.sin(0.3); }
      expect(step(w, 1 / 60).held).toBe(false);
      const now = angles(w.pose), was = angles({ ...w.pose, hips: Float64Array.from(held.slice(0, 6)), spine: Float64Array.from(held.slice(6, 15)), head: Float64Array.from(held.slice(15, 18)), arm: Float64Array.from(held.slice(18, 32)), foot: Float64Array.from(held.slice(32, 44)) });
      for (let k = 0; k < now.length; k++) expect(Math.abs(now[k] - was[k]), `angle ${k}`).toBeLessThan(free);
    }
  });

  it('a frame of no time and a long frame leave no NaN and no stretched leg', () => {
    const w = sim();
    run(w, 0.5, 60, 5, 0);
    for (const dt of [0, 0.5, NaN, 0, 1 / 60]) {
      w.s.x += 3; w.s.aim += 2;
      step(w, dt);
      expect(finite(w.pose)).toBe(true);
      for (let k = 0; k < 2; k++) expect(Math.hypot(w.pose.foot[k * 6], w.pose.foot[k * 6 + 2])).toBeLessThan(1.2);
    }
  });

  it('a leap is no run: moved six tiles in one frame, or pushed while frozen, it stands where it lands', () => {
    const w = sim();
    run(w, 0.3, 60);
    w.s.x += 6;
    expect(step(w, 1 / 60).row).toBe('stand');
    expect(w.m.down[0] + w.m.down[1]).toBe(2);
    w.s.effects = bit(EFFECT.Frozen);
    for (let i = 0; i < 5; i++) { w.s.x += 0.5; step(w, 1 / 60); }
    w.s.effects = 0;
    const r = step(w, 1 / 60);
    expect(r.row).toBe('stand');
    expect(r.speed).toBeLessThan(0.1);
  });

  it('a blow throws the trunk the way it travelled: one from the east leans it west', () => {
    const head = (w: Sim): [number, number, number] => { placeHuman(RIG, w.pose, w.bones); const at = RIG.bs.at, i = B.head * 3; const p = onBone(w.bones, B.head, [at[i], at[i + 1], at[i + 2]], [0, 0, 0]); const c = Math.cos(w.m.face), s = Math.sin(w.m.face); return [c * p[0] - s * p[2], p[1], s * p[0] + c * p[2]]; };
    for (const aim of [0, 1.3, -2]) {
      const w = sim({ aim });
      run(w, 0.3, 60);
      const before = head(w);
      w.s.flags = FLAG.HURT; w.s.hurtDir = Math.PI;   // it travels west
      let r = step(w, 1 / 60);
      for (let i = 0; i < 5; i++) r = step(w, 1 / 60);
      const after = head(w);
      expect(r.hurt).toBeGreaterThan(0.5);
      expect(after[0] - before[0]).toBeLessThan(-0.03);
      expect(Math.abs(after[2] - before[2])).toBeLessThan(0.02);
      // and it is over
      w.s.flags = 0;
      run(w, 0.6, 60);
      expect(step(w, 0).hurt).toBe(0);
    }
    // a blow without a direction is not told by a jolt
    const w = sim();
    run(w, 0.3, 60);
    w.s.flags = FLAG.HURT; w.s.hurtDir = null;
    expect(step(w, 1 / 60).hurt).toBe(0);
  });

  it('standing, an aim that wanders moves the trunk and no foot; a turn past the twist takes steps to it', () => {
    const w = sim();
    run(w, 0.3, 60);
    const plant = Float64Array.from(w.m.plant);
    for (let i = 0; i < 120; i++) { w.s.aim = 0.4 * Math.sin(i / 9); step(w, 1 / 60); expect(w.m.down[0] + w.m.down[1]).toBe(2); }
    expect(Array.from(w.m.plant)).toEqual(Array.from(plant));
    w.s.aim = 2.6;
    let lifted = 0;
    run(w, 2, 60, 0, 0, () => { if (!w.m.down[0] || !w.m.down[1]) lifted++; });
    expect(lifted).toBeGreaterThan(0);
    const r = step(w, 0);
    expect(Math.abs(r.twist)).toBeLessThanOrEqual(STYLE.twist * HUMAN_MOTION.standTwist + 1e-3);
    // both feet are down again, near their places of the stance
    expect(w.m.down[0] + w.m.down[1]).toBe(2);
    for (let k = 0; k < 2; k++) expect(Math.hypot(w.pose.foot[k * 6] - STANCE.foot[k * 6], w.pose.foot[k * 6 + 2] - STANCE.foot[k * 6 + 2])).toBeLessThan(HUMAN_MOTION.shuffle.far + 0.01);
  });

  it('stopping, it steps back into its stance', () => {
    const w = sim();
    run(w, 1, 60, 5, 0.7);
    run(w, 1.5, 60);
    expect(step(w, 0).row).toBe('stand');
    expect(w.m.gait).toBeLessThan(0.01);
    expect(w.m.down[0] + w.m.down[1]).toBe(2);
    for (let k = 0; k < 2; k++) expect(Math.hypot(w.pose.foot[k * 6] - STANCE.foot[k * 6], w.pose.foot[k * 6 + 2] - STANCE.foot[k * 6 + 2])).toBeLessThan(HUMAN_MOTION.shuffle.far + 0.01);
  });

  it('Entangled holds the feet where they are; asleep the head hangs', () => {
    const w = sim();
    run(w, 0.3, 60);
    w.s.effects = bit(EFFECT.Entangled); w.s.aim = 3;
    const plant = Float64Array.from(w.m.plant);
    run(w, 1, 60);
    expect(step(w, 0).row).toBe('entangled');
    expect(Array.from(w.m.plant)).toEqual(Array.from(plant));
    const z = sim({ effects: bit(EFFECT.Sleep) });
    expect(step(z, 1 / 60).row).toBe('sleep');
    expect(z.pose.head[1]).toBeGreaterThan(0.4);
  });

  it('allocates nothing: the result and the pose\'s arrays are the memory\'s and the caller\'s own', () => {
    const w = sim(), kept = [w.pose.hips, w.pose.spine, w.pose.head, w.pose.arm, w.pose.foot, w.m.plant, w.m.down], r = step(w, 1 / 60);
    run(w, 0.5, 60, 5, 0);
    expect(step(w, 1 / 60)).toBe(r);
    expect([w.pose.hips, w.pose.spine, w.pose.head, w.pose.arm, w.pose.foot, w.m.plant, w.m.down].map((x, i) => x === kept[i])).toEqual(kept.map(() => true));
  });

  it('the anim\'s clock runs on between two snapshots, a quarter second at most', () => {
    const w = sim({ anim: ANIM.Shoot, animT: 0.1 });
    step(w, 1 / 60);
    expect(step(w, 0.05).clock).toBeCloseTo(0.15, 9);
    for (let i = 0; i < 30; i++) step(w, 0.05);
    expect(step(w, 0.05).clock).toBeCloseTo(0.1 + HUMAN_MOTION.seen, 9);
    w.s.animT = 0.2;
    expect(step(w, 0.05).clock).toBeCloseTo(0.2, 9);
  });
});

describe('humanMotion off its feet (#486 stage 4)', () => {
  /** What the snapshot says in each row; `v`: units/s it travels. */
  const ROWS: Record<string, { o: Partial<BuiltIn>; v: number }> = {
    wade: { o: { depth: 0.6 }, v: 4 }, swim: { o: { mode: MOVE_MODE.Swim, swim: 1, depth: 0.8 }, v: 4 }, tread: { o: { mode: MOVE_MODE.Swim, swim: 1, depth: 0.8 }, v: 0 },
    dive: { o: { mode: MOVE_MODE.Under, swim: 1, depth: 1.3 }, v: 4 }, drown: { o: { mode: MOVE_MODE.Ground, swim: 0.5, depth: 1 }, v: 0 },
    fall: { o: { falling: true }, v: 0 }, lying: { o: { fallen: true }, v: 0 },
  };
  /** Bone `name`'s pivot in the model's frame (builder units; y up), read off the placed bones. */
  const at = (w: Sim, name: string): [number, number, number] => {
    placeHuman(RIG, w.pose, w.bones);
    const b = B[name], a = RIG.bs.at;
    return onBone(w.bones, b, [a[b * 3], a[b * 3 + 1], a[b * 3 + 2]], [0, 0, 0]);
  };
  const legs = (p: HumanPose): number[] => [...p.leg];

  for (const fps of [60, 30]) {
    it(`no joint snaps at ${fps} fps in any row, nor on the way into it from standing and back`, () => {
      for (const [name, r] of Object.entries(ROWS)) {
        // (it comes into the row as it goes: on its way already, or standing)
        const w = sim();
        run(w, 0.8, fps, r.v);
        let last: number[] | null = null, most = 0, where = '';
        const watch = (i: number): void => {
          // (a kick and a runner's knee are fast: the legs' own angles may turn 0.6 rad a frame)
          const now = [...angles(w.pose), ...(w.pose.legFree[0] ? legs(w.pose).map((a) => (a * 0.35) / 0.6) : [])];
          expect(finite(w.pose) && legs(w.pose).every(Number.isFinite), name).toBe(true);
          // (the feet's yaw and pitch are told another way while the legs go by angles: not compared across that change)
          if (last && last.length === now.length) for (let k = 0; k < now.length; k++) if (Math.abs(now[k] - last[k]) > most) { most = Math.abs(now[k] - last[k]); where = `angle ${k} in frame ${i}`; }
          last = now;
        };
        Object.assign(w.s, r.o);
        run(w, 3, fps, r.v, 0, watch);
        Object.assign(w.s, { mode: MOVE_MODE.Ground, swim: null, depth: 0, falling: false, fallen: false });
        run(w, 2.5, fps, r.v, 0, watch);
        expect(most, `${name}: ${where}`).toBeLessThan(0.35);
        expect(w.m.out.loose, name).toBe(0);
        expect(w.pose.legFree[0], name).toBe(0);
      }
    });
  }

  it('first seen in a row it shows that row whole', () => {
    for (const name of ['swim', 'dive', 'drown', 'fall', 'lying']) {
      const w = sim(ROWS[name].o), out = step(w, 1 / 60);
      expect(out.row, name).toBe(name);
      expect(out.loose, name).toBe(1);
      expect(w.pose.legFree[0] && w.pose.legFree[1], name).toBe(1);
    }
    expect(step(sim(ROWS.wade.o), 1 / 60).row).toBe('wade');
    expect(step(sim(ROWS.lying.o), 1 / 60).lie).toBe(1);
    expect(step(sim(ROWS.fall.o), 1 / 60).fall).toBe(1);
    expect(step(sim(ROWS.swim.o), 1 / 60).afloat).toBe(1);
  });

  it('a swimmer\'s head is over its chest and its feet trail behind; a diver\'s head is under its chest', () => {
    const s = sim(ROWS.swim.o);
    run(s, 2, 60, 4);
    expect(at(s, 'head')[1]).toBeGreaterThan(at(s, 'chest')[1]);
    // (the model's front is +x)
    expect(at(s, 'footL')[0]).toBeLessThan(at(s, 'hips')[0] - 0.4);
    // the head's pivot is at the water: the snapshot's depth over the foot, in units
    expect(at(s, 'head')[1]).toBeGreaterThan(0.8 * U - 0.05);
    const d = sim(ROWS.dive.o);
    run(d, 2, 60, 4);
    expect(at(d, 'head')[1]).toBeLessThan(at(d, 'chest')[1]);
    for (const b of HUMAN_BONES) expect(at(d, b)[1], b).toBeLessThan(1.3 * U);
  });

  it('still in the water a swimmer treads it upright', () => {
    const w = sim(ROWS.tread.o);
    run(w, 2, 60);
    expect(at(w, 'head')[1] - at(w, 'hips')[1]).toBeGreaterThan(0.5);
    expect(Math.abs(at(w, 'head')[0] - at(w, 'hips')[0])).toBeLessThan(0.3);
  });

  it('lying, every bone of the body is near the floor and none far under it', () => {
    const w = sim(ROWS.lying.o);
    run(w, 1, 60);
    for (const b of HUMAN_BONES) { const y = at(w, b)[1]; expect(y, b).toBeLessThan(0.5); expect(y, b).toBeGreaterThan(-0.08); }
  });

  it('a head that went under from the ground\'s mode drowns, one that went under from swimming dives', () => {
    const w = sim(ROWS.drown.o);
    run(w, 0.5, 60);
    w.s.mode = MOVE_MODE.Under;
    expect(step(w, 1 / 60).row).toBe('drown');
    const d = sim(ROWS.swim.o);
    run(d, 0.5, 60);
    d.s.mode = MOVE_MODE.Under;
    expect(step(d, 1 / 60).row).toBe('dive');
  });

  it('drowning it fights, then goes limp: the arms come down', () => {
    const w = sim({ ...ROWS.drown.o, swim: 0.3 });
    run(w, 1, 60);
    const fighting = Math.max(at(w, 'handL')[1], at(w, 'handR')[1]);
    w.s.swim = 3;
    run(w, 1.5, 60);
    expect(Math.max(at(w, 'handL')[1], at(w, 'handR')[1])).toBeLessThan(fighting);
  });

  it('Frozen under water, and in a fall, holds every value and goes on without a jump', () => {
    for (const name of ['swim', 'fall']) {
      const w = sim(ROWS[name].o);
      run(w, 1, 60, ROWS[name].v);
      const before = [...all(w.pose), ...legs(w.pose)], was = [...angles(w.pose), ...legs(w.pose)];
      w.s.effects = bit(EFFECT.Frozen);
      for (let i = 0; i < 30; i++) expect(step(w, 1 / 60).held).toBe(true);
      expect([...all(w.pose), ...legs(w.pose)]).toEqual(before);
      w.s.effects = 0;
      step(w, 1 / 60);
      const after = [...angles(w.pose), ...legs(w.pose)];
      for (let k = 0; k < after.length; k++) expect(Math.abs(after[k] - was[k]), `${name} ${k}`).toBeLessThan(0.35);
    }
  });

  it('a frame of no time and a long frame leave no NaN in any row', () => {
    for (const [name, r] of Object.entries(ROWS)) {
      const w = sim(r.o);
      for (const dt of [1 / 60, 0, 0.5, 1 / 60, NaN, 1 / 60]) { step(w, dt); expect(finite(w.pose) && legs(w.pose).every(Number.isFinite), `${name} ${dt}`).toBe(true); }
    }
  });

  it('freeLegs: the legs by angles stand where their foot points had them', () => {
    for (const v of [0, 5]) {
      const w = sim();
      run(w, 0.7, 60, v);
      const before = ['shinL', 'footL', 'toeL', 'shinR', 'footR', 'toeR'].map((b) => at(w, b));
      freeLegs(RIG, w.pose);
      ['shinL', 'footL', 'toeL', 'shinR', 'footR', 'toeR'].forEach((b, i) => { const p = at(w, b); expect(Math.hypot(p[0] - before[i][0], p[1] - before[i][1], p[2] - before[i][2]), `${b} at ${v}`).toBeLessThan(0.08); });
    }
  });
});
