import { describe, expect, it } from 'vitest';
import { ANIM, CONST, FLAG, HITBOX, KIND } from '../../generated/defs';
import type { BuiltIn } from '../built';
import { onBone } from '../skin/bones';
import { B, BONES, BONE_DEFS, NECK_N, buildDragonSkin, hardOf, restPoints } from './body';
import { LOOKS, type DragonKind } from './look';
import { DRAGON_FLIGHT, DRAGON_POSE, dragonPose, dragonTimes, newDragonMem, type DragonPose } from './pose';
import { dragonBones, placeDragon } from './skeleton';
import { BEAT } from './wing';

const KINDS: DragonKind[] = ['red', 'white', 'gold'];
const DEG = Math.PI / 180, FRAME = 1 / 60, UP = FLAG.AIRBORNE;
const PER_TILE: Record<DragonKind, number> = { red: 1, white: CONST.RED_DRAGON_SIZE / CONST.WHITE_DRAGON_SIZE, gold: 1 / 1.15 };
/** The server's flight lift of a kind in builder units (gold's is the red one's: its unit carries its size). */
const LIFT: Record<DragonKind, number> = { red: HITBOX[KIND.RedDragon].lift / CONST.TILE, gold: HITBOX[KIND.RedDragon].lift / CONST.TILE, white: (HITBOX[KIND.WhiteDragon].lift * PER_TILE.white) / CONST.TILE };
const FEET = ['toesFL', 'toesFR', 'toesHL', 'toesHR'];
type V3 = [number, number, number];
const each = (f: (kind: DragonKind) => void): void => { for (const k of KINDS) f(k); };

/** One dragon as the figure runs it; heights are the world's (the pose's lift added, as the view adds it). */
function sim(kind: DragonKind = 'red', settle = true) {
  const mem = newDragonMem(kind, PER_TILE[kind]), set = dragonBones(kind), out = new Float32Array(BONES * 16), rest = restPoints(LOOKS[kind]);
  const inp: BuiltIn = { anim: ANIM.Idle, animT: 0, effects: 0, flags: 0, aim: 0, look: null, hurtDir: null, x: 10, z: 10 };
  const o = {
    mem, set, out, inp, pose: null as unknown as DragonPose, t: 0,
    step(dt: number): DragonPose { o.t += dt; o.pose = dragonPose(inp, dt, mem); placeDragon(set, o.pose, out); return o.pose; },
    /** Keeps what is sent for `secs`. */
    run(secs: number, fps = 60, every?: (t: number) => void): void { const n = Math.round(secs * fps); for (let k = 0; k < n; k++) { o.step(1 / fps); every?.((k + 1) / fps); } },
    /** Sends `anim` from its start for `secs` (the anim's clock is `t`) with `flags`, then idles with `after`. */
    play(anim: number, secs: number, flags: number, after: number, fps = 60, every?: (t: number) => void): void {
      inp.anim = anim; inp.flags = flags;
      const n = Math.round(secs * fps);
      for (let k = 1; k <= n; k++) { inp.animT = k / fps; o.step(1 / fps); every?.(k / fps); }
      inp.anim = ANIM.Idle; inp.animT = 0; inp.flags = after;
    },
    /** Takes off and hovers until the climb is done and the beat is steady. */
    hover(): void { o.play(ANIM.TakeOff, CONST.DRAGON_TAKEOFF, 0, UP); o.run(4); },
    at: (bone: number): V3 => [set.wp[bone * 3], set.wp[bone * 3 + 1] + o.pose.lift, set.wp[bone * 3 + 2]],
    /** A finger's tip: past its knuckle, along its outer bone (the bone's own length again and a bit, as the skin's finger is). */
    tip(i: number, side: string): V3 {
      const b = B[`wf${i}b${side}`], off = set.off, wr = set.wr, k = o.at(b), q = b * 3, r = b * 9, s = 1.22;
      return [k[0] + s * (wr[r] * off[q] + wr[r + 3] * off[q + 1] + wr[r + 6] * off[q + 2]), k[1] + s * (wr[r + 1] * off[q] + wr[r + 4] * off[q + 1] + wr[r + 7] * off[q + 2]), k[2] + s * (wr[r + 2] * off[q] + wr[r + 5] * off[q + 1] + wr[r + 8] * off[q + 2])];
    },
    mouth: (): V3 => { const m = onBone(out, B.jaw, rest.mouth, [0, 0, 0]); return [m[0], m[1] + o.pose.lift, m[2]]; },
    chest: (): V3 => { const m = onBone(out, B.trunk2, rest.chest, [0, 0, 0]); return [m[0], m[1] + o.pose.lift, m[2]]; },
    /** The lowest of the four balls of the feet above where it stands at rest. */
    feet: (): number => Math.min(...FEET.map((n, i) => o.at(B[n])[1] - stood[i])),
  };
  o.step(0);
  if (settle) o.run(1);
  const stood = FEET.map((n) => o.at(B[n])[1]);
  return o;
}
/** The distance from `p` to the stretch from `a` to `b`. */
function toStretch(p: V3, a: V3, b: V3): number {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = d[0] * d[0] + d[1] * d[1] + d[2] * d[2] || 1;
  const u = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / l));
  return Math.hypot(p[0] - a[0] - d[0] * u, p[1] - a[1] - d[1] * u, p[2] - a[2] - d[2] * u);
}

describe('the dragon\'s flight', () => {
  it('the take-off\'s lowest hips come before its first rise, and the rise starts slowly (under a fifth of the height in the first half); the climb goes on after the server\'s time', () => each((kind) => {
    const d = sim(kind), T = CONST.DRAGON_TAKEOFF, h0 = d.at(B.hips)[1], h: number[] = [];
    d.play(ANIM.TakeOff, T, 0, UP, 60, () => h.push(d.at(B.hips)[1] - h0));
    d.run(4, 60, () => h.push(d.at(B.hips)[1] - h0));
    const top = h[h.length - 1], low = h.indexOf(Math.min(...h)), rise = h.findIndex((v) => v > 0.05);
    // a deep crouch in the first third
    expect(h[low], kind).toBeLessThan(-0.15);
    expect((low + 1) * FRAME, kind).toBeLessThan(T / 3 + 0.05);
    expect(low, kind).toBeLessThan(rise);
    expect(top, kind).toBeGreaterThan(LIFT[kind] - 0.4); expect(top, kind).toBeLessThan(LIFT[kind] + 0.4);
    expect(Math.max(...h.slice(0, Math.round(T * 30))), kind).toBeLessThan(top / 5);
    // at the server's time it is off the floor and well short of the hover's height: it climbs on
    const atT = h[Math.round(T * 60) - 1];
    expect(atT, kind).toBeGreaterThan(0.2); expect(atT, kind).toBeLessThan(0.6 * top);
    expect(d.pose.lift, kind).toBeCloseTo(LIFT[kind], 3);
    // and never falls back by more than a beat's sag on the way up
    for (let k = 1; k < h.length; k++) expect(h[k], `${kind} at ${k}`).toBeGreaterThan(Math.max(...h.slice(Math.max(0, k - 60), k)) - 0.45);
  }));

  it('the take-off is one hard down stroke: the wings are open and up when the legs push, and down at the server\'s time', () => each((kind) => {
    const d = sim(kind), T = CONST.DRAGON_TAKEOFF, tip: number[] = [], feet: number[] = [];
    d.play(ANIM.TakeOff, T, 0, UP, 60, () => { tip.push(d.tip(0, 'L')[1] - d.at(B.shoulders)[1]); feet.push(d.feet()); });
    const third = Math.round((T / 3) * 60);
    expect(d.pose.wings[0].tips.fold, kind).toBeLessThan(0.15);
    expect(tip[third], kind).toBeGreaterThan(0.5);
    expect(tip[tip.length - 1], kind).toBeLessThan(tip[third] - 2);
    // the feet stand through the crouch and the push and are off the floor at the end
    expect(Math.max(...feet.slice(0, third + 6).map(Math.abs)), kind).toBeLessThan(0.02);
    expect(feet[feet.length - 1], kind).toBeGreaterThan(0.05);
  }));

  it('the flight\'s beat phase never jumps, from take-off through hover to landing', () => each((kind) => {
    for (const fps of [60, 30]) {
      const d = sim(kind);
      let last = d.pose.beat, most = 0, turned = 0;
      const check = (): void => {
        const dp = d.pose.beat - last - Math.round(d.pose.beat - last);
        expect(d.pose.beat, kind).toBeGreaterThanOrEqual(0); expect(d.pose.beat, kind).toBeLessThan(1);
        expect(dp, `${kind} ${fps}`).toBeGreaterThan(-1e-9);
        // (once the wings are folded away the phase runs out to the top of a stroke at three times the pace: nothing shows it)
        most = Math.max(most, d.mem.ww > 0 ? dp : dp / 3); turned += dp; last = d.pose.beat;
      };
      d.play(ANIM.TakeOff, CONST.DRAGON_TAKEOFF, 0, UP, fps, check);
      d.run(3, fps, check);
      d.play(ANIM.Breath, 1.5, UP, UP, fps, check);
      d.run(1, fps, check);
      d.play(ANIM.Land, CONST.DRAGON_LAND, UP, 0, fps, check);
      d.run(2, fps, check);
      expect(most, `${kind} ${fps}`).toBeLessThan((1.5 * BEAT.rate) / fps);
      expect(turned, kind).toBeGreaterThan(5);
    }
  }));

  it('in the air the outer wing joints lag the arm (the lags of dragon/wing.ts)', () => each((kind) => {
    const d = sim(kind);
    d.hover();
    // the top of each part's stroke over two beats, as a share of the beat
    const top = { arm: { v: -9, p: 0 }, hand: { v: -9, p: 0 }, tips: { v: -9, p: 0 } }, bones = { elbow: { v: -9, p: 0 }, wrist: { v: -9, p: 0 }, tip: { v: -9, p: 0 } };
    let turned = 0, last = d.pose.beat;
    d.run(2 / BEAT.rate, 240, () => {
      turned += d.pose.beat - last - Math.round(d.pose.beat - last); last = d.pose.beat;
      if (turned > 1) return;
      const w = d.pose.wings[0];
      for (const k of ['arm', 'hand', 'tips'] as const) if (w[k].raise > top[k].v) top[k] = { v: w[k].raise, p: turned };
      // and on the bones: the elbow, the wrist and the leading finger's tip against the shoulder
      const s = d.at(B.wing1L)[1], y = { elbow: d.at(B.wing2L)[1] - s, wrist: d.at(B.wf0aL)[1] - s, tip: d.tip(0, 'L')[1] - s };
      for (const k of ['elbow', 'wrist', 'tip'] as const) if (y[k] > bones[k].v) bones[k] = { v: y[k], p: turned };
    });
    const lag = (a: number, b: number): number => { const x = b - a; return x - Math.round(x); };
    expect(lag(top.arm.p, top.hand.p), kind).toBeCloseTo(BEAT.lag[1], 1.5);
    expect(lag(top.arm.p, top.tips.p), kind).toBeCloseTo(BEAT.lag[2], 1.5);
    expect(BEAT.lag[1], kind).toBeGreaterThan(0.03); expect(BEAT.lag[2], kind).toBeGreaterThan(BEAT.lag[1] + 0.03);
    expect(lag(bones.elbow.p, bones.wrist.p), kind).toBeGreaterThan(0.01);
    expect(lag(bones.wrist.p, bones.tip.p), kind).toBeGreaterThan(0.02);
    // and the wing is bent by it: the tip is further through its stroke than the wrist is through its own
    expect(top.tips.v, kind).toBeGreaterThan(top.arm.v);
  }));

  it('the body\'s height in the hover falls between strokes and rises with each, by 0.1 to 0.4 units', () => each((kind) => {
    const d = sim(kind);
    d.hover();
    const h: number[] = [], ph: number[] = [];
    d.run(3 / BEAT.rate, 120, () => { h.push(d.at(B.hips)[1]); ph.push(d.pose.beat); });
    const range = Math.max(...h) - Math.min(...h);
    expect(range, kind).toBeGreaterThan(0.1); expect(range, kind).toBeLessThan(0.4);
    // one rise and one fall a beat
    let ups = 0;
    for (let k = 2; k < h.length; k++) if (h[k - 1] - h[k - 2] <= 0 && h[k] - h[k - 1] > 0) ups++;
    expect(ups, kind).toBeGreaterThanOrEqual(2); expect(ups, kind).toBeLessThanOrEqual(4);
    // it rises through the down stroke (with a lag: it is still falling when the stroke starts) and is highest after its bottom
    const at = (p: number): number => { let best = 0; for (let k = 0; k < h.length / 3; k++) if (Math.abs(ph[k] - p) < Math.abs(ph[best] - p)) best = k; return h[best]; };
    expect(at(BEAT.down), kind).toBeGreaterThan(at(0.02) + 0.05);
    const hi = ph[h.indexOf(Math.max(...h))], lo = ph[h.indexOf(Math.min(...h))];
    expect(hi, kind).toBeGreaterThan(BEAT.down); expect(hi, kind).toBeLessThan(BEAT.down + 0.3);
    expect(lo, kind).toBeGreaterThan(0.02); expect(lo, kind).toBeLessThan(BEAT.down - 0.1);
    // the lift is the mean height (the server's), the bob is in the hips
    expect(d.pose.lift, kind).toBeCloseTo(LIFT[kind], 3);
    expect(d.pose.fly, kind).toBeCloseTo(1, 3);
  }));

  it('the wings stay clear of the neck and the spines over a whole beat (at least 0.2 units)', { timeout: 60_000 }, () => each((kind) => {
    const d = sim(kind);
    d.hover();
    // The real shapes of the kind. The neck's thickness about each of its stretches: the furthest a point of the (coarse) skin that
    // hangs mostly on that stretch's bone stands off it, at rest. The spines: every thorn of `hardOf`, root to tip, carried by its bone.
    const skin = buildDragonSkin(LOOKS[kind], 0.09).body, rest = d.set.at, joint = (b: number): V3 => [rest[b * 3], rest[b * 3 + 1], rest[b * 3 + 2]];
    const neckBones = [...Array.from({ length: NECK_N }, (_, i) => B[`neck${i}`]), B.skull], thick = new Array<number>(NECK_N).fill(0);
    for (let v = 0; v < skin.position.length / 3; v++) {
      let most = 0;
      for (let j = 1; j < 4; j++) if (skin.skinWeight[v * 4 + j] > skin.skinWeight[v * 4 + most]) most = j;
      const i = neckBones.indexOf(skin.skinIndex[v * 4 + most]);
      if (i < 0 || i >= NECK_N) continue;
      thick[i] = Math.max(thick[i], toStretch([skin.position[v * 3], skin.position[v * 3 + 1], skin.position[v * 3 + 2]], joint(neckBones[i]), joint(neckBones[i + 1])));
    }
    const thorns = hardOf(LOOKS[kind]).filter((h) => h.kind === 'thorn');
    expect(thorns.length, kind).toBeGreaterThan(10);
    for (const t of thick) { expect(t, kind).toBeGreaterThan(0.15); expect(t, kind).toBeLessThan(1.2); }
    /** A point of the rest shape as its bone carries it now, in the bones' frame (x left, z ahead), at its height in the world. */
    const q: V3 = [0, 0, 0], carried = (bone: number, p: readonly number[]): V3 => { onBone(d.out, bone, p as V3, q); return [-q[2], q[1] + d.pose.lift, q[0]]; };
    let neck = Infinity, spines = Infinity, what = '', where = '';
    const look = (): void => {
      const line = neckBones.map((b) => d.at(b)), segs = thorns.map((h): [V3, V3, number] => [carried(B[h.bone], h.root), carried(B[h.bone], h.tip), Math.max(h.rad[0][0], h.rad[0][1])]);
      for (const side of ['L', 'R']) {
        const wrist = d.at(B['wf0a' + side]), pts: [string, V3][] = [['elbow', d.at(B['wing2' + side])], ['wrist', wrist]];
        // along every finger: the wrist's half, the knuckle, the outer half, the tip
        for (let i = 0; i < 4; i++) {
          const k = d.at(B[`wf${i}b${side}`]), tip = d.tip(i, side), mid = (a: V3, b: V3, u: number): V3 => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
          pts.push([`finger${i} inner`, mid(wrist, k, 0.5)], [`knuckle${i}`, k], [`finger${i} third`, mid(k, tip, 0.33)], [`finger${i} outer`, mid(k, tip, 0.67)], [`tip${i}`, tip]);
        }
        for (const [n, p] of pts) {
          for (let i = 0; i < NECK_N; i++) { const v = toStretch(p, line[i], line[i + 1]) - thick[i]; if (v < neck) { neck = v; what = `${n}${side} at neck${i}`; } }
          // (the elbow rides on the withers between the spines: it is the wing's root)
          if (n !== 'elbow') for (let s = 0; s < segs.length; s++) { const v = toStretch(p, segs[s][0], segs[s][1]) - segs[s][2]; if (v < spines) { spines = v; where = `${n}${side} at ${thorns[s].name} on ${thorns[s].bone}`; } }
        }
      }
    };
    d.run(2 / BEAT.rate, 120, look);
    // also while it breathes and while it flies ahead and turns
    d.play(ANIM.Breath, 1.6, UP, UP, 60, look);
    d.run(1.5, 60, () => { d.inp.x += 2 * FRAME; d.inp.aim += 1.5 * FRAME; look(); });
    // (the frames agree: a spine's root is carried to its own bone's joint, no further off than the body is thick)
    for (const h of thorns) { const r = carried(B[h.bone], h.root), j = d.at(B[h.bone]); expect(Math.hypot(r[0] - j[0], r[1] - j[1], r[2] - j[2]), `${kind} ${h.name} on ${h.bone}`).toBeLessThan(1.6); }
    // Measured: the neck's skin 1.27 (red), 0.99 (white), 1.29 (gold) units, nearest the elbow at the neck's root; a spine 0.96, 1.03,
    // 0.92 units, nearest a finger's tip at a spine of the hanging tail.
    expect(neck, `${kind} ${what}`).toBeGreaterThan(0.2);
    expect(spines, `${kind} ${where}`).toBeGreaterThan(0.2);
  }));

  it('landing: the feet touch within one frame of DRAGON_LAND, the hips\' lowest point comes after it, then a second dip of less than half the first', () => each((kind) => {
    const d = sim(kind), T = CONST.DRAGON_LAND, stand = d.at(B.hips)[1];
    d.hover();
    const h: number[] = [], feet: number[] = [];
    const note = (): void => { h.push(d.at(B.hips)[1] - stand); feet.push(d.feet()); };
    d.play(ANIM.Land, T, UP, 0, 60, note);
    d.run(4, 60, note);
    const n = Math.round(T * 60), touch = feet.findIndex((v) => v < 0.02);
    // (frame k is the time (k + 1) / 60)
    expect(Math.abs(touch + 1 - n), `${kind}: the feet touch at frame ${touch + 1}`).toBeLessThanOrEqual(1);
    for (let k = touch; k < feet.length; k++) expect(Math.abs(feet[k]), `${kind} at ${k}`).toBeLessThan(0.02);
    // every foot is down with the first
    for (const f of FEET) expect(d.at(B[f])[1], kind).toBeLessThan(0.6);
    const low = h.indexOf(Math.min(...h));
    expect(low + 1, kind).toBeGreaterThan(n + 3); expect((low + 1) * FRAME, kind).toBeLessThan(T + 0.6);
    expect(h[low], kind).toBeLessThan(-0.2);
    // it comes up again and settles a second time, smaller
    let up = low;
    while (up + 1 < h.length && h[up + 1] >= h[up]) up++;
    let second = up;
    while (second + 1 < h.length && h[second + 1] <= h[second]) second++;
    expect(up, kind).toBeGreaterThan(low + 10);
    const rest = h[h.length - 1], dip2 = h[up] - h[second];
    expect(Math.abs(rest), kind).toBeLessThan(0.03);
    expect(dip2, kind).toBeGreaterThan(0.03); expect(rest - h[second], kind).toBeGreaterThan(0.02);
    expect(rest - h[second], kind).toBeLessThan(0.5 * (rest - h[low]));
    // it stands as it stood: on the floor, the wings folded
    expect(d.pose.lift, kind).toBe(0); expect(d.pose.fly, kind).toBe(0);
    // the beat has run out at the top of a stroke: the next take-off's one stroke starts there
    expect(d.pose.beat, kind).toBe(0);
    for (const w of d.pose.wings) for (const part of [w.arm, w.hand, w.tips]) expect(part.fold, kind).toBeGreaterThan(0.98 - DRAGON_POSE.relax);
  }));

  it('landing: the wings are held up and back, and the tail comes down after the feet', () => each((kind) => {
    const d = sim(kind), T = CONST.DRAGON_LAND;
    d.hover();
    let sweep = 0, tipUp = -9, tail0 = 0;
    d.play(ANIM.Land, T, UP, 0, 60, (t) => {
      if (t > 0.5 * T) { sweep = Math.max(sweep, d.pose.wings[0].hand.sweep); tipUp = Math.max(tipUp, d.tip(0, 'L')[1] - d.at(B.shoulders)[1]); }
      tail0 = d.at(B[`tail${6}`])[1];
    });
    expect(sweep, kind).toBeGreaterThan(0.1);
    expect(tipUp, kind).toBeGreaterThan(0.5);
    // at the touch the tail is still in the air; it lies soon after
    expect(tail0, kind).toBeGreaterThan(0.6);
    d.run(1.2);
    // (the hips stand 0.34 higher since 2026-12-02, so the tail slopes down from further up: this joint lay under 0.6 before)
    expect(d.at(B.tail6)[1], kind).toBeLessThan(0.75);
  }));

  it('a landing called off over a hole climbs back to the hover without a jump', () => each((kind) => {
    // (the server: a landing that ends over a hole does not touch down; the phase goes back to the air, AIRBORNE stays, the next anim is Move)
    const d = sim(kind), T = CONST.DRAGON_LAND;
    d.hover();
    let last = d.at(B.hips)[1], most = 0, low = Infinity, feet = Infinity;
    const note = (): void => { const h = d.at(B.hips)[1]; most = Math.max(most, Math.abs(h - last)); low = Math.min(low, h); feet = Math.min(feet, d.feet()); last = h; };
    d.play(ANIM.Land, T, UP, UP, 60, note);
    const down = d.at(B.hips)[1], lift = d.pose.lift;
    expect(lift, kind).toBeLessThan(0.05);
    d.inp.anim = ANIM.Move;
    d.step(FRAME); note();
    // the next frame goes on from there: the lift and the hips have moved by a frame's worth, no more
    expect(Math.abs(d.pose.lift - lift), kind).toBeLessThan(0.02);
    expect(Math.abs(d.at(B.hips)[1] - down), kind).toBeLessThan(0.03);
    d.run(4, 60, note);
    // (the landing's own descent is the fastest the hips move: about 0.07 units a frame)
    expect(most, kind).toBeLessThan(0.09);
    expect(low, kind).toBeGreaterThan(down - 0.1);
    expect(feet, kind).toBeGreaterThan(-0.02);
    expect(d.pose.lift, kind).toBeCloseTo(LIFT[kind], 3); expect(d.pose.fly, kind).toBe(1);
    expect(d.feet(), kind).toBeGreaterThan(1.5);
  }));

  it('no snap in the flight: body bones turn at most 15 degrees a frame and the hips\' height steps by at most a landing\'s, from take-off through hover and landing and through a landing called off', () => each((kind) => {
    const leg = BONE_DEFS.map(([n]) => /^(blade|upperF|lowerF|wrist|footF|toesF|thigh|shin|ankle|footH|toesH)[LR]$/.test(n));
    for (const fps of [60, 30]) {
      const d = sim(kind), prev = Float64Array.from(d.set.wr);
      let bone = 0, name = '', quick = 0, quickName = '', legs = 0, step = 0, last = d.at(B.hips)[1], t = 0;
      const note = (): void => {
        t += 1 / fps;
        for (let b = 0; b < BONES; b++) {
          let tr = 0;
          for (let a = 0; a < 9; a++) tr += d.set.wr[b * 9 + a] * prev[b * 9 + a];
          // (the ribs scale the trunk's bones: their turn is read from the third column alone)
          const c = /^trunk/.test(BONE_DEFS[b][0]) ? d.set.wr[b * 9 + 6] * prev[b * 9 + 6] + d.set.wr[b * 9 + 7] * prev[b * 9 + 7] + d.set.wr[b * 9 + 8] * prev[b * 9 + 8] : (tr - 1) / 2;
          // degrees a 60th of a second
          const deg = (Math.acos(Math.max(-1, Math.min(1, c))) / DEG) * (fps / 60);
          // (the take-off's anim is the one quick part: the wings are thrown open in its first third and beat down hard in the rest)
          if (leg[b]) legs = Math.max(legs, deg);
          else if (d.inp.anim === ANIM.TakeOff) { if (deg > quick) { quick = deg; quickName = `${BONE_DEFS[b][0]} at ${t.toFixed(2)} s`; } }
          else if (deg > bone) { bone = deg; name = `${BONE_DEFS[b][0]} at ${t.toFixed(2)} s`; }
        }
        prev.set(d.set.wr);
        const h = d.at(B.hips)[1];
        step = Math.max(step, (Math.abs(h - last) * fps) / 60); last = h;
      };
      d.run(0.5, fps, note);
      d.play(ANIM.TakeOff, CONST.DRAGON_TAKEOFF, 0, UP, fps, note);
      d.run(3.5, fps, note);
      d.play(ANIM.Land, CONST.DRAGON_LAND, UP, 0, fps, note);
      d.run(3, fps, note);
      d.play(ANIM.TakeOff, CONST.DRAGON_TAKEOFF, 0, UP, fps, note);
      d.run(2.5, fps, note);
      d.play(ANIM.Land, CONST.DRAGON_LAND, UP, UP, fps, note);
      d.inp.anim = ANIM.Move;
      d.run(3.5, fps, note);
      // (15 degrees a frame at 60 fps; at 30 fps the same speed)
      expect(bone, `${kind} ${fps}: ${name}`).toBeLessThan(15);
      expect(quick, `${kind} ${fps} take-off: ${quickName}`).toBeLessThan(30);
      expect(legs, `${kind} ${fps}`).toBeLessThan(30);
      expect(step, `${kind} ${fps}`).toBeLessThan(0.09);
    }
  }));

  it('first seen in the air: the hover, no take-off replayed', () => each((kind) => {
    const fresh = (anim: number, animT: number, flags: number): ReturnType<typeof sim> => { const d = sim(kind, false); d.mem.started = false; d.inp.anim = anim; d.inp.animT = animT; d.inp.flags = flags; d.step(0); return d; };
    const d = fresh(ANIM.Idle, 0, UP);
    expect(d.pose.lift, kind).toBeCloseTo(LIFT[kind], 6); expect(d.pose.fly, kind).toBe(1);
    expect(d.feet(), kind).toBeGreaterThan(1.5);
    for (const w of d.pose.wings) expect(w.arm.fold, kind).toBeLessThan(0.3);
    // and it goes on from there without a jolt: the next frame is a frame further, no more
    const hips = d.at(B.hips)[1], tip = d.tip(0, 'L');
    d.step(FRAME);
    expect(Math.abs(d.at(B.hips)[1] - hips), kind).toBeLessThan(0.05);
    const now = d.tip(0, 'L');
    // (a tip's way in a frame grows with the wing: 0.8 at the look spike's size, the wings are 15 % larger since 2026-12-02)
    expect(Math.hypot(now[0] - tip[0], now[1] - tip[1], now[2] - tip[2]), kind).toBeLessThan(0.8 * 1.15);
    expect(d.out.every(Number.isFinite), kind).toBe(true);
    // first seen in the middle of a take-off or of a landing: that moment's height, between the floor and the hover
    const up = fresh(ANIM.TakeOff, 0.7, 0), down = fresh(ANIM.Land, 0.4, UP);
    expect(up.at(B.hips)[1], kind).toBeLessThan(d.at(B.hips)[1] - 1);
    expect(up.pose.wings[0].arm.fold, kind).toBeLessThan(0.3);
    expect(down.feet(), kind).toBeGreaterThan(0.3); expect(down.feet(), kind).toBeLessThan(d.feet());
    // first seen in the air while it breathes: the breath of that moment on the hover
    const b = fresh(ANIM.Breath, dragonTimes(kind).breath + 0.3, UP);
    expect(b.pose.lift, kind).toBeCloseTo(LIFT[kind], 6); expect(b.pose.jaw, kind).toBeGreaterThan(0.9);
  }));

  it('hover breath: the mouth anchor is ahead of and below the chest, on the server\'s aim; the beat goes on', () => each((kind) => {
    const d = sim(kind), W = dragonTimes(kind).breath;
    d.inp.aim = 0.7;
    d.hover();
    const jawBefore = d.pose.jaw;
    let beats = 0, last = d.pose.beat, checked = 0;
    d.play(ANIM.Breath, W + dragonTimes(kind).channel, UP, UP, 60, (t) => {
      beats += d.pose.beat - last - Math.round(d.pose.beat - last); last = d.pose.beat;
      if (t < W || t > W + dragonTimes(kind).channel - 0.05) return;
      const m = d.mouth(), c = d.chest();
      // (the matrices' model frame: x is ahead, z to the right)
      expect(m[0], `${kind} at ${t}`).toBeGreaterThan(c[0] + 1); expect(m[1], `${kind} at ${t}`).toBeLessThan(c[1]);
      expect(Math.abs(Math.atan2(m[2], m[0])) / DEG, `${kind} at ${t}`).toBeLessThan(5);
      expect(Math.abs(d.mem.face - d.inp.aim) / DEG, kind).toBeLessThan(5);
      expect(d.pose.jaw, kind).toBeGreaterThan(0.9); expect(d.pose.glow[2], kind).toBeGreaterThan(0.9);
      expect(d.pose.lift, kind).toBeCloseTo(LIFT[kind], 3);
      checked++;
    });
    expect(jawBefore, kind).toBeLessThan(0.1);
    expect(checked, kind).toBeGreaterThan(60);
    expect(beats, kind).toBeGreaterThan(0.8 * BEAT.rate * (W + dragonTimes(kind).channel));
  }));

  it('in the air it leans into the way it flies, and neck, tail and legs swing after the body', () => each((kind) => {
    const d = sim(kind);
    d.hover();
    const still = d.pose.root[4], tail0: number[] = [], legs0: number[] = [];
    d.run(1 / BEAT.rate, 120, () => { tail0.push(d.at(B.tail12)[1] - d.at(B.hips)[1]); legs0.push(d.at(B.toesHL)[1] - d.at(B.hips)[1]); });
    // the tail's end and the hind feet move against the hips with the beat: they hang, they are not carried stiffly
    expect(Math.max(...tail0) - Math.min(...tail0), kind).toBeGreaterThan(0.05);
    expect(Math.max(...legs0) - Math.min(...legs0), kind).toBeGreaterThan(0.03);
    // the legs hang under the body, the tail below the hips
    expect(d.at(B.toesHL)[1], kind).toBeLessThan(d.at(B.hips)[1] - 0.8);
    expect(d.at(B.tail12)[1], kind).toBeLessThan(d.at(B.hips)[1]);
    let lean = 0;
    d.run(2, 60, () => { d.inp.x += (34 / CONST.TILE) * FRAME; lean = d.pose.root[4] - still; });
    // (pitch + is nose down)
    expect(lean, kind).toBeGreaterThan(0.04);
    const feet = d.at(B.toesHL)[2] - d.at(B.hips)[2];
    d.run(2);
    // flying ahead the hind feet trailed further behind the hips than they hang
    expect(feet, kind).toBeLessThan(d.at(B.toesHL)[2] - d.at(B.hips)[2] - 0.03);
  }));

  it('no NaN on any input, and a frame that is too long shows the moment at once', () => each((kind) => {
    const d = sim(kind);
    for (const [anim, flags] of [[ANIM.TakeOff, 0], [ANIM.Idle, UP], [ANIM.Breath, UP], [ANIM.Land, UP], [ANIM.Idle, 0], [ANIM.Land, 0], [ANIM.TakeOff, UP]]) {
      for (const animT of [0, 0.3, NaN, Infinity, -1, 1e9]) for (const dt of [FRAME, 0, NaN, -1, 5, 1e-9]) {
        d.inp.anim = anim; d.inp.flags = flags; d.inp.animT = animT;
        d.step(dt);
        expect(d.out.every(Number.isFinite), `${kind} anim ${anim} t ${animT} dt ${dt}`).toBe(true);
        expect(Number.isFinite(d.pose.lift) && d.pose.lift >= 0 && d.pose.lift <= LIFT[kind] + 1e-6, kind).toBe(true);
      }
    }
    // dying in the air: it comes down and lies on the floor
    d.inp.anim = ANIM.Idle; d.inp.animT = 0; d.inp.flags = UP;
    d.run(2);
    d.inp.flags = FLAG.DEAD;
    d.run(4);
    expect(d.pose.lift, kind).toBe(0);
    expect(d.at(B.hips)[1], kind).toBeLessThan(2.2);
    expect(DRAGON_FLIGHT.land.reach, kind).toBeGreaterThan(0);
  }));
});
