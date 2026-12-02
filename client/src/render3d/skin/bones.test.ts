import { describe, expect, it } from 'vitest';
import { about, boneSet, euler, onBone, placeChain } from './bones';
import type { V } from './sdf';

type Defs = readonly (readonly [name: string, parent: string | null, at: V])[];
/** A root and two bones along +x. */
const ARM: Defs = [['r', null, [0, 0, 0]], ['m', 'r', [1, 0, 0]], ['e', 'm', [2, 0, 0]]];
const turned = (quarters: number) => (i: number, o: Float64Array) => (i < quarters ? about(0, 1, 0, Math.PI / 2, o) : euler(0, 0, 0, o));
const at = (bs: ReturnType<typeof boneSet>, i: number) => [bs.wp[i * 3], bs.wp[i * 3 + 1], bs.wp[i * 3 + 2]];

describe('boneSet', () => {
  it('gives the parents, the bind places and the offsets from the parent', () => {
    const bs = boneSet([['r', null, [0, 0, 0]], ['m', 'r', [0, 1, 0]], ['e', 'm', [0, 3, 0.5]]]);
    expect(bs.n).toBe(3);
    expect([...bs.parent]).toEqual([-1, 0, 1]);
    expect([...bs.at]).toEqual([0, 0, 0, 0, 1, 0, 0, 3, 0.5]);
    expect([...bs.off]).toEqual([0, 0, 0, 0, 1, 0, 0, 2, 0.5]);
    expect(bs.wr.length).toBe(27);
    expect(bs.wp.length).toBe(9);
  });

  it('throws on a child named before its parent, and on an unknown parent', () => {
    expect(() => boneSet([['m', 'r', [1, 0, 0]], ['r', null, [0, 0, 0]]])).toThrow('parent r');
    expect(() => boneSet([['r', null, [0, 0, 0]], ['m', 'x', [1, 0, 0]]])).toThrow('parent x');
  });
});

describe('placeChain', () => {
  it('with every turn the identity, writes the builder -> model turn for every bone: (x, y, z) -> (z, y, -x)', () => {
    const bs = boneSet(ARM), out = new Float32Array(3 * 16), o: [number, number, number] = [0, 0, 0];
    placeChain(bs, turned(0), out);
    for (let i = 0; i < 3; i++) {
      expect(onBone(out, i, [1, 2, 3], o)).toEqual([3, 2, -1]);
      expect(out[i * 16 + 15]).toBe(1);
    }
  });

  it('a quarter turn of the root about y carries the child along and leaves the bone lengths', () => {
    const bs = boneSet(ARM), out = new Float32Array(3 * 16), o: [number, number, number] = [0, 0, 0];
    placeChain(bs, turned(1), out);
    // builder x -> -z: the bones swing round the root
    expect(at(bs, 1)[0]).toBeCloseTo(0); expect(at(bs, 1)[2]).toBeCloseTo(-1);
    expect(at(bs, 2)[0]).toBeCloseTo(0); expect(at(bs, 2)[2]).toBeCloseTo(-2);
    for (const i of [1, 2]) expect(Math.hypot(bs.wp[i * 3] - bs.wp[(i - 1) * 3], bs.wp[i * 3 + 1] - bs.wp[(i - 1) * 3 + 1], bs.wp[i * 3 + 2] - bs.wp[(i - 1) * 3 + 2])).toBeCloseTo(1);
    // each bone's matrix takes its own bind place to where the bone is now, in the model frame (builder (0, 0, -2) -> model (-2, 0, 0))
    onBone(out, 2, [2, 0, 0], o);
    expect(o[0]).toBeCloseTo(-2); expect(o[1]).toBeCloseTo(0); expect(o[2]).toBeCloseTo(0);
    onBone(out, 1, [1, 0, 0], o);
    expect(o[0]).toBeCloseTo(-1); expect(o[1]).toBeCloseTo(0); expect(o[2]).toBeCloseTo(0);
  });

  it('turns compose down the chain: every bone a quarter turn bends the arm round', () => {
    const bs = boneSet(ARM), out = new Float32Array(3 * 16);
    placeChain(bs, turned(2), out);
    // m is carried by the root's quarter turn, e by m's world turn (a half turn: its offset (1, 0, 0) points to -x)
    expect(at(bs, 1)[0]).toBeCloseTo(0); expect(at(bs, 1)[2]).toBeCloseTo(-1);
    expect(at(bs, 2)[0]).toBeCloseTo(-1); expect(at(bs, 2)[2]).toBeCloseTo(-1);
  });
});
