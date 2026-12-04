import { describe, expect, it } from 'vitest';
import { partFromBlend, type BlendFile } from './blendPart';
import cube from './fixtures/cube.json';

const tri: BlendFile = { version: 1, parts: { t: {
  position: [0, 0, 0, 1, 0, 0, 0, 1, 0], normal: [0, 0, 1, 0, 0, 1, 0, 0, 1], uv: null, info: [0, 0, 0, 1, 0.36, 0, 0, 1, 0, 0, 0, 1], index: [0, 1, 2],
  bones: ['head', 'neck'], skin: [0, 1, 0, 0, 0, 0, 0, 0, 0, 0.25, 1, 0.75, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0],
} } };

describe('partFromBlend', () => {
  it('maps bone names to numbers and keeps the arrays', () => {
    const p = partFromBlend(tri, 't', { head: 7, neck: 3 });
    expect([...p.skinIndex.slice(0, 8)]).toEqual([7, 0, 0, 0, 7, 3, 0, 0]);
    expect(p.skinWeight[4]).toBeCloseTo(0.25); expect(p.skinWeight[5]).toBeCloseTo(0.75);
    expect(p.uv).toBeNull(); expect([...p.index]).toEqual([0, 1, 2]); expect(p.info[4]).toBeCloseTo(0.36);
  });
  it('throws on an unknown bone, a missing part and a malformed part', () => {
    expect(() => partFromBlend(tri, 't', { head: 0 })).toThrow(/unknown bone 'neck'/);
    expect(() => partFromBlend(tri, 'x', { head: 0, neck: 1 })).toThrow(/not in the file/);
    // a name from Object.prototype is no bone
    const proto = { version: 1, parts: { t: { ...tri.parts.t, bones: ['constructor', 'neck'] } } };
    expect(() => partFromBlend(proto, 't', { head: 0, neck: 1 })).toThrow(/unknown bone 'constructor'/);
    const broken = { version: 1, parts: { t: { ...tri.parts.t, index: [0, 1, 5] } } };
    expect(() => partFromBlend(broken, 't', { head: 0, neck: 1 })).toThrow(/bad index/);
  });
  it('reads the exporter\'s cube: Blender -Y is game +z, up is Blender Z, hard edges split', () => {
    // the cube sits at Blender (1, 2, 3), side 1: game x 0.5..1.5, y 2.5..3.5, z -2.5..-1.5
    const p = partFromBlend(cube, 'cube', { neck: 1, head: 2 });
    const range = (k: number) => { const a = Array.from({ length: p.position.length / 3 }, (_, i) => p.position[i * 3 + k]); return [Math.min(...a), Math.max(...a)]; };
    expect(range(0)).toEqual([0.5, 1.5]); expect(range(1)).toEqual([2.5, 3.5]); expect(range(2)).toEqual([-2.5, -1.5]);
    expect(p.position.length / 3).toBeGreaterThan(8);
    // the points at game z -1.5 (Blender y 1.5, the -Y side) face +z; the sharp top has a pure +y normal, so its edges split
    const ids = [...Array(p.position.length / 3).keys()];
    expect(ids.filter((i) => p.position[i * 3 + 2] === -1.5 && p.normal[i * 3 + 1] < 0.999).every((i) => p.normal[i * 3 + 2] > 0)).toBe(true);
    expect(ids.some((i) => p.position[i * 3 + 1] === 3.5 && p.normal[i * 3 + 1] > 0.999)).toBe(true);
    // the top points hang on `head` with the attribute's value, the others on the object's ta_bone `neck`
    const top = [...Array(p.position.length / 3).keys()].filter((i) => p.position[i * 3 + 1] === 3.5);
    expect(top.every((i) => p.skinIndex[i * 4] === 2 && Math.abs(p.info[i * 4] - 0.36) < 1e-6)).toBe(true);
    expect(p.skinIndex[[...Array(p.position.length / 3).keys()].find((i) => p.position[i * 3 + 1] === 2.5)! * 4]).toBe(1);
    expect(p.uv).not.toBeNull();
  });
});
