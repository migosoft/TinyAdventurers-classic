// The Paladin's tabard and rear panels on the cloth solver (#524): the grid names the skin's bones, and the cloth keeps out of the legs and off the floor.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ANIM } from '../../generated/defs';
import type { BuiltIn } from '../built';
import { onBone } from '../skin/bones';
import { segmentCrossesGrid } from '../skin/cloth.testutil';
import type { ClothCollider, ClothPiece, ClothState } from '../skin/cloth';
import { B } from './body';
import { PALADIN_CLOTH, PALADIN_COLLIDER, PALADIN_COLLIDERS, PALADIN_PIECES } from './cloth';
import { PALADIN_FIGURE } from './figure';
import type { PaladinMotion } from './pose';

const idle = (o: Partial<BuiltIn> = {}): BuiltIn => ({ anim: ANIM.Idle, animT: 0, effects: 0, flags: 0, aim: 0, look: null, x: 3, z: 4, ...o });
const DT = 1 / 30;
type Mem = { motion: PaladinMotion; bones: Float32Array };
const clothOf = (m: unknown): ClothState[] => (m as Mem).motion.cloth;
const bonesOf = (m: unknown): Float32Array => (m as Mem).bones;
function run(n: number, at: (i: number) => BuiltIn, m = PALADIN_FIGURE.newMem()) {
  for (let i = 0; i < n; i++) PALADIN_FIGURE.draw(at(i), DT, m);
  return m;
}
const collider = (k: keyof typeof PALADIN_COLLIDER): ClothCollider => PALADIN_COLLIDERS[Math.log2(PALADIN_COLLIDER[k])];
/** The capsule `c` in the model frame as two points. */
const capsule = (b: Float32Array, c: ClothCollider): [number[], number[]] => [onBone(b, c.a, c.pa, [0, 0, 0]), onBone(b, c.b, c.pb, [0, 0, 0])];
/** The distance of particle `i` of `p` from the capsule's axis. */
function near(p: ArrayLike<number>, i: number, [a, b]: [number[], number[]]): number {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], r = [p[i] - a[0], p[i + 1] - a[1], p[i + 2] - a[2]], uu = u[0] * u[0] + u[1] * u[1] + u[2] * u[2];
  const t = uu > 0 ? Math.min(1, Math.max(0, (r[0] * u[0] + r[1] * u[1] + r[2] * u[2]) / uu)) : 0;
  return Math.hypot(r[0] - u[0] * t, r[1] - u[1] * t, r[2] - u[2] * t);
}
/** Each free particle of `piece` against the capsule `c` kept `thick` away: the smallest margin. */
function margin(piece: ClothPiece, s: ClothState, b: Float32Array, c: ClothCollider): number {
  const cap = capsule(b, c);
  let least = 1e9;
  for (let i = 0; i < piece.cols * piece.rows; i++) if (piece.pin[i] < 0) least = Math.min(least, near(s.mp, i * 3, cap) - c.r - piece.look.thick);
  return least;
}

describe('the Paladin\'s cloth grid', () => {
  it('the grid names the skin\'s bones: the cloth bones of the pieces are the tabard and rear bones the cloth part is weighted to', () => {
    const file = JSON.parse(readFileSync(join(process.cwd(), 'assets-src', 'paladin', 'body.json'), 'utf8')) as { parts: Record<string, { bones: string[]; skin: number[] }> };
    const p = file.parts.cloth, used = new Set<string>();
    for (let v = 0; v < p.skin.length; v += 2) if (p.skin[v + 1] > 0 && /^(tabard|rear)/.test(p.bones[p.skin[v]])) used.add(p.bones[p.skin[v]]);
    const name = (bone: number): string => Object.keys(B).find((k) => B[k] === bone)!;
    const grid = new Set<string>();
    for (const q of PALADIN_PIECES) for (const bone of q.bone) if (bone >= 0) grid.add(name(bone));
    expect([...grid].sort()).toEqual([...used].sort());
    expect(grid.size).toBe(30); // the tabard's 2 x 3 and the rear panels' 6 chains of 4
  });

  it('the tabard is 2 x 4 and each rear panel 2 x 5, every top row sewn to the hips and the rest free', () => {
    expect(PALADIN_PIECES.map((p) => [p.cols, p.rows])).toEqual([[2, 4], [2, 5], [2, 5], [2, 5]]);
    expect(PALADIN_PIECES).toEqual([PALADIN_CLOTH.tabard, PALADIN_CLOTH.rear0, PALADIN_CLOTH.rear1, PALADIN_CLOTH.rear2]);
    for (const p of PALADIN_PIECES) expect(Array.from(p.pin)).toEqual(Array.from({ length: p.cols * p.rows }, (_, i) => (i < p.cols ? B.hips : -1)));
  });
});

describe('the tabard and the rear panels and the legs', () => {
  const walk = (i: number): BuiltIn => idle({ anim: ANIM.Move, animT: i * DT, x: 3 + (i * DT * 72) / 16 / 2 });
  it('walking, no tabard or rear particle is inside a thigh, a shin or the scabbard (the thighs swing forward and back through them)', () => {
    const m = PALADIN_FIGURE.newMem();
    let worst = 1e9;
    for (let i = 0; i < 120; i++) {
      PALADIN_FIGURE.draw(walk(i), DT, m);
      if (i < 30) continue;
      PALADIN_PIECES.forEach((p, k) => {
        for (const c of ['thighL', 'thighR', 'shinL', 'shinR', 'scabbard'] as const) worst = Math.min(worst, margin(p, clothOf(m)[k], bonesOf(m), collider(c)));
      });
    }
    expect(worst).toBeGreaterThan(-2e-3);
  });

  // The particle check above is the scabbard's capsule (r + thick), not the drawn rod: the rod's axis can pass between particles through the cloth. Every piece has a surface (two columns each).
  const crossings = (at: (i: number) => BuiltIn): number => {
    const m = PALADIN_FIGURE.newMem(), sc = collider('scabbard');
    let n = 0;
    for (let i = 0; i < 120; i++) {
      PALADIN_FIGURE.draw(at(i), DT, m);
      if (i < 30) continue;
      const [a, b] = capsule(bonesOf(m), sc);
      PALADIN_PIECES.forEach((p, k) => { if (segmentCrossesGrid(clothOf(m)[k].mp, p.cols, p.rows, a, b)) n++; });
    }
    return n;
  };
  it('walking, the scabbard never crosses the tabard or a rear panel', () => { expect(crossings(walk)).toBe(0); });
  it('standing, the scabbard never crosses the tabard or a rear panel', () => { expect(crossings(() => idle())).toBe(0); });
});

describe('the cloth off its feet and in a jump', () => {
  it('lying (a fallen hero) for 3 s: every particle is above the floor and outside the thighs', () => {
    const m = run(90, () => idle({ fallen: true }));
    PALADIN_PIECES.forEach((p, k) => {
      const s = clothOf(m)[k];
      for (let i = 0; i < p.cols * p.rows; i++) expect(s.mp[i * 3 + 1], `${p.name} ${i}`).toBeGreaterThanOrEqual(p.look.thick - 1e-3);
      // "not inside the leg": the floor has the last word, so between it and a lying thigh the cloth may be squeezed by its thickness (distance >= r - thick - 2e-3; the margin is distance - r - thick)
      for (const c of ['thighL', 'thighR'] as const) expect(margin(p, s, bonesOf(m), collider(c)) + 2 * p.look.thick, p.name).toBeGreaterThanOrEqual(-2e-3);
    });
  });

  it('a jump of 5 tiles in one frame: the cloth is settled at the new place, near the hips, and finite', () => {
    const m = run(30, () => idle());
    PALADIN_FIGURE.draw(idle({ x: 8 }), DT, m);
    const b = bonesOf(m), hips = [b[B.hips * 16 + 12], b[B.hips * 16 + 13], b[B.hips * 16 + 14]];
    PALADIN_PIECES.forEach((p, k) => {
      const s = clothOf(m)[k];
      for (let i = 0; i < p.cols * p.rows * 3; i++) expect(Number.isFinite(s.pos[i])).toBe(true);
      for (let i = 0; i < p.cols * p.rows; i++) expect(Math.hypot(s.mp[i * 3] - hips[0], s.mp[i * 3 + 1] - hips[1], s.mp[i * 3 + 2] - hips[2]), `${p.name} ${i}`).toBeLessThan(1.5);
    });
    expect(b.every(Number.isFinite)).toBe(true);
  });

  it('is pinned: two fresh memories given the same 90 frames end with the same bones', () => {
    const at = (i: number): BuiltIn => idle({ anim: i < 45 ? ANIM.Move : ANIM.Idle, animT: i * DT, x: 3 + i * 0.1, aim: i * 0.03 });
    const a = Float32Array.from(bonesOf(run(90, at))), b = Float32Array.from(bonesOf(run(90, at)));
    expect(Array.from(b)).toEqual(Array.from(a));
  });
});
