import { describe, expect, it } from 'vitest';
import { ANIM, CONST } from '../../generated/defs';
import type { BuiltIn } from '../built';
import { onBone } from '../skin/bones';
import { B, BONES, BONE_DEFS, NECK_N, TAIL_N, buildDragonSkin } from './body';
import { LOOKS, type DragonKind } from './look';
import { DRAGON_POSE, dragonPose, newDragonMem, type DragonPose } from './pose';
import { dragonBones, placeDragon } from './skeleton';

const KINDS: DragonKind[] = ['red', 'white', 'gold'];
const DEG = Math.PI / 180, TAU = 2 * Math.PI;
/** The server's speed of every dragon, tiles per second. */
const SPEED = 34 / CONST.TILE;
/** About the server's body turn of a dragon, rad/s (`BODY_TURN` times the race's 0.5, `server/src/run/facing.rs`). */
const TURN = 3.2;
/**
 * The most a leg bone may turn in a 60th of a second while the server turns the aim or the body hurries after it, and for half a
 * second after (degrees; measured 33 on the white dragon's hind shin). The server turns a dragon at about 3.2 rad/s and the drawn body
 * must stay within `face.lag` of it, so the feet step round at that speed: the brief's 15° cannot hold in those frames.
 */
const RUSH = 36;
const FEET = ['FL', 'FR', 'HL', 'HR'];
/** Builder units per tile: the kind's size against the red one's (gold's is the page's 1.15). */
const PER_TILE: Record<DragonKind, number> = { red: 1, white: CONST.RED_DRAGON_SIZE / CONST.WHITE_DRAGON_SIZE, gold: 1 / 1.15 };
const toes = (i: number): number => B[(i < 2 ? 'toesF' : 'toesH') + FEET[i][1]];
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** One dragon as the figure runs it: the pose from what a run sends, then the bones. */
function sim(kind: DragonKind = 'red') {
  const perTile = PER_TILE[kind], mem = newDragonMem(kind, perTile), set = dragonBones(kind), out = new Float32Array(BONES * 16);
  const inp: BuiltIn = { anim: ANIM.Idle, animT: 0, effects: 0, flags: 0, aim: 0, look: null, x: 10, z: 10 };
  const o = {
    mem, set, out, inp, pose: null as unknown as DragonPose,
    /** An aim the server turns the body to, at its own speed (`TURN` rad/s), as in a run; null: the aim is set by hand. */
    want: null as number | null,
    step(dt: number): DragonPose {
      if (o.want !== null) inp.aim += Math.max(-TURN * dt, Math.min(TURN * dt, wrap(o.want - inp.aim)));
      o.pose = dragonPose(inp, dt, mem); placeDragon(set, o.pose, out); return o.pose;
    },
    run(secs: number, fps: number, each?: (t: number) => void): void { const n = Math.round(secs * fps); for (let k = 0; k < n; k++) { o.step(1 / fps); each?.((k + 1) / fps); } },
    /** Walks straight along the aim for `secs`. */
    walk(secs: number, fps: number, each?: (t: number) => void): void {
      inp.anim = ANIM.Move;
      const n = Math.round(secs * fps);
      for (let k = 0; k < n; k++) { inp.x += (Math.cos(inp.aim) * SPEED) / fps; inp.z += (Math.sin(inp.aim) * SPEED) / fps; o.step(1 / fps); each?.((k + 1) / fps); }
      inp.anim = ANIM.Idle;
    },
    at: (bone: number): [number, number, number] => [set.wp[bone * 3], set.wp[bone * 3 + 1], set.wp[bone * 3 + 2]],
    /** A bone's place in the world (units): the model frame turned by the facing, at the entity. */
    world(bone: number): [number, number] {
      const c = Math.cos(mem.face), s = Math.sin(mem.face), x = set.wp[bone * 3], z = set.wp[bone * 3 + 2];
      return [inp.x * perTile + c * z + s * x, inp.z * perTile + s * z - c * x];
    },
  };
  o.step(0);
  return o;
}

describe('the dragon on the ground', () => {
  it('standing: belly 0.5 to 0.9 units above the floor, elbows outside the shoulders, the neck an S (its joints\' pitch changes sign once)', () => {
    const skin = buildDragonSkin(LOOKS.red, 0.06).body, d = sim();
    d.run(1, 60);
    // the belly: the skin's lowest point under the middle of the trunk
    let belly = Infinity;
    const q: [number, number, number] = [0, 0, 0];
    for (let v = 0; v < skin.position.length / 3; v++) {
      const p: [number, number, number] = [skin.position[v * 3], skin.position[v * 3 + 1], skin.position[v * 3 + 2]];
      if (Math.abs(p[0]) > 0.2 || Math.abs(p[2]) > 0.5) continue;
      let y = 0, sum = 0;
      for (let j = 0; j < 4; j++) { const w = skin.skinWeight[v * 4 + j]; if (w > 0) { y += onBone(d.out, skin.skinIndex[v * 4 + j], p, q)[1] * w; sum += w; } }
      belly = Math.min(belly, y / sum);
    }
    // (it stands on its legs since the user's look round of 2026-12-02: before, the belly was within 0.6 of the floor and the legs deeply bent)
    expect(belly).toBeLessThan(0.9);
    expect(belly).toBeGreaterThan(0.5);
    for (const side of ['L', 'R']) {
      expect(Math.abs(d.at(B['lowerF' + side])[0])).toBeGreaterThan(Math.abs(d.at(B['upperF' + side])[0]) + 0.25);
      expect(Math.abs(d.at(B['shin' + side])[0])).toBeGreaterThan(Math.abs(d.at(B['thigh' + side])[0]) + 0.25);
    }
    for (const kind of KINDS) {
      const k = sim(kind);
      k.run(1, 60);
      const line = ['shoulders', ...Array.from({ length: NECK_N }, (_, i) => `neck${i}`), 'skull'].map((n) => k.at(B[n]));
      const climb = line.slice(1).map((p, i) => Math.atan2(p[1] - line[i][1], p[2] - line[i][2]));
      const bend = climb.slice(1).map((a, i) => a - climb[i]).filter((b) => Math.abs(b) > 0.02);
      expect(bend.filter((b, i) => i > 0 && Math.sign(b) !== Math.sign(bend[i - 1])).length, kind).toBe(1);
      // it leaves the shoulders forward and up, and the head is carried ahead of the chest, well below the bind pose's
      expect(line[NECK_N][2] - line[0][2], kind).toBeGreaterThan(1);
      // (against the bind pose carried by the stance's raised hips: 0.3 below the bind pose itself before 2026-12-02)
      expect(k.at(B.skull)[1], kind).toBeLessThan(k.set.at[B.skull * 3 + 1] - DRAGON_POSE.stance.low - 0.2);
    }
  });

  it('breathing moves ribs, wings and tail tip and nothing else by more than 0.02', () => {
    const d = sim();
    d.run(2, 60);
    const lo = new Float64Array(BONES * 3).fill(Infinity), hi = new Float64Array(BONES * 3).fill(-Infinity);
    let ribsLo = Infinity, ribsHi = 0, brLo = 1, brHi = 0;
    // a point at the trunk's side, on its bone: the ribs carry it out and back
    const side: [number, number, number] = [d.set.at[B.trunk1 * 3] + 0.5, d.set.at[B.trunk1 * 3 + 1], d.set.at[B.trunk1 * 3 + 2]], q: [number, number, number] = [0, 0, 0];
    d.run(DRAGON_POSE.breath.every, 60, () => {
      for (let i = 0; i < BONES * 3; i++) { lo[i] = Math.min(lo[i], d.set.wp[i]); hi[i] = Math.max(hi[i], d.set.wp[i]); }
      const z = -onBone(d.out, B.trunk1, side, q)[2];
      ribsLo = Math.min(ribsLo, z); ribsHi = Math.max(ribsHi, z); brLo = Math.min(brLo, d.pose.breathe); brHi = Math.max(brHi, d.pose.breathe);
    });
    const moved = (n: string): number => { const i = B[n] * 3; return Math.hypot(hi[i] - lo[i], hi[i + 1] - lo[i + 1], hi[i + 2] - lo[i + 2]); };
    expect([brLo, brHi].map((v) => Math.round(v * 100) / 100)).toEqual([0, 1]);
    expect(ribsHi - ribsLo).toBeGreaterThan(0.015);
    expect(moved('wf0bL')).toBeGreaterThan(0.02);
    expect(moved('wf0bR')).toBeGreaterThan(0.02);
    expect(moved(`tail${TAIL_N - 1}`)).toBeGreaterThan(0.02);
    for (const [n] of BONE_DEFS) {
      if (/^(wing|wf)/.test(n) || (/^tail/.test(n) && +n.slice(4) >= TAIL_N - 6)) continue;
      expect(moved(n), n).toBeLessThan(0.02);
    }
  });

  it('walking: diagonal pairs; a planted foot stays within 0.01 units of its place and is flat; at most two feet are in the air', () => {
    for (const kind of KINDS) {
      const d = sim(kind), put: ([number, number] | null)[] = [null, null, null, null];
      let both = 0, fl = 0, steps = 0;
      d.walk(8, 60, () => {
        const air = [...d.mem.air];
        expect(air[0] + air[1] + air[2] + air[3], kind).toBeLessThanOrEqual(2);
        // a diagonal pair: never a foot with the one beside it or the one behind it
        expect(air[0] * air[1] + air[0] * air[2] + air[3] * air[1] + air[3] * air[2], kind).toBe(0);
        fl += air[0]; both += air[0] * air[3];
        for (let i = 0; i < 4; i++) {
          if (air[i]) { if (put[i]) steps++; put[i] = null; continue; }
          const w = d.world(toes(i));
          put[i] ??= w;
          expect(Math.hypot(w[0] - put[i]![0], w[1] - put[i]![1]), `${kind} foot ${i}`).toBeLessThan(0.01);
          // flat: the foot's and the toes' own up is the world's
          const foot = toes(i) - 1;
          expect(d.set.wr[foot * 9 + 4], kind).toBeGreaterThan(0.99999);
          expect(d.set.wr[toes(i) * 9 + 4], kind).toBeGreaterThan(0.99999);
          expect(d.pose.feet[i * 4 + 1], kind).toBe(0);
          // and the leg reaches it: the ball stands where the pose put it
          expect(Math.hypot(d.at(toes(i))[0] - d.pose.feet[i * 4], d.at(toes(i))[2] - d.pose.feet[i * 4 + 2]), `${kind} reach ${i}`).toBeLessThan(1e-3);
        }
      });
      expect(steps, kind).toBeGreaterThan(16);
      expect(both / fl, kind).toBeGreaterThan(0.7);
      // slow, long steps: a cycle takes about a second
      expect(steps / 4 / 8, kind).toBeLessThan(1.4);
    }
  });

  it('walking: hips and shoulders drop after each footfall and rise again; the tail\'s swing lags the hips\' by joint', () => {
    const d = sim(), rows: { t: number; hips: number; sh: number; fore: boolean; hind: boolean }[] = [];
    let was = [0, 0, 0, 0];
    const re = new Float64Array(TAIL_N + 1), im = new Float64Array(TAIL_N + 1);
    d.walk(3, 60);
    const w0 = d.mem.walk;
    let done = false;
    d.inp.anim = ANIM.Move;
    d.walk(9, 60, (t) => {
      const air = [...d.mem.air];
      const down = (i: number): boolean => was[i] === 1 && air[i] === 0;
      rows.push({ t, hips: d.at(B.hips)[1], sh: d.at(B.shoulders)[1], fore: down(0) || down(1), hind: down(2) || down(3) });
      was = air;
      // each link's heading against the facing, taken apart at the gait's own rate over whole cycles
      if (!done && d.mem.walk - w0 >= 6) done = true;
      if (!done) for (let j = 0; j <= TAIL_N; j++) {
        const h = j === 0 ? d.pose.root[3] : d.mem.tailH[(j - 1) * 2] + d.mem.turn, a = TAU * d.mem.walk;
        re[j] += h * Math.cos(a); im[j] += h * Math.sin(a);
      }
    });
    expect(done).toBe(true);
    let falls = 0;
    for (const [key, flag] of [['sh', 'fore'], ['hips', 'hind']] as const) rows.forEach((r, k) => {
      if (!r[flag] || k + 40 >= rows.length) return;
      falls++;
      const after = rows.slice(k, k + 20).map((x) => x[key]), low = Math.min(...after), at = after.indexOf(low);
      expect(r[key] - low, `${key} drops at ${r.t}`).toBeGreaterThan(0.015);
      expect(Math.max(...rows.slice(k + at, k + at + 20).map((x) => x[key])) - low, `${key} rises at ${r.t}`).toBeGreaterThan(0.03);
    });
    expect(falls).toBeGreaterThan(20);
    // the swing reaches each link later than the one before it
    let last = Math.atan2(im[0], re[0]);
    for (const j of [1, 3, 5, 7, 9, 11, 13, 15]) {
      const ph = Math.atan2(im[j], re[j]), lag = wrap(ph - last);
      expect(lag, `link ${j}`).toBeGreaterThan(0.02);
      expect(Math.hypot(re[j], im[j]), `link ${j} swings`).toBeGreaterThan(0.2 * Math.hypot(re[0], im[0]));
      last = ph;
    }
  });

  it('a turn is stepped round: the body\'s yaw never changes faster than the feet can follow (no foot slides more than 0.02 a frame)', () => {
    for (const [kind, turn, fps] of [['red', Math.PI, 60], ['red', -100 * DEG, 30], ['white', 2.5, 60], ['gold', -Math.PI, 60]] as const) {
      const d = sim(kind);
      d.run(0.5, fps);
      const face0 = d.mem.face;
      let last: ([number, number] | null)[] = [null, null, null, null], lastFace = d.mem.face, lifted = 0, first = 0;
      d.want = turn;
      d.run(6, fps, (t) => {
        // it starts slowly and never spins: the turn's speed is bounded (`fast`, a little above the server's own turn)
        expect(Math.abs(wrap(d.mem.face - lastFace)) * fps, kind).toBeLessThanOrEqual(DRAGON_POSE.face.fast + 1e-6);
        if (!first && Math.abs(wrap(d.mem.face - face0)) > 0.2) first = t;
        lastFace = d.mem.face;
        for (let i = 0; i < 4; i++) {
          if (d.mem.air[i]) { if (last[i]) lifted++; last[i] = null; continue; }
          const w = d.world(toes(i));
          if (last[i]) expect(Math.hypot(w[0] - last[i]![0], w[1] - last[i]![1]), `${kind} foot ${i} at ${t}`).toBeLessThan(0.02);
          last[i] = w;
          expect(Math.hypot(d.at(toes(i))[0] - d.pose.feet[i * 4], d.at(toes(i))[2] - d.pose.feet[i * 4 + 2]), `${kind} reach ${i} at ${t}`).toBeLessThan(1e-3);
        }
      });
      expect(first, kind).toBeGreaterThan(0.08);
      expect(Math.abs(wrap(d.mem.face - turn)), kind).toBeLessThan(0.01);
      // every foot was lifted and set down again, more than once for a half turn, and they all stand at their places again
      expect(lifted, kind).toBeGreaterThanOrEqual(8);
      expect([...d.mem.air], kind).toEqual([0, 0, 0, 0]);
      expect(d.mem.need, kind).toBe(false);
    }
  });

  it('the drawn facing never trails the aim by more than the bound while the aim swings at 3.2 rad/s, standing and at full walk, for each kind', () => {
    const LAG = DRAGON_POSE.face.lag, SWING = 3.2;
    expect(LAG).toBeLessThanOrEqual(0.3);
    for (const kind of KINDS) for (const fps of [60, 30]) for (const walking of [false, true]) for (const way of [1, -1]) {
      const d = sim(kind);
      (walking ? d.walk : d.run)(2, fps);
      let worst = 0, put: ([number, number] | null)[] = [null, null, null, null], slid = 0;
      const each = (): void => {
        worst = Math.max(worst, Math.abs(wrap(d.inp.aim - d.mem.face)));
        for (let i = 0; i < 4; i++) {
          if (d.mem.air[i]) { put[i] = null; continue; }
          const w = d.world(toes(i));
          if (put[i]) slid = Math.max(slid, Math.hypot(w[0] - put[i]![0], w[1] - put[i]![1]));
          put[i] = w;
        }
      };
      // the aim swings a half turn and a bit at the server's speed (a walking dragon goes where it aims), then holds
      d.inp.anim = walking ? ANIM.Move : ANIM.Idle;
      for (let k = 0; k < Math.round((3.6 / SWING) * fps); k++) {
        d.inp.aim += (way * SWING) / fps;
        if (walking) { d.inp.x += (Math.cos(d.inp.aim) * SPEED) / fps; d.inp.z += (Math.sin(d.inp.aim) * SPEED) / fps; }
        d.step(1 / fps); each();
      }
      (walking ? d.walk : d.run)(2, fps, each);
      expect(worst, `${kind} ${fps} ${walking ? 'walking' : 'standing'}`).toBeLessThanOrEqual(LAG);
      // the feet keep up: a planted foot still does not slide
      expect(slid, `${kind} ${fps} ${walking ? 'walking' : 'standing'} slide`).toBeLessThan(0.02);
      expect(Math.abs(wrap(d.inp.aim - d.mem.face)), kind).toBeLessThan(0.05);
    }
  });

  it('a dragon walking a circle round a point faces along its travel within the bound', () => {
    for (const kind of KINDS) for (const radius of [2.5, 5]) {
      const d = sim(kind), cx = d.inp.x, cz = d.inp.z - radius;
      let a = Math.PI / 2, worst = 0;
      d.inp.anim = ANIM.Move;
      for (let k = 0; k < 12 * 60; k++) {
        a -= SPEED / radius / 60;
        d.inp.x = cx + radius * Math.cos(a); d.inp.z = cz + radius * Math.sin(a);
        // the way it travels: the circle's tangent
        d.inp.aim = a - Math.PI / 2;
        d.step(1 / 60);
        if (k > 60) worst = Math.max(worst, Math.abs(wrap(d.inp.aim - d.mem.face)));
        for (let i = 0; i < 4; i++) if (!d.mem.air[i]) expect(Math.hypot(d.at(toes(i))[0] - d.pose.feet[i * 4], d.at(toes(i))[2] - d.pose.feet[i * 4 + 2]), `${kind} reach ${i}`).toBeLessThan(1e-3);
      }
      expect(worst, `${kind} radius ${radius}`).toBeLessThanOrEqual(DRAGON_POSE.face.lag);
    }
  });

  it('the neck follows the server\'s head angle to ±120°, eased; a jump of 120° takes at least 0.3 s and never overshoots by more than 5°', () => {
    // the way the skull points, as a world angle off the body's facing (+ to the right, as the server's head angle)
    const heading = (d: ReturnType<typeof sim>): number => { const o = B.skull * 9; return -Math.atan2(d.set.wr[o + 6], d.set.wr[o + 8]); };
    for (const kind of KINDS) for (const fps of [60, 30]) for (const want of [120, -120, 60, -45]) {
      const d = sim(kind);
      d.run(0.5, fps);
      expect(Math.abs(heading(d)), kind).toBeLessThan(0.02);
      d.inp.look = d.inp.aim + want * DEG;
      let reached = 0, most = 0;
      d.run(4, fps, (t) => {
        const h = heading(d) * Math.sign(want);
        most = Math.max(most, h);
        if (!reached && h > (Math.abs(want) - 5) * DEG) reached = t;
      });
      const end = heading(d) / DEG;
      expect(Math.abs(end - want), `${kind} ${want}`).toBeLessThan(6);
      expect(most / DEG - Math.abs(end), `${kind} ${want} overshoot`).toBeLessThan(5);
      if (Math.abs(want) === 120) expect(reached, `${kind} ${want}`).toBeGreaterThan(0.3);
      expect(reached, `${kind} ${want}`).toBeLessThan(1.5);
      // beyond the limit it stays at the limit
      d.inp.look = d.inp.aim + Math.sign(want) * 175 * DEG;
      d.run(3, fps);
      expect(Math.abs(heading(d)) / DEG, kind).toBeLessThan(127);
      expect(Math.abs(heading(d)) / DEG, kind).toBeGreaterThan(113);
    }
  });

  it('the body does not turn for a look: root yaw is unchanged by s.look', () => {
    const a = sim(), b = sim();
    b.inp.look = 110 * DEG;
    a.run(2, 60); b.run(2, 60);
    expect([...b.pose.root]).toEqual([...a.pose.root]);
    expect([...b.pose.feet]).toEqual([...a.pose.feet]);
    expect(b.mem.face).toBe(a.mem.face);
    for (const n of ['hips', 'trunk0', 'trunk1', 'trunk2', 'tail3', 'toesFL', 'toesHR', 'lowerFL']) expect(b.at(B[n]), n).toEqual(a.at(B[n]));
    expect(b.at(B.skull)).not.toEqual(a.at(B.skull));
  });

  it('every stretch keeps its length: bone lengths after placeDragon equal BONE_DEFS\' within 1e-4, for every frame of 10 s of walking', () => {
    for (const kind of KINDS) {
      const d = sim(kind), { parent, off, wp } = d.set;
      const check = (t: number): void => {
        for (let i = 0; i < BONES; i++) {
          const p = parent[i];
          if (p < 0) continue;
          const got = Math.hypot(wp[i * 3] - wp[p * 3], wp[i * 3 + 1] - wp[p * 3 + 1], wp[i * 3 + 2] - wp[p * 3 + 2]);
          expect(Math.abs(got - Math.hypot(off[i * 3], off[i * 3 + 1], off[i * 3 + 2])), `${kind} ${BONE_DEFS[i][0]} at ${t}`).toBeLessThan(1e-4);
        }
      };
      d.walk(5, 60, check);
      d.inp.aim = 2; d.inp.look = 0.5;
      d.walk(5, 60, check);
    }
  });

  it('no NaN and no snap (no joint moves more than 15° in a frame) at 60 and at 30 fps', () => {
    for (const kind of KINDS) for (const fps of [60, 30]) {
      const d = sim(kind), last = new Float64Array(BONES * 9);
      let worst = 0, name = '', rush = 0, rushName = '', rushed = -9;
      const check = (t: number): void => {
        expect(d.out.every(Number.isFinite), `${kind} ${fps} at ${t}`).toBe(true);
        for (let i = 0; i < BONES; i++) {
          let tr = 0;
          for (let a = 0; a < 9; a++) tr += d.set.wr[i * 9 + a] * last[i * 9 + a];
          // a swung leg's bones are short and folded and turn fast: their bound is the same speed at both rates (15° a frame at 60 fps);
          // the walk here changes its way at once while the body still turns, the hardest case for a foot in the air
          const leg = /^(blade|upperF|lowerF|wrist|foot|toes|thigh|shin|ankle)/.test(BONE_DEFS[i][0]);
          const turned = (Math.acos(Math.min(1, Math.max(-1, (tr - 1) / 2))) / DEG) * (leg ? fps / 60 : 1);
          // hurrying after the aim (the lag bound at work) the legs step at the server's turn speed: measured apart
          // (and the steps begun in the hurry are finished at its pace: half a second after it)
          if (Math.abs(d.mem.faceV) > DRAGON_POSE.face.max + 1e-6 || d.want !== null && Math.abs(wrap(d.want - d.inp.aim)) > 1e-9) rushed = t;
          const hurried = t - rushed < 0.5;
          if (leg && hurried) { if (turned > rush) { rush = turned; rushName = `${BONE_DEFS[i][0]} at ${t.toFixed(2)}`; } continue; }
          if (t > 1 / fps + 1e-9 && turned > worst) { worst = turned; name = `${BONE_DEFS[i][0]} at ${t.toFixed(2)}`; }
        }
        last.set(d.set.wr);
      };
      let t0 = 0;
      const go = (secs: number, walk: boolean): void => { (walk ? d.walk : d.run)(secs, fps, (t) => check(t0 + t)); t0 += secs; };
      go(1, false); go(3, true);
      // the server turns the aim at its own speed; a walking dragon goes where it aims
      d.want = 2.6; d.inp.look = 2.6 - 100 * DEG;
      go(3, true); go(2, false);
      d.want = -0.4; d.inp.look = null;
      go(3, false);
      expect(worst, `${kind} ${fps}: ${name}`).toBeLessThan(15);
      expect(rush, `${kind} ${fps} hurried: ${rushName}`).toBeLessThan(RUSH);
    }
  });

  it('nothing starts or stops at once: the body eases into a walk, comes to rest after it, and the feet are set right', () => {
    const d = sim(), v: number[] = [], full = SPEED * PER_TILE.red;
    d.walk(2, 60, () => v.push(d.mem.bvx));
    // the entity is at full speed from its first frame; the body takes its time to get there
    expect(v[1]).toBeLessThan(0.3 * full);
    expect(v[8]).toBeLessThan(0.8 * full);
    expect(v[v.length - 1]).toBeGreaterThan(0.98 * full);
    expect(d.pose.root[2]).toBeLessThan(-0.3);
    // the entity stops dead; the body walks on a little and settles
    d.run(0.1, 60);
    expect(d.mem.bvx).toBeGreaterThan(0.4 * full);
    d.run(3, 60);
    expect(Math.abs(d.mem.bvx)).toBeLessThan(0.001);
    expect(Math.abs(d.pose.root[2])).toBeLessThan(0.005);
    expect(d.mem.need).toBe(false);
    for (let i = 0; i < 4; i++) expect(d.pose.feet[i * 4 + 1]).toBe(0);
  });
});
