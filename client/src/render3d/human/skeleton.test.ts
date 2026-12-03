import { describe, expect, it } from 'vitest';
import { Bone, Euler, Matrix4, Vector3 } from 'three';
import { about, onBone } from '../skin/bones';
import { ARM_BIND, HUMAN, HUMAN_BONES, LEG_BIND, humanDefs, humanRig, limb, newHumanPose, placeHuman, restHuman, type BoneDef, type HumanPose, type Proportions } from './skeleton';

type P3 = [number, number, number];
/** A test build: none of a real figure's numbers. */
const P: Proportions = { crown: 1.8, hip: 0.95, hipWidth: 0.2, spine: 0.2, chest: 0.26, neck: 0.1, head: 0.24,
  shoulderWidth: 0.38, upperArm: 0.3, foreArm: 0.27, hand: 0.18, thigh: 0.44, shin: 0.42, ankle: 0.08, foot: 0.26 };
const EXTRA: BoneDef[] = [['hair0', 'head', [0, 1.6, -0.1]], ['hair1', 'hair0', [0, 1.45, -0.14]], ['cape0', 'chest', [0, 1.4, -0.12]]];
const RIG = humanRig(P, EXTRA), B = RIG.B, M = new Float32Array(RIG.n * 16);
const at = (n: string): P3 => { const i = B[n] * 3; return [RIG.bs.at[i], RIG.bs.at[i + 1], RIG.bs.at[i + 2]]; };
/** Builder -> model: model (x, y, z) = builder (z, y, -x). */
const model = (p: P3): P3 => [p[2], p[1], -p[0]];
/** Where bone `n`'s pivot (or its rest point `p`) lies after `placeHuman`, model frame. */
const where = (n: string, p: P3 = at(n)): P3 => onBone(M, B[n], p, [0, 0, 0]);
const dist = (a: P3, b: P3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const rest = (): HumanPose => restHuman(RIG, newHumanPose());

describe('the human skeleton', () => {
  it('has the 23 body bones in the listed order, parents before children, then the figure\'s own', () => {
    const defs = humanDefs(P, EXTRA);
    expect(HUMAN_BONES.length).toBe(23);
    expect(defs.slice(0, 23).map((d) => d[0])).toEqual([...HUMAN_BONES]);
    expect(defs.slice(23)).toEqual(EXTRA);
    expect(defs[0][1]).toBeNull();
    defs.forEach((d, i) => { if (i > 0) { expect(defs.findIndex((e) => e[0] === d[1]), d[0]).toBeGreaterThanOrEqual(0); expect(defs.findIndex((e) => e[0] === d[1]), d[0]).toBeLessThan(i); } });
    expect(RIG.n).toBe(26);
    expect(RIG.bs.n).toBe(26);
    expect(B.toeR).toBe(22);
    expect(B.cape0).toBe(25);
  });

  it('lays the bind pose out from the proportions: the lengths, the widths, the arms 35 degrees off the body, mirrored sides', () => {
    expect(at('head')[1]).toBeCloseTo(P.crown - P.head, 12);
    expect(at('chest')[1] - at('spine')[1]).toBeCloseTo(P.spine, 12);
    expect(at('upperArmL')[0] - at('upperArmR')[0]).toBeCloseTo(P.shoulderWidth, 12);
    expect(at('thighL')[0] - at('thighR')[0]).toBeCloseTo(P.hipWidth, 12);
    expect(dist(at('upperArmL'), at('foreArmL'))).toBeCloseTo(P.upperArm, 12);
    expect(dist(at('foreArmR'), at('handR'))).toBeCloseTo(P.foreArm, 12);
    expect(dist(at('thighL'), at('shinL'))).toBeCloseTo(P.thigh, 12);
    expect(dist(at('shinR'), at('footR'))).toBeCloseTo(P.shin, 12);
    expect(at('footL')[1]).toBeCloseTo(P.ankle, 12);
    expect(at('toeL')[1]).toBe(0);
    const a = at('upperArmL'), h = at('handL');
    expect(Math.atan2(h[0] - a[0], a[1] - h[1])).toBeCloseTo((35 * Math.PI) / 180, 12);
    expect(HUMAN.armOut).toBeCloseTo((35 * Math.PI) / 180, 12);
    for (const n of ['collar', 'upperArm', 'foreArm', 'hand', 'fingers', 'thigh', 'shin', 'foot', 'toe']) {
      const l = at(`${n}L`), r = at(`${n}R`);
      expect([-r[0], r[1], r[2]], n).toEqual(l);
    }
  });

  it('throws for an own bone whose parent is not named before it', () => {
    expect(() => humanRig(P, [['tail1', 'tail0', [0, 1, 0]]])).toThrow(/tail0/);
  });
});

describe('placeHuman', () => {
  it('with the rest pose carries every rest point to itself: each matrix is the turn builder -> model alone', () => {
    placeHuman(RIG, rest(), M);
    for (let b = 0; b < RIG.n; b++) {
      for (const p of [[0, 0, 0], [0.3, 1.1, -0.2], [-0.5, 0.2, 0.4]] as P3[]) {
        const got = onBone(M, b, p, [0, 0, 0]), want = model(p);
        for (let c = 0; c < 3; c++) expect(got[c], `bone ${b}`).toBeCloseTo(want[c], 6);
      }
    }
  });

  it('gives the same bytes when it places the same pose twice (no state is kept between calls)', () => {
    const pose = rest();
    pose.hips.set([0.02, -0.08, 0.05, 0.3, 0.1, -0.05]); pose.spine.set([0.2, 0.1, 0, -0.1, 0.05, 0.02, 0, 0, 0]); pose.arm[1] = 0.7; pose.arm[10] = 0.9;
    pose.foot[2] += 0.2; pose.foot[9] = 0.3; pose.kneeOut[0] = 0.2; pose.handOn[1] = 1; pose.hand.set([-0.3, 1.3, 0.3, 0.2, 0.1, 0], 6);
    placeHuman(RIG, pose, M);
    const first = Array.from(M);
    placeHuman(RIG, rest(), M);   // something else in between
    placeHuman(RIG, pose, M);
    expect(Array.from(M)).toEqual(first);
    expect(first.every(Number.isFinite)).toBe(true);
  });

  it('solves the legs to their foot points whatever the hips do, and keeps both bones\' lengths', () => {
    const pose = rest(), f = pose.foot;
    pose.hips.set([0.03, -0.12, 0.02, 0.4, 0.15, -0.1]);
    f[0] += 0.05; f[1] = 0.1; f[2] += 0.25; f[3] = -0.3; f[4] = 0.5; f[5] = 0.5;   // the left foot ahead, lifted, heel up, turned out
    f[8] -= 0.2; f[9] = 0.25; pose.kneeOut[1] = 0.3;                              // the right one behind, flat
    placeHuman(RIG, pose, M);
    for (const [k, S] of [[0, 'L'], [1, 'R']] as const) {
      const ball = where(`toe${S}`), want = model([f[k * 6], f[k * 6 + 1], f[k * 6 + 2]]);
      expect(dist(ball, want), S).toBeLessThan(1e-6);
      // the foot bone carries the ball to the same point: the ankle turned about it
      expect(dist(where(`foot${S}`, at(`toe${S}`)), want), S).toBeLessThan(1e-6);
      expect(dist(where(`thigh${S}`), where(`shin${S}`)), S).toBeCloseTo(P.thigh, 6);
      expect(dist(where(`shin${S}`), where(`foot${S}`)), S).toBeCloseTo(P.shin, 6);
      // each bone carries its lower end to the next bone's pivot: the chain does not come apart
      expect(dist(where(`thigh${S}`, at(`shin${S}`)), where(`shin${S}`)), S).toBeLessThan(1e-6);
      expect(dist(where(`shin${S}`, at(`foot${S}`)), where(`foot${S}`)), S).toBeLessThan(1e-6);
      // the hip joint rides on the hips
      expect(dist(where(`thigh${S}`), where('hips', at(`thigh${S}`))), S).toBeLessThan(1e-6);
    }
    // the knees bend forward (model x), the left heel is up: the ankle over the ball by more than its bind height
    expect(where('shinL')[0]).toBeGreaterThan(where('thighL')[0]);
    expect(where('footL')[1] - where('toeL')[1]).toBeGreaterThan(P.ankle + 0.03);
    // the toes, bent up by the heel's lift, lie flat: a point ahead of the ball stays at the ball's height
    const ahead: P3 = [at('toeL')[0], 0, at('toeL')[2] + 0.05];
    expect(where('toeL', ahead)[1]).toBeCloseTo(where('toeL')[1], 6);
  });

  it('turns the knee out by kneeOut on both sides alike', () => {
    const pose = rest();
    pose.hips[1] = -0.15;
    placeHuman(RIG, pose, M);
    const l0 = where('shinL')[2], r0 = where('shinR')[2];
    pose.kneeOut.fill(0.5);
    placeHuman(RIG, pose, M);
    // model z is the right: the left knee goes left, the right one right, by the same amount
    expect(where('shinL')[2]).toBeLessThan(l0 - 0.03);
    expect(where('shinR')[2] - r0).toBeCloseTo(l0 - where('shinL')[2], 6);
  });

  it('reaches for a foot point 3 units away with a straight leg, and writes no NaN', () => {
    const pose = rest(), hip = at('thighL');
    pose.foot.set([hip[0] + 1.5, hip[1] - 2, hip[2] + 1.7], 0);
    placeHuman(RIG, pose, M);
    expect(M.every(Number.isFinite)).toBe(true);
    const t = where('thighL'), s = where('shinL'), f = where('footL'), goal = model([pose.foot[0], pose.foot[1] + P.ankle, pose.foot[2] - (HUMAN.ball - HUMAN.heel) * P.foot]);
    const dir = (a: P3, b: P3): P3 => { const l = dist(a, b); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l]; };
    const a = dir(t, s), b = dir(s, f), g = dir(t, goal);
    expect(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]).toBeGreaterThan(1 - 1e-9);
    expect(a[0] * g[0] + a[1] * g[1] + a[2] * g[2]).toBeGreaterThan(1 - 1e-9);
    expect(dist(t, f)).toBeCloseTo(P.thigh + P.shin, 6);
    // a foot point on the hip joint itself: still numbers
    pose.foot.set([hip[0], hip[1] - P.ankle, hip[2] + (HUMAN.ball - HUMAN.heel) * P.foot], 0);
    placeHuman(RIG, pose, M);
    expect(M.every(Number.isFinite)).toBe(true);
  });

  it('with handOn solves the arm to the hand\'s point and gives the hand its turn; the fingers still curl', () => {
    const pose = rest(), want: P3 = [0.25, 1.35, 0.35];
    pose.spine[3] = 0.3;   // the chest turns: the shoulder moves, the hand stays on its point
    pose.handOn[0] = 1; pose.hand.set([...want, 0.4, 0, 0], 0);
    placeHuman(RIG, pose, M);
    expect(dist(where('handL'), model(want))).toBeLessThan(1e-6);
    expect(dist(where('upperArmL'), where('foreArmL'))).toBeCloseTo(P.upperArm, 6);
    expect(dist(where('foreArmL'), where('handL'))).toBeCloseTo(P.foreArm, 6);
    expect(dist(where('foreArmL', at('handL')), where('handL'))).toBeLessThan(1e-6);
    // the elbow hangs under the line from shoulder to wrist
    const sh = where('upperArmL'), el = where('foreArmL'), w = where('handL');
    expect(el[1]).toBeLessThan((sh[1] + w[1]) / 2);
    // the hand's turn is the pose's, whatever the arm does: a yaw of 0.4 to the right about the wrist
    const p: P3 = [at('handL')[0], at('handL')[1], at('handL')[2] + 0.1], got = where('handL', p);
    expect(got[0] - w[0]).toBeCloseTo(0.1 * Math.cos(0.4), 6);
    expect(got[2] - w[2]).toBeCloseTo(0.1 * Math.sin(0.4), 6);
    // elbowOut turns the elbow away from the body (the left arm: to the left, model -z)
    pose.elbowOut[0] = 0.8;
    placeHuman(RIG, pose, M);
    expect(where('foreArmL')[2]).toBeLessThan(el[2] - 0.03);
    expect(dist(where('handL'), model(want))).toBeLessThan(1e-6);
    // the right arm stays by angles (none: it rides on the turned chest); the left fingers close with their curl
    expect(dist(where('handR'), where('chest', at('handR')))).toBeLessThan(1e-6);
    const tip: P3 = [at('fingersL')[0] + 0.03, at('fingersL')[1] - 0.04, 0], open = where('fingersL', tip);
    pose.arm[6] = 1;
    placeHuman(RIG, pose, M);
    expect(dist(where('fingersL', tip), open)).toBeGreaterThan(0.02);
    expect(dist(where('fingersL'), where('handL', at('fingersL')))).toBeLessThan(1e-6);
  });

  it('a solved arm with its hand point on the bind wrist is the arm by angles at zero, also on a turned chest; a hanging arm\'s elbow bends back', () => {
    const A = new Float32Array(RIG.n * 16), pose = rest();
    for (const turn of [0, 0.5]) {
      pose.handOn.fill(0); pose.spine[3] = turn;
      placeHuman(RIG, pose, A);
      // where the arms by angles have the wrists (the rig's own places, builder frame: a straight arm is too touchy for the
      // matrices' 32 bits); the hands' turn is the chest's
      for (const [k, S] of [[0, 'L'], [1, 'R']] as const) pose.hand.set([...RIG.bs.wp.subarray(B[`hand${S}`] * 3, B[`hand${S}`] * 3 + 3), turn, 0, 0], k * 6);
      pose.handOn.fill(1);
      placeHuman(RIG, pose, M);
      for (let e = 0; e < M.length; e++) expect(M[e], `turn ${turn}, bone ${Math.floor(e / 16)}`).toBeCloseTo(A[e], 6);
    }
    // straight down from the shoulder, nearer than the arm is long: the elbow goes back (model -x), not sideways
    pose.spine[3] = 0;
    for (const [k, S] of [[0, 'L'], [1, 'R']] as const) { const sh = at(`upperArm${S}`); pose.hand.set([sh[0], sh[1] - 0.4, sh[2], 0, 0, 0], k * 6); }
    placeHuman(RIG, pose, M);
    for (const S of ['L', 'R']) {
      expect(where(`foreArm${S}`)[0], S).toBeLessThan(where(`upperArm${S}`)[0] - 0.1);
      expect(where(`foreArm${S}`)[2], S).toBeCloseTo(where(`upperArm${S}`)[2], 6);
    }
  });

  it('by angles the arms and the free legs move as named, both sides mirrored', () => {
    const pose = rest();
    pose.legFree.fill(1);
    const set = (a: Float64Array, i: number, n: number, v: number): void => { a.fill(0); a[i] = v; a[i + n] = v; placeHuman(RIG, pose, M); };
    const mirrored = (n: string): void => { const l = where(`${n}L`), r = where(`${n}R`); expect([r[0], r[1], -r[2]].map((v) => +v.toFixed(6)), n).toEqual(l.map((v) => +v.toFixed(6))); };
    set(pose.arm, 0, 7, 0.6);   // raise: the hands go up and out
    expect(where('handL')[1]).toBeGreaterThan(at('handL')[1] + 0.05);
    expect(where('handL')[2]).toBeLessThan(model(at('handL'))[2]);
    mirrored('hand');
    set(pose.arm, 1, 7, 0.6);   // swing: forward
    expect(where('handL')[0]).toBeGreaterThan(0.2);
    mirrored('hand');
    set(pose.arm, 3, 7, 0.9);   // elbow: the forearm bends forward, the upper arm stays
    expect(where('handL')[0]).toBeGreaterThan(0.15);
    expect(dist(where('foreArmL'), model(at('foreArmL')))).toBeLessThan(1e-6);
    mirrored('hand');
    set(pose.arm, 2, 7, 0.7);   // twist: about the arm's own line, so nothing down the straight arm moves, but the elbow's bend turns in
    expect(dist(where('handL'), model(at('handL')))).toBeLessThan(1e-6);
    pose.arm[3] = pose.arm[10] = 0.9;
    placeHuman(RIG, pose, M);
    const twisted = where('handL')[2];
    pose.arm[2] = pose.arm[9] = 0;
    placeHuman(RIG, pose, M);
    expect(twisted).toBeGreaterThan(where('handL')[2] + 0.03);   // further to the right: in, for the left arm
    set(pose.arm, 4, 7, 0.8);   // the wrist bends towards the palm: the knuckles go in
    expect(where('fingersL')[2]).toBeGreaterThan(model(at('fingersL'))[2] + 0.02);
    mirrored('fingers');
    set(pose.arm, 0, 7, 0);
    set(pose.leg, 0, 3, 0.4);   // thigh raise: sideways out
    expect(where('footL')[2]).toBeLessThan(model(at('footL'))[2] - 0.1);
    mirrored('foot');
    set(pose.leg, 1, 3, 0.5);   // swing: forward
    expect(where('footL')[0]).toBeGreaterThan(0.3);
    mirrored('foot');
    set(pose.leg, 2, 3, 1.0);   // knee: the shin folds back
    expect(where('footL')[0]).toBeLessThan(-0.3);
    expect(dist(where('shinL'), model(at('shinL')))).toBeLessThan(1e-6);
    mirrored('foot');
  });

  it('the trunk: a turn goes to the right, a lean forward, a roll to the right; the hips take the pose\'s place', () => {
    const pose = rest(), up: P3 = [0, 1.7, 0], front: P3 = [0, 1.5, 0.2];
    pose.legFree.fill(1);
    pose.hips.set([0.1, 0.2, 0.3]);
    placeHuman(RIG, pose, M);
    const h = model(at('hips'));
    expect(where('hips')).toEqual([h[0] + 0.3, h[1] + 0.2, h[2] - 0.1].map((v) => expect.closeTo(v, 6)));
    for (const [arr, o, bone] of [[pose.hips, 3, 'hips'], [pose.spine, 0, 'spine'], [pose.spine, 3, 'chest'], [pose.spine, 6, 'neck'], [pose.head, 0, 'head']] as const) {
      const one = (i: number): void => { pose.hips.fill(0); pose.spine.fill(0); pose.head.fill(0); arr[o + i] = 0.4; placeHuman(RIG, pose, M); };
      one(0); expect(where(bone, front)[2], bone).toBeGreaterThan(0.05);
      one(1); expect(where(bone, up)[0], bone).toBeGreaterThan(0.05);
      one(2); expect(where(bone, up)[2], bone).toBeGreaterThan(0.05);
    }
  });

  it('carries a figure\'s own bones by their parents and turns them by pose.extra', () => {
    const pose = rest();
    pose.head[1] = 0.5; pose.spine[3] = 0.3;
    placeHuman(RIG, pose, M);
    // identity by default: an own bone moves as its parent does
    for (const [n, parent] of [['hair0', 'head'], ['hair1', 'head'], ['cape0', 'chest']]) expect(dist(where(n), where(parent, at(n))), n).toBeLessThan(1e-6);
    expect(dist(where('hair0'), model(at('hair0')))).toBeGreaterThan(0.02);
    const seen: number[] = [];
    pose.extra = (bone, o) => { seen.push(bone); about(1, 0, 0, bone === B.hair0 ? 0.6 : 0, o); };
    placeHuman(RIG, pose, M);
    expect(seen).toEqual([23, 24, 25]);
    // hair0's own turn swings hair1 about hair0's pivot; the pivot itself stays on the head
    expect(dist(where('hair0'), where('head', at('hair0')))).toBeLessThan(1e-6);
    expect(dist(where('hair1'), where('head', at('hair1')))).toBeGreaterThan(0.05);
    expect(dist(where('hair1'), where('hair0'))).toBeCloseTo(dist(at('hair1'), at('hair0')), 6);
    expect(dist(where('cape0'), where('chest', at('cape0')))).toBeLessThan(1e-6);
  });

  it('equals three.js\'s own Bone chain for a random angle pose', () => {
    let seed = 7;
    const rnd = (): number => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 1.6; };
    const pose = rest();
    pose.legFree.fill(1);
    for (const a of [pose.hips, pose.spine, pose.head, pose.arm, pose.leg]) for (let i = 0; i < a.length; i++) a[i] = rnd();
    for (let k = 0; k < 2; k++) for (let i = 3; i < 6; i++) pose.foot[k * 6 + i] = rnd();
    pose.extra = (bone, o) => about(0, 0, 1, bone * 0.01, o);
    placeHuman(RIG, pose, M);

    const eul = (x: number, y: number, z: number): Matrix4 => new Matrix4().makeRotationFromEuler(new Euler(x, y, z, 'YXZ'));
    const axis = (x: number, y: number, z: number, a: number): Matrix4 => new Matrix4().makeRotationAxis(new Vector3(x, y, z), a);
    const s = Math.sin(HUMAN.armOut), c = Math.cos(HUMAN.armOut);
    const local = (n: string): Matrix4 => {
      const side = n.endsWith('R') ? -1 : 1, k = side < 0 ? 1 : 0, a = pose.arm, j = k * 7, g = pose.leg, f = pose.foot;
      switch (n.replace(/[LR]$/, '')) {
        case 'hips': return eul(pose.hips[4], -pose.hips[3], pose.hips[5]);
        case 'spine': return eul(pose.spine[1], -pose.spine[0], pose.spine[2]);
        case 'chest': return eul(pose.spine[4], -pose.spine[3], pose.spine[5]);
        case 'neck': return eul(pose.spine[7], -pose.spine[6], pose.spine[8]);
        case 'head': return eul(pose.head[1], -pose.head[0], pose.head[2]);
        case 'upperArm': return eul(-a[j + 1], 0, side * a[j]).multiply(axis(side * s, -c, 0, side * a[j + 2]));
        case 'foreArm': return axis(-c, -side * s, 0, a[j + 3]);
        case 'hand': return eul(0, 0, -side * a[j + 4]).multiply(axis(side * s, -c, 0, side * a[j + 5]));
        case 'fingers': return eul(0, 0, -side * a[j + 6]);
        case 'thigh': return eul(-g[k * 3 + 1], 0, side * g[k * 3]);
        case 'shin': return eul(g[k * 3 + 2], 0, 0);
        case 'foot': return eul(f[k * 6 + 4], -f[k * 6 + 3], 0);
        case 'toe': return eul(-f[k * 6 + 5], 0, 0);
        case 'collar': return new Matrix4();
        default: return axis(0, 0, 1, B[n] * 0.01);
      }
    };
    const defs = humanDefs(P, EXTRA), bones = defs.map(() => new Bone());
    defs.forEach((d, i) => {
      const parent = d[1] === null ? null : defs[B[d[1]]][2];
      bones[i].position.set(d[2][0] - (parent?.[0] ?? 0), d[2][1] - (parent?.[1] ?? 0), d[2][2] - (parent?.[2] ?? 0));
      if (d[1] === null) bones[i].position.add(new Vector3(pose.hips[0], pose.hips[1], pose.hips[2]));
      else bones[B[d[1]]].add(bones[i]);
      bones[i].quaternion.setFromRotationMatrix(local(d[0]));
    });
    bones[0].updateMatrixWorld(true);
    // model (x, y, z) = builder (z, y, -x)
    const toModel = new Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1);
    defs.forEach((d, i) => {
      const want = toModel.clone().multiply(bones[i].matrixWorld).multiply(new Matrix4().makeTranslation(-d[2][0], -d[2][1], -d[2][2])).elements;
      for (let e = 0; e < 16; e++) expect(M[i * 16 + e], `${d[0]} ${e}`).toBeCloseTo(want[e], 5);
    });
  });
});

describe('limb', () => {
  it('bends the middle joint to the pole and turns the bones\' whole frames with it', () => {
    const bs = humanRig(P, []).bs, t = 15, l1 = P.thigh, l2 = P.shin;
    const run = (tx: number, ty: number, tz: number, px: number, py: number, pz: number, pole: number): void => {
      bs.wp.set([0, 1, 0], t * 3);
      limb(bs, t, t + 1, t + 2, tx, ty, tz, l1, l2, px, py, pz, pole, LEG_BIND, 0);
    };
    const col = (b: number, c: number): P3 => [bs.wr[b * 9 + c * 3], bs.wr[b * 9 + c * 3 + 1], bs.wr[b * 9 + c * 3 + 2]];
    const p = (b: number): P3 => [bs.wp[b * 3], bs.wp[b * 3 + 1], bs.wp[b * 3 + 2]];
    // a target straight below, nearer than the leg is long: the knee goes forward
    run(0, 0.4, 0, 0, 0, 1, 0);
    expect(dist(p(t + 2), [0, 0.4, 0])).toBeLessThan(1e-12);
    expect(p(t + 1)[2]).toBeGreaterThan(0.2);
    expect(p(t + 1)[0]).toBeCloseTo(0, 12);
    expect(dist(p(t), p(t + 1))).toBeCloseTo(l1, 12);
    expect(dist(p(t + 1), p(t + 2))).toBeCloseTo(l2, 12);
    // each turn is a rotation that carries the bind direction (down) along its bone, and keeps the left axis (the knee's hinge) level
    for (const [b, to] of [[t, t + 1], [t + 1, t + 2]]) {
      const down = col(b, 1).map((v) => -v), l = dist(p(b), p(to));
      for (let c = 0; c < 3; c++) expect(down[c]).toBeCloseTo((p(to)[c] - p(b)[c]) / l, 12);
      expect(col(b, 0)).toEqual([1, 0, 0].map((v) => expect.closeTo(v, 12)));
    }
    // the pole turned a quarter about the line down: the knee goes to the side, and the hinge axis turns with it
    run(0, 0.4, 0, 0, 0, 1, Math.PI / 2);
    expect(Math.abs(p(t + 1)[0])).toBeGreaterThan(0.2);
    expect(p(t + 1)[2]).toBeCloseTo(0, 12);
    expect(Math.abs(col(t, 0)[0])).toBeLessThan(1e-12);
    // a pole along the limb, a target on the root, a target too near for unequal bones: numbers, and the lengths hold
    for (const [tx, ty, tz] of [[0, 0.5, 0.0001], [0, 1, 0], [0, 0.995, 0], [0, 5, 0]]) {
      run(tx, ty, tz, 0, -1, 0, 0.3);
      expect([...bs.wr.subarray(t * 9, (t + 2) * 9), ...p(t + 1), ...p(t + 2)].every(Number.isFinite)).toBe(true);
      expect(dist(p(t), p(t + 1))).toBeCloseTo(l1, 9);
      expect(dist(p(t + 1), p(t + 2))).toBeCloseTo(l2, 9);
    }
    // every frame a rotation (unit columns, square to each other), also where the pole and the bind normal both run along the limb
    // (a leg straight to the side, the pole along it) and where a bone has no length
    const square = (): void => {
      for (const b of [t, t + 1]) {
        for (let i = 0; i < 3; i++) for (let j = i; j < 3; j++) { const u = col(b, i), v = col(b, j); expect(u[0] * v[0] + u[1] * v[1] + u[2] * v[2], `${b} ${i}${j}`).toBeCloseTo(i === j ? 1 : 0, 9); }
      }
    };
    run(-0.6, 1, 0, -1, 0, 0, 0);
    square();
    expect(dist(p(t + 2), [-0.6, 1, 0])).toBeLessThan(1e-9);
    run(0.95, 1, 0, 1, 0, 0, 0.4);   // beyond reach, along the other fallback axis
    square();
    for (const [a, b] of [[0, l2], [l1, 0], [0, 0]]) {
      bs.wp.set([0, 1, 0], t * 3);
      limb(bs, t, t + 1, t + 2, 0.1, 0.8, 0.2, a, b, 0, 0, 1, 0.2, LEG_BIND, 0);
      square();
      expect(dist(p(t), p(t + 1))).toBeCloseTo(a, 12);
      expect(dist(p(t + 1), p(t + 2))).toBeCloseTo(b, 12);
    }
    // the arms' bind frames are rotations whose first row is the arm's bind direction
    for (const k of [0, 1]) {
      const side = k ? -1 : 1, o = k * 9;
      expect([ARM_BIND[o], ARM_BIND[o + 3], ARM_BIND[o + 6]]).toEqual([side * Math.sin(HUMAN.armOut), -Math.cos(HUMAN.armOut), 0].map((v) => expect.closeTo(v, 12)));
    }
  });
});
