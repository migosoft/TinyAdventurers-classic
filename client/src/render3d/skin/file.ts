// A skin figure's skin as a file, built ahead of time by a script in client/scripts and fetched by the game (#377, generalized from the
// demon's file of #379). Little endian, version 3: 'TADS', version, hash of the sources that built it, the part count; then per part
// its name (a length, then the ASCII name padded with zeros to 4 bytes), points, indices, `solid` (0xffffffff if none), whether it has
// uvs; then position f32x3, uv f32x2, index u32, normal i8x4 (x127), info u8x4 (x127, but x63.75 for the first value, the material: it fits 0 to 4; the Ranger's ids run to 16 times 0.18), skinIndex u8x4,
// skinWeight u8x4 (x255). The 4-byte arrays come first and the names are padded so each array stays aligned (a typed array on an odd
// offset throws). shortcut: assumes a little-endian host (every browser we support is), upgrade never.
import type { Skin, SkinPart } from './mesh';

export const SKIN_VERSION = 3;
/** What `info` is multiplied by in its byte: the first value (the material tag) up to 4, the others up to 2. */
const INFO_SCALE = [63.75, 127, 127, 127];
const MAGIC = 0x53444154; // 'TADS' read little endian
const NO_SOLID = 0xffffffff;
const HEAD = 16, PART_HEAD = 16, MAX_NAME = 64, MAX_PARTS = 64;

const q = (v: number, k: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v * k)));
const padded = (n: number) => (n + 3) & ~3;

function partBytes(name: string, p: SkinPart): number {
  const nv = p.position.length / 3;
  return 4 + padded(name.length) + PART_HEAD + nv * 12 + (p.uv ? nv * 8 : 0) + p.index.length * 4 + nv * 16;
}

export function encodeSkin(s: Skin, hash = 0): ArrayBuffer {
  const names = Object.keys(s);
  for (const k of names) if (!k || k.length > MAX_NAME || !/^[\x00-\x7f]+$/.test(k)) throw new Error(`skin file: bad part name '${k}'`);
  if (!names.length || names.length > MAX_PARTS) throw new Error('skin file: wrong part count');
  const buf = new ArrayBuffer(HEAD + names.reduce((n, k) => n + partBytes(k, s[k]), 0));
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  dv.setUint32(0, MAGIC, true); dv.setUint32(4, SKIN_VERSION, true); dv.setUint32(8, hash >>> 0, true); dv.setUint32(12, names.length, true);
  let o = HEAD;
  for (const k of names) {
    const p = s[k], nv = p.position.length / 3;
    dv.setUint32(o, k.length, true); o += 4;
    for (let c = 0; c < k.length; c++) u8[o + c] = k.charCodeAt(c);
    o += padded(k.length);
    dv.setUint32(o, nv, true); dv.setUint32(o + 4, p.index.length, true); dv.setUint32(o + 8, p.solid ?? NO_SOLID, true); dv.setUint32(o + 12, p.uv ? 1 : 0, true);
    o += PART_HEAD;
    new Float32Array(buf, o, nv * 3).set(p.position); o += nv * 12;
    if (p.uv) { new Float32Array(buf, o, nv * 2).set(p.uv); o += nv * 8; }
    new Uint32Array(buf, o, p.index.length).set(p.index); o += p.index.length * 4;
    for (let v = 0; v < nv; v++) {
      for (let c = 0; c < 3; c++) u8[o + v * 4 + c] = q(p.normal[v * 3 + c], 127, -127, 127) & 255;
      for (let c = 0; c < 4; c++) {
        u8[o + nv * 4 + v * 4 + c] = q(p.info[v * 4 + c], INFO_SCALE[c], 0, 255);
        u8[o + nv * 8 + v * 4 + c] = p.skinIndex[v * 4 + c];
        u8[o + nv * 12 + v * 4 + c] = q(p.skinWeight[v * 4 + c], 255, 0, 255);
      }
    }
    o += nv * 16;
  }
  return buf;
}

/** The hash of the sources that built the file (0 if the header is not one). */
export function skinFileHash(buf: ArrayBuffer): number {
  return buf.byteLength >= HEAD && new DataView(buf).getUint32(0, true) === MAGIC ? new DataView(buf).getUint32(8, true) : 0;
}

/** The parts of a file by name, in the file's order. `parts`: the names the figure expects, in order; the file must hold exactly those. */
export function decodeSkin(buf: ArrayBuffer, parts?: readonly string[]): Skin {
  if (buf.byteLength < HEAD) throw new Error('skin file: too short');
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== MAGIC) throw new Error('skin file: wrong magic');
  if (dv.getUint32(4, true) !== SKIN_VERSION) throw new Error('skin file: wrong version');
  const count = dv.getUint32(12, true);
  if (count < 1 || count > MAX_PARTS) throw new Error('skin file: wrong part count');
  let o = HEAD;
  const need = (n: number) => { if (o + n > buf.byteLength) throw new Error('skin file: cut short'); };
  const out: Skin = {};
  for (let k = 0; k < count; k++) {
    need(4);
    const len = dv.getUint32(o, true);
    if (len < 1 || len > MAX_NAME) throw new Error('skin file: bad part name');
    o += 4;
    need(padded(len));
    let name = '';
    for (let c = 0; c < len; c++) name += String.fromCharCode(dv.getUint8(o + c));
    o += padded(len);
    if (Object.hasOwn(out, name)) throw new Error('skin file: bad part name');
    need(PART_HEAD);
    const nv = dv.getUint32(o, true), ni = dv.getUint32(o + 4, true), solid = dv.getUint32(o + 8, true), hasUv = dv.getUint32(o + 12, true) === 1;
    if (solid !== NO_SOLID && (solid > ni || solid % 3)) throw new Error('skin file: bad solid');
    o += PART_HEAD;
    need(nv * 12 + (hasUv ? nv * 8 : 0) + ni * 4 + nv * 16);
    const position = new Float32Array(buf.slice(o, o + nv * 12)); o += nv * 12;
    let uv: Float32Array | null = null;
    if (hasUv) { uv = new Float32Array(buf.slice(o, o + nv * 8)); o += nv * 8; }
    const index = new Uint32Array(buf.slice(o, o + ni * 4)); o += ni * 4;
    const b = new Uint8Array(buf, o, nv * 16), normal = new Float32Array(nv * 3), info = new Float32Array(nv * 4), skinWeight = new Float32Array(nv * 4);
    for (let v = 0; v < nv; v++) {
      for (let c = 0; c < 3; c++) normal[v * 3 + c] = ((b[v * 4 + c] << 24) >> 24) / 127;
      for (let c = 0; c < 4; c++) { info[v * 4 + c] = b[nv * 4 + v * 4 + c] / INFO_SCALE[c]; skinWeight[v * 4 + c] = b[nv * 12 + v * 4 + c] / 255; }
    }
    const skinIndex = b.slice(nv * 8, nv * 12);
    o += nv * 16;
    out[name] = { position, normal, info, uv, skinIndex, skinWeight, index, ...(solid === NO_SOLID ? {} : { solid }) };
  }
  if (o !== buf.byteLength) throw new Error('skin file: wrong length');
  if (parts) {
    const names = Object.keys(out);
    if (names.length !== parts.length || names.some((n, i) => n !== parts[i])) throw new Error('skin file: wrong parts');
  }
  return out;
}

const loaded = new Map<string, { skin: Skin | null; started: boolean }>();
const slot = (url: string) => { let s = loaded.get(url); if (!s) loaded.set(url, (s = { skin: null, started: false })); return s; };
/** The skin, once `url` is fetched and decoded; null until then, and for good if that failed (one warning per url). */
export function loadSkin(url: string, parts?: readonly string[]): Skin | null {
  const s = slot(url);
  if (!s.started) {
    s.started = true;
    fetch(url)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
      .then((b) => { s.skin = decodeSkin(b, parts); })
      .catch((e) => console.warn(`skin ${url}: not loaded`, e));
  }
  return s.skin;
}
/** Tests and the dev pages' replays: sets the skin of `url`; null lets the next `loadSkin(url)` fetch again. */
export function setSkin(url: string, skin: Skin | null): void { const s = slot(url); s.skin = skin; s.started = skin !== null; }
