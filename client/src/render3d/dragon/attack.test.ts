import { describe, expect, it } from 'vitest';
import { ANIM, CONST, EFFECT, FLAG } from '../../generated/defs';
import type { BuiltIn } from '../built';
import { onBone } from '../skin/bones';
import { DRAGON_ACTS, dragonScript } from '../dragonScript';
import { B, BONES, BONE_DEFS, buildDragonSkin, restPoints } from './body';
import { LOOKS, type DragonKind } from './look';
import { dragonPose, dragonTimes, newDragonMem, type DragonPose } from './pose';
import { dragonBones, placeDragon } from './skeleton';

const KINDS: DragonKind[] = ['red', 'white', 'gold'];
const DEG = Math.PI / 180, FRAME = 1 / 60;
/** About the server's body turn of a dragon, rad/s. */
const TURN = 3.2;
const PER_TILE: Record<DragonKind, number> = { red: 1, white: CONST.RED_DRAGON_SIZE / CONST.WHITE_DRAGON_SIZE, gold: 1 / 1.15 };
/** The exported reaches of a kind, builder units from the body's centre (gold's are the red one's: its unit carries its size). */
const reach = (kind: DragonKind, of: 'BITE' | 'CLAW' | 'TAIL'): number =>
  (kind === 'white' ? CONST[`WHITE_DRAGON_${of}_RANGE`] : CONST[`DRAGON_${of}_RANGE`]) / (kind === 'white' ? (CONST.TILE * CONST.WHITE_DRAGON_SIZE) / CONST.RED_DRAGON_SIZE : CONST.TILE);
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
type V3 = [number, number, number];

/** One dragon as the figure runs it. */
function sim(kind: DragonKind = 'red') {
  const perTile = PER_TILE[kind], mem = newDragonMem(kind, perTile), set = dragonBones(kind), out = new Float32Array(BONES * 16), rest = restPoints(LOOKS[kind]);
  const inp: BuiltIn = { anim: ANIM.Idle, animT: 0, effects: 0, flags: 0, aim: 0, look: null, hurtDir: null, x: 10, z: 10 };
  const o = {
    mem, set, out, inp, pose: null as unknown as DragonPose,
    step(dt: number): DragonPose { o.pose = dragonPose(inp, dt, mem); placeDragon(set, o.pose, out); return o.pose; },
    /** Stands (or keeps what is sent) for `secs`. */
    run(secs: number, fps = 60, each?: (t: number) => void): void { const n = Math.round(secs * fps); for (let k = 0; k < n; k++) { o.step(1 / fps); each?.((k + 1) / fps); } },
    /** Sends `anim` from its start for `secs` (the anim's clock is `t`), then stands. */
    play(anim: number, secs: number, fps = 60, each?: (t: number) => void): void {
      inp.anim = anim;
      const n = Math.round(secs * fps);
      for (let k = 1; k <= n; k++) { inp.animT = k / fps; o.step(1 / fps); each?.(k / fps); }
      inp.anim = ANIM.Idle; inp.animT = 0;
    },
    at: (bone: number): V3 => [set.wp[bone * 3], set.wp[bone * 3 + 1], set.wp[bone * 3 + 2]],
    mouth: (): V3 => onBone(out, B.jaw, rest.mouth, [0, 0, 0]),
    /** A point of the model frame (front +x, right +z) as a world direction from the body (rad). */
    dirOf: (p: V3): number => mem.face + Math.atan2(p[2], p[0]),
  };
  o.step(0);
  o.run(1);
  return o;
}
const each = (f: (kind: DragonKind) => void): void => { for (const k of KINDS) f(k); };

describe('the dragon\'s attacks', () => {
  it('bite: the neck draws back within the wind-up, the mouth is furthest out within a frame of its end, the trunk follows and it catches itself', () => each((kind) => {
    const W = dragonTimes(kind).bite, d = sim(kind), m0 = d.mouth(), r0 = d.at(B.shoulders);
    let back = { t: 0, v: Infinity }, down = { t: 0, v: Infinity }, trunk = { t: 0, v: -Infinity };
    // (the mouth in the model frame: x is ahead)
    d.play(ANIM.Bite, W + 0.3, 60, (t) => {
      const m = d.mouth(), s = d.at(B.shoulders);
      if (m[0] < back.v) back = { t, v: m[0] };
      if (m[1] < down.v) down = { t, v: m[1] };
      if (s[2] > trunk.v) trunk = { t, v: s[2] };
    });
    expect(back.t, kind).toBeGreaterThan(0.1); expect(back.t, kind).toBeLessThan(W);
    expect(back.v, kind).toBeLessThan(m0[0] - 0.4);
    // it bites down at what stands on the floor before it (the head stands far above a hero): the jaws are lowest at the blow
    expect(Math.abs(down.t - W), kind).toBeLessThanOrEqual(FRAME + 1e-6);
    expect(down.v, kind).toBeLessThan(1.2); expect(down.v, kind).toBeGreaterThan(0.3);
    // the body's weight follows the head: the shoulders are furthest ahead after the blow, past where they stood
    expect(trunk.t, kind).toBeGreaterThan(W);
    expect(trunk.v, kind).toBeGreaterThan(r0[2] + 0.15);
    // and stands again as before
    d.run(1.6);
    const m1 = d.mouth();
    expect(Math.hypot(m1[0] - m0[0], m1[1] - m0[1]), kind).toBeLessThan(0.12);
  }));

  // (The plan's "forward by at least 1 unit" cannot be measured from the standing mouth: it stands 4.2 units out and the red bite's
  // range ends at 4.47. So: past the standing mouth, inside the range and near its end, and a unit and more from where it was drawn back to.)
  it('the jaws shut at the floor past the standing mouth, inside the exported bite range and near its end', () => each((kind) => {
    const W = dragonTimes(kind).bite, d = sim(kind), stood = d.mouth()[0];
    let min = Infinity, at: V3 = [0, 0, 0];
    d.play(ANIM.Bite, W, 60, () => { min = Math.min(min, d.mouth()[0]); });
    at = d.mouth();
    const out = Math.hypot(at[0], at[2]), range = reach(kind, 'BITE');
    expect(at[0], kind).toBeGreaterThan(stood);
    expect(at[0] - min, kind).toBeGreaterThanOrEqual(1);
    expect(out, kind).toBeLessThanOrEqual(range);
    // (the white dragon's range is long for its neck: its lunge ends where its legs do, about half a unit short)
    expect(out, kind).toBeGreaterThan(range - (kind === 'white' ? 0.6 : 0.15));
    expect(at[1], kind).toBeLessThan(0.9);
    expect(d.pose.jaw, kind).toBeLessThan(0.05);
  }));

  it('first seen in the middle of a bite it shows that moment\'s pose', () => each((kind) => {
    const W = dragonTimes(kind).bite, seen = sim(kind);
    let want: V3 = [0, 0, 0];
    seen.play(ANIM.Bite, W, 60); want = seen.mouth();
    // a fresh memory whose first frame is the bite's blow
    const mem = newDragonMem(kind, PER_TILE[kind]), set = dragonBones(kind), out = new Float32Array(BONES * 16);
    placeDragon(set, dragonPose({ ...seen.inp, anim: ANIM.Bite, animT: W }, 0, mem), out);
    const got = onBone(out, B.jaw, restPoints(LOOKS[kind]).mouth, [0, 0, 0]);
    expect(Math.hypot(got[0] - want[0], got[1] - want[1], got[2] - want[2]), kind).toBeLessThan(0.15);
    for (let i = 0; i < out.length; i++) expect(Number.isFinite(out[i])).toBe(true);
  }));

  it('a lost snapshot at the blow still releases the strike', () => each((kind) => {
    const W = dragonTimes(kind).bite, whole = sim(kind), gap = sim(kind), m0 = gap.mouth();
    whole.play(ANIM.Bite, W + 0.05, 60);
    // the same bite, but nothing arrives from 0.1 s before the blow to 0.05 s after it
    gap.play(ANIM.Bite, W - 0.1, 60);
    gap.inp.anim = ANIM.Bite; gap.inp.animT = W + 0.05; gap.step(0.15);
    const a = whole.mouth(), b = gap.mouth();
    expect(b[0], kind).toBeGreaterThan(m0[0] + 0.1);
    expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), kind).toBeLessThan(0.15);
  }));

  it('claw: it rears onto three legs, the weight goes to the other side, one foreleg rakes at the wind-up\'s end; sides alternate', () => each((kind) => {
    const W = dragonTimes(kind).claw, d = sim(kind);
    const sides: number[] = [];
    for (let round = 0; round < 2; round++) {
      const s0 = d.at(B.shoulders);
      let up = { t: 0, v: 0 }, far = { t: 0, v: -Infinity }, lean = 0, rise = 0, foot = -1, others = 0, across = 9, paw = 0, pawY = 0;
      d.play(ANIM.Melee, W + 0.3, 60, (t) => {
        for (let i = 0; i < 4; i++) {
          const y = d.pose.feet[i * 4 + 1];
          if (y > up.v) { up = { t, v: y }; foot = i; }
        }
        if (foot >= 0) {
          for (let i = 0; i < 4; i++) if (i !== foot) others = Math.max(others, d.pose.feet[i * 4 + 1]);
          const z = d.pose.feet[foot * 4 + 2];
          if (z > far.v) { far = { t, v: z }; across = d.pose.feet[foot * 4]; }
          // where the leg really puts the paw at the blow (the toes' joint: a place out of the leg's reach is not met)
          if (Math.abs(t - W) < 1e-6) { const toes = d.at(B[foot === 0 ? 'toesFL' : 'toesFR']); paw = Math.hypot(toes[0], toes[2]); pawY = toes[1]; }
        }
        const s = d.at(B.shoulders);
        if (t < W) { rise = Math.max(rise, s[1] - s0[1]); if (Math.abs(s[0] - s0[0]) > Math.abs(lean)) lean = s[0] - s0[0]; }
      });
      expect(foot, kind).toBeLessThan(2);
      expect(others, kind).toBeLessThan(0.02);
      expect(up.t, kind).toBeLessThan(W); expect(up.v, kind).toBeGreaterThan(0.6);
      expect(rise, kind).toBeGreaterThan(0.12);
      // the weight goes to the side of the standing foreleg (FL is the left, +x in the builder frame)
      expect(lean * (foot === 0 ? -1 : 1), kind).toBeGreaterThan(0.08);
      // the rake: the paw is furthest out within a frame of the wind-up's end, on the dragon's middle line (where the server hits)
      expect(Math.abs(far.t - W), kind).toBeLessThanOrEqual(FRAME + 1e-6);
      expect(Math.abs(Math.atan2(across, far.v)), kind).toBeLessThan(6 * DEG);
      // it reaches a hero: he stands 3 units out or further, the claw's range is the exported one; the paw rakes at about shoulder height
      expect(paw, kind).toBeGreaterThanOrEqual(3.5); expect(paw, kind).toBeLessThanOrEqual(reach(kind, 'CLAW'));
      expect(pawY, kind).toBeGreaterThan(0.8); expect(pawY, kind).toBeLessThan(1.8);
      sides.push(foot);
      d.run(1.2);
      for (let i = 0; i < 4; i++) expect(d.pose.feet[i * 4 + 1], kind).toBeLessThan(0.01);
    }
    expect(sides[0]).not.toBe(sides[1]);
  }));

  it('tail whip: the hips turn first, the turn runs down the tail, the tip passes behind it within a frame of the wind-up\'s end, and the lash stays within half a unit of the exported range', () => each((kind) => {
    const W = dragonTimes(kind).tail, d = sim(kind);
    const tipX = (): number => d.at(B.tail15)[0];
    let hips = { t: 0, v: 0 }, cross = -1, last = 0, swing = 0, fastest = { t: 0, v: 0 }, out = 0;
    const peaks: number[] = [0, 0, 0], peakT: number[] = [0, 0, 0], links = [B.tail2, B.tail8, B.tail14];
    let before = tipX(), prev = links.map((b) => d.at(b)[0]);
    d.play(ANIM.Tail, W + 0.5, 60, (t) => {
      const yaw = d.pose.root[3];
      if (Math.abs(yaw) > Math.abs(hips.v)) hips = { t, v: yaw };
      const x = tipX();
      // (after its coil the tip comes back across the middle line: the last crossing is the whip's)
      if (t > W * 0.5 && before * x <= 0 && before !== x) cross = t - FRAME * (Math.abs(x) / (Math.abs(x) + Math.abs(before)));
      if (Math.abs(x - before) > fastest.v) fastest = { t, v: Math.abs(x - before) };
      swing = Math.max(swing, Math.abs(x));
      links.forEach((b, i) => { const lx = d.at(b)[0], v = Math.abs(lx - prev[i]); if (t > W * 0.5 && v > peaks[i]) { peaks[i] = v; peakT[i] = t; } prev[i] = lx; });
      // how far out the tail is where it can hit: in the server's arc behind (half of 2.4 rad), at a hero's height, around the blow
      if (t > W - 0.12 && t < W + 0.25) for (let j = 6; j < 16; j++) {
        const p = d.at(B[`tail${j}`]);
        if (Math.abs(Math.atan2(p[0], -p[2])) < 1.2 && p[1] < 1.3) out = Math.max(out, Math.hypot(p[0], p[2]));
      }
      before = x; last = t;
    });
    expect(last).toBeGreaterThan(W);
    expect(Math.abs(hips.v), kind).toBeGreaterThan(0.15);
    // the hips are turned furthest before the blow; the tip passes the middle line behind it at the blow
    expect(hips.t, kind).toBeLessThan(W);
    expect(Math.abs(cross - W), kind).toBeLessThanOrEqual(FRAME + 1e-6);
    // it sweeps wide and is quick there
    expect(swing, kind).toBeGreaterThan(1.5);
    expect(Math.abs(fastest.t - W), kind).toBeLessThan(0.08);
    // the whip runs out along the tail: the link near the tip is at its quickest later than the link near the root
    // (only those two are compared: the links between also swing with the wave that runs along the lash)
    expect(peakT[2], kind).toBeGreaterThan(peakT[0]);
    // the lash stays near the server's whip: inside its arc, at a hero's height, no part of the tail is further out than the
    // exported range and half a unit, and it does reach a hero standing behind (3 units out)
    expect(out, kind).toBeLessThanOrEqual(reach(kind, 'TAIL') + 0.5);
    expect(out, kind).toBeGreaterThan(3.5);
  }));

  it('breath: a deep breath in within the wind-up (ribs, then the belly\'s glow, then the throat\'s), the jaws wide within a frame of its end, the mouth glows while it channels', () => each((kind) => {
    const T = dragonTimes(kind), W = T.breath, d = sim(kind), m0 = d.mouth();
    let ribs = { t: 0, v: 0 }, wide = -1, belly = -1, throat = -1, glowAtW = 0;
    d.play(ANIM.Breath, W, 60, (t) => {
      const p = d.pose;
      if (p.breathe > ribs.v) ribs = { t, v: p.breathe };
      if (wide < 0 && p.jaw >= 0.95) wide = t;
      if (belly < 0 && p.glow[0] >= 0.8) belly = t;
      if (throat < 0 && p.glow[1] >= 0.8) throat = t;
      glowAtW = p.glow[2];
    });
    expect(ribs.v, kind).toBeGreaterThan(1.3);
    expect(ribs.t, kind).toBeLessThan(W);
    expect(belly, kind).toBeGreaterThan(0); expect(throat, kind).toBeGreaterThan(belly); expect(throat, kind).toBeLessThan(W);
    expect(Math.abs(wide - W), kind).toBeLessThanOrEqual(FRAME + 1e-6);
    expect(glowAtW, kind).toBeGreaterThan(0.9);
    // the neck is stretched low
    const m = d.mouth();
    expect(m[1], kind).toBeLessThan(m0[1] - 1);
    expect(m[0], kind).toBeGreaterThan(m0[0]);
  }));

  it('the breath\'s mouth anchor stays within 0.3 units while it channels', () => each((kind) => {
    const T = dragonTimes(kind), d = sim(kind);
    d.play(ANIM.Breath, T.breath, 60);
    const a = d.mouth();
    let far = 0, shut = 1, dark = 1;
    d.inp.anim = ANIM.Breath;
    for (let k = 1; k <= Math.round(T.channel * 60); k++) {
      d.inp.animT = T.breath + k / 60; d.step(FRAME);
      const m = d.mouth();
      far = Math.max(far, Math.hypot(m[0] - a[0], m[1] - a[1], m[2] - a[2]));
      shut = Math.min(shut, d.pose.jaw); dark = Math.min(dark, d.pose.glow[2]);
    }
    expect(far, kind).toBeLessThan(0.3);
    expect(shut, kind).toBeGreaterThan(0.85); expect(dark, kind).toBeGreaterThan(0.85);
    // afterwards the jaws shut and the mouth goes dark
    d.inp.anim = ANIM.Idle; d.inp.animT = 0;
    d.run(1.5);
    expect(d.pose.jaw, kind).toBeLessThan(0.03); expect(d.pose.glow[2], kind).toBeLessThan(0.03);
  }));

  it('ball: the head rears up within the pose\'s time and the jaws are wide within a frame of its end', () => each((kind) => {
    const W = dragonTimes(kind).ball, d = sim(kind), h0 = d.at(B.skull)[1];
    let high = { t: 0, v: 0 }, wide = -1, front = 0;
    d.play(ANIM.Windup, W + 0.35, 60, (t) => {
      const y = d.at(B.skull)[1];
      if (y > high.v) high = { t, v: y };
      if (wide < 0 && d.pose.jaw >= 0.95) wide = t;
      front = Math.max(front, d.pose.feet[1], d.pose.feet[5]);
    });
    expect(high.v, kind).toBeGreaterThan(h0 + 0.7);
    expect(high.t, kind).toBeLessThan(W);
    expect(Math.abs(wide - W), kind).toBeLessThanOrEqual(FRAME + 1e-6);
    // it shows its size: the forefeet leave the floor
    expect(front, kind).toBeGreaterThan(0.2);
    d.run(1.5);
    expect(Math.abs(d.at(B.skull)[1] - h0), kind).toBeLessThan(0.1);
    expect(Math.max(d.pose.feet[1], d.pose.feet[5]), kind).toBeLessThan(0.01);
  }));

  it('the hits go where the server aims: at the blow the mouth, the raking paw and the tail\'s tip lie along the aim within a few degrees, also after a fast swing of the aim', () => each((kind) => {
    const T = dragonTimes(kind);
    // `swung`: the aim swung fast just before the attack. `turning`: it also goes on turning at the server's speed through the whole
    // wind-up and stops at the blow (the server's aim stands still in a wind-up, but a glance begun just before it can go on turning the body).
    for (const mode of ['still', 'swung', 'turning'] as const) {
      for (const [anim, W, what] of [[ANIM.Bite, T.bite, 'mouth'], [ANIM.Breath, T.breath, 'mouth'], [ANIM.Melee, T.claw, 'paw'], [ANIM.Tail, T.tail, 'tip']] as const) {
        const d = sim(kind);
        // the hero is where the server aims; the aim swings there at the server's speed and the attack starts as it arrives
        if (mode !== 'still') { for (let k = 0; k < 30; k++) { d.inp.aim += TURN / 60; d.inp.look = d.inp.aim; d.step(FRAME); } }
        d.inp.look = d.inp.aim;
        expect(Math.abs(wrap(d.inp.aim - d.mem.face)), kind).toBeLessThan(0.31);
        let foot = 0, up = 0;
        d.inp.anim = anim;
        for (let k = 1; k <= Math.round(W * 60); k++) {
          if (mode === 'turning') { d.inp.aim += TURN / 60; d.inp.look = d.inp.aim; }
          d.inp.animT = k / 60; d.step(FRAME);
          for (let i = 0; i < 2; i++) if (d.pose.feet[i * 4 + 1] > up) { up = d.pose.feet[i * 4 + 1]; foot = i; }
        }
        const paw: V3 = [d.pose.feet[foot * 4 + 2], 0, -d.pose.feet[foot * 4]], tip = d.at(B.tail15);
        const dir = what === 'mouth' ? d.dirOf(d.mouth()) : what === 'paw' ? d.dirOf(paw) : d.dirOf([tip[2], 0, -tip[0]]) + Math.PI;
        // The tail's tip, measured for the three kinds: 1.0 degrees off the line behind with a still aim, 4.3 after a swing, 39.8 while
        // the aim goes on turning through the wind-up (the tail trails that turn; the server's whip is an arc of 2.4 rad, 69 degrees
        // to either side). The bounds are those and a few degrees.
        const most = what !== 'tip' ? 5 : mode === 'still' ? 4 : mode === 'swung' ? 8 : 44;
        expect(Math.abs(wrap(dir - d.inp.aim)), `${kind} ${what} ${mode}`).toBeLessThan(most * DEG);
      }
    }
  }));

  it('hit: head and neck flinch away from the blow, the body by a tenth of that; without a direction nothing', () => each((kind) => {
    for (const from of [0, 90, 180, -90]) {
      const d = sim(kind), still = sim(kind);
      const h0 = d.mouth(), b0 = d.at(B.trunk1);
      // the blow travels `from` degrees off the dragon's facing (0: from behind, pushing ahead)
      d.inp.flags = FLAG.HURT; d.inp.hurtDir = d.inp.aim + from * DEG;
      still.inp.flags = FLAG.HURT; still.inp.hurtDir = null;
      let head = 0, body = 0, along = 0;
      for (let k = 0; k < 30; k++) {
        if (k === 6) { d.inp.flags = 0; still.inp.flags = 0; }
        d.step(FRAME); still.step(FRAME);
        const h = d.mouth(), b = d.at(B.trunk1);
        // the model frame of the anchors: front +x, right +z; the blow's way in it
        const hx = h[0] - h0[0], hz = h[2] - h0[2], way = [Math.cos(from * DEG), Math.sin(from * DEG)];
        if (Math.hypot(hx, hz) > head) { head = Math.hypot(hx, hz); along = (hx * way[0] + hz * way[1]) / (head || 1); }
        body = Math.max(body, Math.hypot(b[0] - b0[0], b[2] - b0[2]));
        const s = still.mouth();
        expect(Math.hypot(s[0] - h0[0], s[1] - h0[1], s[2] - h0[2]), kind).toBeLessThan(0.02);
      }
      expect(head, `${kind} ${from}`).toBeGreaterThan(0.25);
      expect(along, `${kind} ${from}`).toBeGreaterThan(0.7);
      expect(body, `${kind} ${from}`).toBeGreaterThan(head * 0.03); expect(body, `${kind} ${from}`).toBeLessThan(head * 0.2);
      d.run(1);
      const h = d.mouth();
      expect(Math.hypot(h[0] - h0[0], h[1] - h0[1], h[2] - h0[2]), kind).toBeLessThan(0.05);
    }
  }));

  it('dead: every glow is 0, the wings\' fold is 0, nothing is below the floor; reached from any pose, the neck falls last, the glow is gone after 1.5 s', () => each((kind) => {
    const skin = kind === 'red' ? buildDragonSkin(LOOKS.red, 0.09) : null, T = dragonTimes(kind);
    for (const from of [ANIM.Idle, ANIM.Bite, ANIM.Windup, ANIM.Breath]) {
      const d = sim(kind);
      if (from !== ANIM.Idle) { d.inp.anim = from; for (let k = 1; k <= 30; k++) { d.inp.animT = k / 60; d.step(FRAME); } }
      expect(d.pose.glow[0] + d.pose.glow[3], kind).toBeGreaterThan(0.2);
      const hips0 = d.at(B.hips)[1];
      d.inp.flags = FLAG.DEAD; d.inp.anim = ANIM.Idle; d.inp.animT = 0;
      let hipsDown = -1, headDown = -1, lowest = { y: Infinity, what: '' };
      const headRest = (): number => d.at(B.skull)[1];
      d.run(4, 60, (t) => {
        if (hipsDown < 0 && d.at(B.hips)[1] < hips0 - 0.25) hipsDown = t;
        if (headDown < 0 && headRest() < 0.8) headDown = t;
        if (Math.abs(t - 1.5) < 1e-6) for (let g = 0; g < 4; g++) expect(d.pose.glow[g], kind).toBeLessThan(1e-3);
        for (let b = 0; b < BONES; b++) if (d.at(b)[1] < lowest.y) lowest = { y: d.at(b)[1], what: `${BONE_DEFS[b][0]} at ${t.toFixed(2)}` };
      });
      expect(lowest.y, `${kind} ${lowest.what}`).toBeGreaterThan(-0.02);
      expect(hipsDown, kind).toBeGreaterThan(0); expect(headDown, kind).toBeGreaterThan(hipsDown + 0.3);
      for (let g = 0; g < 4; g++) expect(d.pose.glow[g], kind).toBe(0);
      for (const w of d.pose.wings) { expect(w.arm.fold, kind).toBeLessThan(1e-3); expect(w.tips.fold, kind).toBeLessThan(0.02); }
      expect(d.pose.jaw, kind).toBeLessThan(0.5);
      // the wings lie spread: their tips far out to the sides, near the floor
      for (const side of ['L', 'R']) { const k = d.at(B['wf0b' + side]); expect(Math.abs(k[0]), kind).toBeGreaterThan(1.6); expect(k[1], kind).toBeLessThan(0.6); }
      if (skin && from === ANIM.Idle) {
        const q: V3 = [0, 0, 0];
        let low = Infinity;
        for (const part of [skin.body, skin.wing]) for (let v = 0; v < part.position.length / 3; v++) {
          const p: V3 = [part.position[v * 3], part.position[v * 3 + 1], part.position[v * 3 + 2]];
          let y = 0, sum = 0;
          for (let j = 0; j < 4; j++) { const w = part.skinWeight[v * 4 + j]; if (w > 0) { y += onBone(d.out, part.skinIndex[v * 4 + j], p, q)[1] * w; sum += w; } }
          low = Math.min(low, y / sum);
        }
        expect(low).toBeGreaterThan(-0.12);
      }
    }
    // first seen dead: it lies there at once
    const mem = newDragonMem(kind, PER_TILE[kind]), p = dragonPose({ anim: ANIM.Idle, animT: 0, effects: 0, flags: FLAG.DEAD, aim: 1, look: 2, x: 3, z: 4 }, 0, mem);
    expect(p.glow[0] + p.glow[1] + p.glow[2] + p.glow[3]).toBe(0);
    expect(p.wings[0].arm.fold).toBeLessThan(1e-3);
    expect(T.ball).toBeGreaterThan(0);
  }));

  it('frozen holds every spring; so does stone; a chilled dragon moves as ever', () => {
    for (const fx of [EFFECT.Frozen, EFFECT.Petrified]) {
      const d = sim('red');
      d.inp.anim = ANIM.Bite;
      for (let k = 1; k <= 20; k++) { d.inp.animT = k / 60; d.inp.aim += 0.03; d.step(FRAME); }
      const bones = Float32Array.from(d.out), wings = JSON.stringify(d.pose.wings), mem = JSON.stringify(d.mem, (k, v) => (k === 'pose' ? undefined : ArrayBuffer.isView(v) ? Array.from(v as unknown as number[]) : v));
      d.inp.effects = 1 << fx;
      for (let k = 21; k <= 80; k++) { d.inp.animT = k / 60; d.inp.aim += 0.03; d.inp.x += 0.02; d.inp.look = k * 0.1; d.inp.flags = k < 40 ? FLAG.HURT : 0; d.inp.hurtDir = 1; d.step(FRAME); }
      expect(Array.from(d.out)).toEqual(Array.from(bones));
      const after = JSON.parse(JSON.stringify(d.mem, (k, v) => (k === 'pose' ? undefined : ArrayBuffer.isView(v) ? Array.from(v as unknown as number[]) : v)));
      const was = JSON.parse(mem);
      // every spring's place and speed stand (the turn's and the look's speeds are let go)
      for (const k of ['tailH', 'tailV', 'plant', 'swung', 'walk', 'face', 'bx', 'bz', 'head', 'neckA', 't', 'actT']) expect(after[k], k).toEqual(was[k]);
      expect(JSON.stringify(d.pose.wings)).toBe(wings);
    }
    const a = sim('red'), b = sim('red');
    b.inp.effects = 1 << EFFECT.Chilled;
    a.play(ANIM.Bite, 0.4); b.play(ANIM.Bite, 0.4);
    expect(Array.from(b.out)).toEqual(Array.from(a.out));
  });

  it('claws that start on long frames alternate their sides too', () => {
    const d = sim('red'), sides: number[] = [];
    for (let round = 0; round < 4; round++) {
      // (each frame is longer than the pose's longest step: every one of them shows its moment at once)
      d.inp.anim = ANIM.Melee;
      for (const t of [0.15, 0.3]) { d.inp.animT = t; d.step(0.15); }
      sides.push(d.mem.side);
      d.inp.anim = ANIM.Idle; d.inp.animT = 0; d.step(0.15);
    }
    expect(sides).toEqual([sides[0], -sides[0], sides[0], -sides[0]]);
  });

  it('a run of long frames keeps the unwrapped facing within a half turn', () => {
    const d = sim('red');
    for (let k = 0; k < 200; k++) { d.inp.aim = wrap(d.inp.aim + 2.5); d.step(0.5); expect(Math.abs(d.mem.turn)).toBeLessThanOrEqual(Math.PI + 1e-9); }
  });

  it('no NaN and no snap over every act of the page, at 60 and at 30 fps, for each kind', () => each((kind) => {
    /** Degrees: `CALM` a frame for the body's bones (a 60th of a second in an attack's follow-through); `QUICK` a 60th of a second for a leg's, and for any bone's while an attack's anim is sent (a strike is quick). */
    const CALM = 15, QUICK = 30;
    const leg = BONE_DEFS.map(([n]) => /^(blade|upperF|lowerF|wrist|footF|toesF|thigh|shin|ankle|footH|toesH)[LR]$/.test(n));
    for (const act of DRAGON_ACTS) for (const fps of [60, 30]) {
      const perTile = PER_TILE[kind], mem = newDragonMem(kind, perTile), set = dragonBones(kind), out = new Float32Array(BONES * 16), prev = new Float64Array(BONES * 9);
      const inp: BuiltIn = { anim: ANIM.Idle, animT: 0, effects: 0, flags: 0, aim: 0, look: 0.5, hurtDir: 2, x: 10, z: 10 };
      let worst = 0, name = '';
      const n = Math.round(6 * fps);
      for (let k = 0; k <= n; k++) {
        const s = dragonScript(act, k / fps, kind);
        inp.anim = s.anim; inp.animT = s.animT; inp.flags = s.flags;
        placeDragon(set, dragonPose(inp, k ? 1 / fps : 0, mem), out);
        for (let i = 0; i < out.length; i++) if (!Number.isFinite(out[i])) throw new Error(`${kind} ${act} ${fps}: not a number at ${k / fps}`);
        // `sent`: an attack's or the flight's anim is sent (a strike is quick). An attack that still runs out in the figure after its
        // anim is no longer sent is its follow-through: the calm bound as a speed (measured 8.6 degrees a 60th, the white tail's tip)
        const sent = s.anim !== ANIM.Idle || s.flags !== 0, through = !sent && (mem.act !== 0 || mem.old !== 0);
        if (k > 1) for (let b = 0; b < BONES; b++) {
          // the angle between this frame's turn and the last one's
          let tr = 0;
          for (let a = 0; a < 9; a++) tr += set.wr[b * 9 + a] * prev[b * 9 + a];
          // (the ribs scale the trunk's bones: their turn is read from the third column alone)
          const c = /^trunk/.test(BONE_DEFS[b][0]) ? set.wr[b * 9 + 6] * prev[b * 9 + 6] + set.wr[b * 9 + 7] * prev[b * 9 + 7] + set.wr[b * 9 + 8] * prev[b * 9 + 8] : (tr - 1) / 2;
          const deg = Math.acos(Math.max(-1, Math.min(1, c))) / DEG, bound = leg[b] || sent ? (QUICK * 60) / fps : through ? (CALM * 60) / fps : CALM;
          if (deg / bound > worst) { worst = deg / bound; name = `${BONE_DEFS[b][0]} ${deg.toFixed(1)} deg at ${(k / fps).toFixed(3)} s`; }
        }
        prev.set(set.wr);
      }
      expect(worst, `${kind} ${act} at ${fps} fps: ${name}`).toBeLessThan(1);
    }
  }));
});
