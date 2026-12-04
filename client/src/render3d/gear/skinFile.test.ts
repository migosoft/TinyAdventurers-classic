import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GEAR_BUILD, GEAR_MAT, type GearSkin } from './shapes';
import { GEAR_PARTS, decodeSkin, encodeSkin, gearGeometry, gearSkin, setGearSkin, skinFileHash } from './skinFile';
import { testGearSkin } from '../paladin/skins.testutil';

let s: GearSkin, buf: ArrayBuffer;
beforeAll(() => { s = testGearSkin(); buf = encodeSkin(s, 4321); });
afterEach(() => { vi.unstubAllGlobals(); setGearSkin(null); });

describe("the gear's skin file", () => {
  it('is the same bytes every time', () => {
    expect(Buffer.from(encodeSkin(testGearSkin(), 4321)).equals(Buffer.from(buf))).toBe(true);
  });

  it('survives the file, with its parts in order', () => {
    const r = decodeSkin(buf, GEAR_PARTS) as GearSkin;
    expect(Object.keys(r)).toEqual([...GEAR_PARTS]);
    const max = (a: Float32Array, b: Float32Array) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);
    for (const k of GEAR_PARTS) {
      expect(r[k].position, k).toEqual(s[k].position);
      expect(r[k].index, k).toEqual(s[k].index);
      expect(r[k].skinIndex, k).toEqual(s[k].skinIndex);
      expect(r[k].uv, k).toEqual(s[k].uv);
      expect(r[k].solid).toBeUndefined();
      expect(max(r[k].skinWeight, s[k].skinWeight), k).toBeLessThanOrEqual(1 / 255);
      expect(max(r[k].info, s[k].info), k).toBeLessThanOrEqual(1 / 127);
      expect(max(r[k].normal, s[k].normal), k).toBeLessThanOrEqual(1 / 127);
      // every material is still the one it was
      for (let v = 0; v < r[k].info.length; v += 4) expect(Math.round(r[k].info[v] / GEAR_BUILD.tag), k).toBe(Math.round(s[k].info[v] / GEAR_BUILD.tag));
    }
    // the highest material, the arrow's shaft, is told from the brass under it
    expect(Math.max(...r.arrow.info.filter((_, i) => i % 4 === 0)) / GEAR_BUILD.tag).toBeCloseTo(GEAR_MAT.shaft, 1);
    expect(skinFileHash(buf)).toBe(4321);
  });

  it('refuses a file with other parts', () => {
    expect(() => decodeSkin(buf, ['bow', 'string'])).toThrow();
    expect(() => decodeSkin(buf.slice(0, buf.byteLength - 4), GEAR_PARTS)).toThrow();
  });

  it('a failed fetch leaves the skin null and warns once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = vi.fn(() => Promise.reject(new Error('offline')));
    vi.stubGlobal('fetch', f);
    expect(gearSkin()).toBeNull();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(gearSkin()).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('a good fetch hands the decoded skin out', async () => {
    const f = vi.fn(() => Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(buf) }));
    vi.stubGlobal('fetch', f);
    expect(gearSkin()).toBeNull();
    await vi.waitFor(() => expect(gearSkin()).not.toBeNull());
    expect(f).toHaveBeenCalledWith('assets/gear-skin.bin');
    expect(gearSkin()!.quiver.uv).toEqual(s.quiver.uv);
  });
});

describe('a gear part\'s geometry for a holder', () => {
  it('adds the holder\'s slot base to every skin index and leaves the part alone', () => {
    for (const k of GEAR_PARTS) {
      const before = s[k].skinIndex.slice(), g = gearGeometry(s[k], 40), index = g.getAttribute('skinIndex');
      expect(index.itemSize).toBe(4);
      expect(Array.from(index.array), k).toEqual(Array.from(before, (i) => i + 40));
      expect(s[k].skinIndex, k).toEqual(before);
      // the other buffers are the part's own
      expect(g.getAttribute('position').array).toBe(s[k].position);
      expect(g.getAttribute('info').array).toBe(s[k].info);
      expect(g.getAttribute('uv').array).toBe(s[k].uv);
      expect(g.getIndex()!.array).toBe(s[k].index);
      g.dispose();
    }
    // a second holder with another base gets its own indices
    const a = gearGeometry(s.bow, 40), b = gearGeometry(s.bow, 60);
    expect(a.getAttribute('skinIndex').array[0] + 20).toBe(b.getAttribute('skinIndex').array[0]);
  });
});
