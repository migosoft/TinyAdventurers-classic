import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildPaladinSkin, type BlendFile, type PaladinSkin } from './body';
import { SKIN_PARTS, decodeSkin, encodeSkin, paladinSkin, setPaladinSkin, skinFileHash } from './skinFile';

let file: BlendFile, s: PaladinSkin, buf: ArrayBuffer;
beforeAll(() => { file = JSON.parse(readFileSync(new URL('../../../assets-src/paladin/body.json', import.meta.url), 'utf8')); s = buildPaladinSkin(file); buf = encodeSkin(s, 4321); });
afterEach(() => { vi.unstubAllGlobals(); setPaladinSkin(null); });

describe("the Paladin's skin file", () => {
  it('is the same bytes every time', () => {
    expect(Buffer.from(encodeSkin(buildPaladinSkin(file), 4321)).equals(Buffer.from(buf))).toBe(true);
  });

  it('survives the file, with its parts in order', () => {
    const r = decodeSkin(buf, SKIN_PARTS) as PaladinSkin;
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
    // the slit's tag, the highest, is still told from the rivets'
    expect(Math.max(...r.helm.info.filter((_, i) => i % 4 === 0))).toBeCloseTo(2, 1);
    expect(skinFileHash(buf)).toBe(4321);
  });

  it('refuses a file with other parts', () => {
    expect(() => decodeSkin(buf, ['mail', 'plate'])).toThrow();
    expect(() => decodeSkin(buf.slice(0, buf.byteLength - 4), SKIN_PARTS)).toThrow();
  });

  it('a failed fetch leaves the skin null and warns once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = vi.fn(() => Promise.reject(new Error('offline')));
    vi.stubGlobal('fetch', f);
    expect(paladinSkin()).toBeNull();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(paladinSkin()).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('a good fetch hands the decoded skin out', async () => {
    const f = vi.fn(() => Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(buf) }));
    vi.stubGlobal('fetch', f);
    expect(paladinSkin()).toBeNull();
    await vi.waitFor(() => expect(paladinSkin()).not.toBeNull());
    expect(f).toHaveBeenCalledWith('assets/paladin-skin.bin');
    expect(paladinSkin()!.cloth.uv).toEqual(s.cloth.uv);
  });
});
