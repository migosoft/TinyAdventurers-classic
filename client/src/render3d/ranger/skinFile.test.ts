import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type RangerSkin } from './body';
import { SKIN_PARTS, decodeSkin, encodeSkin, rangerSkin, setRangerSkin, skinFileHash } from './skinFile';
import { testRangerSkin } from './skins.testutil';

let s: RangerSkin, buf: ArrayBuffer;
beforeAll(() => { s = testRangerSkin(); buf = encodeSkin(s, 4321); });
afterEach(() => { vi.unstubAllGlobals(); setRangerSkin(null); });

describe("the Ranger's skin file", () => {
  it('is the same bytes every time', () => {
    expect(Buffer.from(encodeSkin(testRangerSkin(), 4321)).equals(Buffer.from(buf))).toBe(true);
  });

  it('survives the file, with its parts in order', () => {
    const r = decodeSkin(buf, SKIN_PARTS) as RangerSkin;
    expect(Object.keys(r)).toEqual([...SKIN_PARTS]);
    const max = (a: Float32Array, b: Float32Array) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);
    for (const k of SKIN_PARTS) {
      expect(r[k].position, k).toEqual(s[k].position);
      expect(r[k].index, k).toEqual(s[k].index);
      expect(r[k].skinIndex, k).toEqual(s[k].skinIndex);
      expect(r[k].uv, k).toEqual(s[k].uv);
      expect(r[k].solid).toBeUndefined();
      expect(max(r[k].skinWeight, s[k].skinWeight), k).toBeLessThanOrEqual(1 / 255);
      expect(max(r[k].info, s[k].info), k).toBeLessThanOrEqual(1 / 127);
      expect(max(r[k].normal, s[k].normal), k).toBeLessThanOrEqual(1 / 127);
    }
    // the highest id (the dark feather, 15 times 0.18, over what a byte of x127 holds) is still told from the lower ones
    expect(Math.max(...r.leather.info.filter((_, i) => i % 4 === 0))).toBeCloseTo(15 * 0.18, 1);
    expect(skinFileHash(buf)).toBe(4321);
  });

  it('refuses a file with other parts', () => {
    expect(() => decodeSkin(buf, ['body', 'head'])).toThrow();
    expect(() => decodeSkin(buf.slice(0, buf.byteLength - 4), SKIN_PARTS)).toThrow();
  });

  it('a failed fetch leaves the skin null and warns once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = vi.fn(() => Promise.reject(new Error('offline')));
    vi.stubGlobal('fetch', f);
    expect(rangerSkin()).toBeNull();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(rangerSkin()).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('a good fetch hands the decoded skin out', async () => {
    const f = vi.fn(() => Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(buf) }));
    vi.stubGlobal('fetch', f);
    expect(rangerSkin()).toBeNull();
    await vi.waitFor(() => expect(rangerSkin()).not.toBeNull());
    expect(f).toHaveBeenCalledWith('assets/ranger-skin.bin');
    expect(rangerSkin()!.cloak.uv).toEqual(s.cloak.uv);
  });
});
