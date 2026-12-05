import { afterEach, describe, expect, it, vi } from 'vitest';
import { SKIN_VERSION, decodeSkin, encodeSkin, loadSkin, setSkin, skinFileHash } from './file';
import type { Skin, SkinPart } from './mesh';

/** A part of three points and `triangles` triangles over them; `uv` and `solid` as asked. */
const tiny = (uv: boolean, triangles: number, solid?: number): SkinPart => ({
  position: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]),
  normal: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  info: Float32Array.from([0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0]),
  uv: uv ? Float32Array.from([0, 0, 1, 0, 0, 1]) : null,
  skinIndex: Uint8Array.from([0, 0, 0, 0, 1, 0, 0, 0, 2, 1, 0, 0]),
  skinWeight: Float32Array.from([1, 0, 0, 0, 1, 0, 0, 0, 0.5, 0.5, 0, 0]),
  index: Uint32Array.from(Array.from({ length: triangles * 3 }, (_, i) => i % 3)),
  ...(solid === undefined ? {} : { solid }),
});
const two = (): Skin => ({ a: tiny(true, 1), bb: tiny(false, 2, 3) });

afterEach(() => { vi.unstubAllGlobals(); });

describe('skin/file: the parts by name', () => {
  it('keeps the names, their order and each part', () => {
    const s = two(), buf = encodeSkin(s, 99), r = decodeSkin(buf);
    expect(Object.keys(r)).toEqual(['a', 'bb']);
    expect(r.a.position).toEqual(s.a.position);
    expect(r.a.uv).toEqual(s.a.uv);
    expect(r.a.solid).toBeUndefined();
    expect(r.bb.uv).toBeNull();
    expect(r.bb.solid).toBe(3);
    expect(r.bb.index).toEqual(s.bb.index);
    expect(r.bb.skinIndex).toEqual(s.bb.skinIndex);
    expect(skinFileHash(buf)).toBe(99);
  });

  it('pads a name to four bytes (a five byte name still decodes, and so does the part after it)', () => {
    const s: Skin = { abcde: tiny(true, 1), z: tiny(true, 1) }, r = decodeSkin(encodeSkin(s));
    expect(Object.keys(r)).toEqual(['abcde', 'z']);
    expect(r.z.uv).toEqual(s.z.uv);
  });

  it('checks the expected part names when given them', () => {
    const buf = encodeSkin(two());
    expect(() => decodeSkin(buf, ['a', 'x'])).toThrow('wrong parts');
    expect(() => decodeSkin(buf, ['bb', 'a'])).toThrow('wrong parts');
    expect(() => decodeSkin(buf, ['a'])).toThrow('wrong parts');
    expect(Object.keys(decodeSkin(buf, ['a', 'bb']))).toEqual(['a', 'bb']);
  });

  it('refuses version 1, a wrong magic, a cut file, and part names that are empty, long or not ASCII', () => {
    const buf = encodeSkin(two()), v1 = buf.slice(0), flipped = buf.slice(0), none = buf.slice(0), long = buf.slice(0);
    new DataView(v1).setUint32(4, 1, true);
    new Uint8Array(flipped)[0] ^= 1;
    new DataView(none).setUint32(12, 0, true);
    new DataView(long).setUint32(16, 65, true);
    for (const bad of [v1, flipped, none, long, buf.slice(0, buf.byteLength - 4), new ArrayBuffer(3)]) expect(() => decodeSkin(bad)).toThrow('skin file');
    expect(SKIN_VERSION).toBe(3);
    expect(() => encodeSkin({ '': tiny(true, 1) })).toThrow('skin file');
    expect(() => encodeSkin({ ['x'.repeat(65)]: tiny(true, 1) })).toThrow('skin file');
    expect(() => encodeSkin({ 'é': tiny(true, 1) })).toThrow('skin file');
  });
});

describe('skin/file: the loader', () => {
  const good = () => Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(encodeSkin(two())) });

  it('fetches each url once, hands the skin out when it is there, and warns once for a url that fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = vi.fn((url: string) => (url === 'test/ok.bin' ? good() : Promise.reject(new Error('offline'))));
    vi.stubGlobal('fetch', f);
    expect(loadSkin('test/ok.bin', ['a', 'bb'])).toBeNull();
    expect(loadSkin('test/bad.bin')).toBeNull();
    await vi.waitFor(() => expect(loadSkin('test/ok.bin', ['a', 'bb'])).not.toBeNull());
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(Object.keys(loadSkin('test/ok.bin')!)).toEqual(['a', 'bb']);
    expect(loadSkin('test/bad.bin')).toBeNull();
    expect(f).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('test/bad.bin');
    // set to null, the next call fetches again
    setSkin('test/bad.bin', null);
    expect(loadSkin('test/bad.bin')).toBeNull();
    expect(f).toHaveBeenCalledTimes(3);
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(2));
    setSkin('test/ok.bin', null);
    warn.mockRestore();
  });

  it('a file with other parts than expected is not loaded, with one warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(good));
    expect(loadSkin('test/wrong.bin', ['a', 'x'])).toBeNull();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(loadSkin('test/wrong.bin', ['a', 'x'])).toBeNull();
    warn.mockRestore();
  });

  it('setSkin gives a skin straight away and keeps it from being fetched', () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    const s = two();
    setSkin('test/set.bin', s);
    expect(loadSkin('test/set.bin')).toBe(s);
    expect(f).not.toHaveBeenCalled();
    setSkin('test/set.bin', null);
  });
});
