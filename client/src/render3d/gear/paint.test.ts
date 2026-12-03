import { describe, expect, it } from 'vitest';
import { GLSLNodeBuilder, MeshBasicNodeMaterial, WGSLNodeBuilder } from 'three/webgpu';
import { Fn, attribute, dFdx, dFdy, length, max, uv, vec4 } from 'three/tsl';
import { LUM } from '../film';
import { fragment, fragmentTextures, readsInBranches, type Builder } from '../shaderCode.testutil';
import { readFileSync } from 'node:fs';
import { float, vec3 } from 'three/tsl';
import { GEAR_PAINT, LION, lionField, lionTexture, paintGear, rgbOf } from './paint';
import { GEAR_BUILD, GEAR_MAT, SHIELD, buildGearSkin } from './shapes';
import { gearGeometry } from './skinFile';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const C = GEAR_PAINT.colour;
/** A shown colour's relative luminance (sRGB hex). */
const luminance = (hex: number): number => rgbOf(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * LUM[i], 0);

describe('the gear\'s paint table', () => {
  /** The materials of #486: whole numbers, painted by the shared paint itself. The others are the swords' and the shield's (`arms`). */
  const BASE = (Object.keys(GEAR_MAT) as (keyof typeof GEAR_MAT)[]).filter((k) => Number.isInteger(GEAR_MAT[k])) as (keyof typeof GEAR_PAINT.streaks)[];

  it('has a colour for every material, and a streak for each of #486', () => {
    for (const k of Object.keys(GEAR_MAT) as (keyof typeof GEAR_MAT)[]) expect(C[k], k).toBeGreaterThan(0);
    expect(BASE.slice().sort()).toEqual(Object.keys(GEAR_PAINT.streaks).sort());
    for (const k of BASE) expect(GEAR_PAINT.streaks[k], k).toBeGreaterThanOrEqual(0);
  });

  it('a wet holder darkens wood, cord, leather and feathers, not steel, brass or horn', () => {
    expect(BASE.filter((k) => GEAR_PAINT.wet[k] === 0).sort()).toEqual(['brass', 'horn', 'steel']);
    for (const k of BASE) expect([0, 1], k).toContain(GEAR_PAINT.wet[k]);
  });

  it('the swords\' and the shield\'s materials round to an old one, and the file\'s bytes tell them apart', () => {
    const arms = (Object.keys(GEAR_MAT) as (keyof typeof GEAR_MAT)[]).filter((k) => !BASE.includes(k as never));
    expect(arms.sort()).toEqual(['blade', 'gilt', 'guard', 'rust', 'scabbard', 'shieldBack', 'shieldFace', 'shieldRim']);
    const byte = (k: keyof typeof GEAR_MAT) => Math.round(GEAR_MAT[k] * GEAR_BUILD.tag * 127);
    expect(new Set((Object.keys(GEAR_MAT) as (keyof typeof GEAR_MAT)[]).map(byte)).size).toBe(Object.keys(GEAR_MAT).length);
    for (const k of arms) {
      // within the old shader's half step of a whole number, and the layer's window of 0.1 holds the byte it comes back as
      expect(Math.abs(GEAR_MAT[k] - Math.round(GEAR_MAT[k])), k).toBeLessThan(0.45);
      expect(Math.abs(byte(k) / 127 / GEAR_BUILD.tag - GEAR_MAT[k]), k).toBeLessThan(0.05);
      expect(Object.values(GEAR_MAT).filter((n) => Math.abs(n - GEAR_MAT[k]) < 0.15), k).toHaveLength(1);
    }
    expect(Math.round(GEAR_MAT.blade)).toBe(GEAR_MAT.steel); expect(Math.round(GEAR_MAT.gilt)).toBe(GEAR_MAT.brass); expect(Math.round(GEAR_MAT.scabbard)).toBe(GEAR_MAT.leather);
  });

  it('the lion is drawn inside the face, and is darker than the ivory by at least 0.3: a clear mark without hue', () => {
    const L = GEAR_PAINT.arms.lion, f = lionField();
    expect([f.w, f.h]).toEqual([L.box[0] * L.px, L.box[1] * L.px]);
    // strokes: texels on a line (within a tenth of the reach), in every quarter of the box (a figure that fills it), none on the box's edge
    const on = (i: number, j: number) => f.data[j * f.w + i] < 26;
    const count = (x0: number, y0: number) => { let n = 0; for (let j = 0; j < f.h / 2; j++) for (let i = 0; i < f.w / 2; i++) if (on(x0 + i, y0 + j)) n++; return n; };
    for (const [x0, y0] of [[0, 0], [f.w / 2, 0], [0, f.h / 2], [f.w / 2, f.h / 2]]) expect(count(x0, y0), `${x0},${y0}`).toBeGreaterThan(8);
    for (let i = 0; i < f.w; i++) { expect(f.data[i]).toBeGreaterThan(0); expect(f.data[(f.h - 1) * f.w + i]).toBeGreaterThan(0); }
    for (const p of LION) expect(p).toMatch(/^[MLHVZ\d. ]+$/);
    // its box lies within the face's uv box, clear of the rim
    expect(L.at[0]).toBeGreaterThan(0.1); expect(L.at[1]).toBeGreaterThan(0.1); expect(L.at[2]).toBeLessThan(0.9); expect(L.at[3]).toBeLessThan(0.9);
    expect((L.at[2] - L.at[0]) * SHIELD.width / ((L.at[3] - L.at[1]) * (SHIELD.top - SHIELD.point))).toBeCloseTo(L.box[0] / L.box[1], 1);
    expect(luminance(C.shieldFace) - luminance(C.lion)).toBeGreaterThanOrEqual(0.3);
    expect(luminance(C.faceWorn) - luminance(C.lion)).toBeGreaterThanOrEqual(0.2);
    // a stroke at its far width stays inside the field's reach
    expect(L.farHalf).toBeLessThan(L.reach); expect(L.half).toBeLessThan(L.farHalf);
  });

  it('neighbouring materials differ in brightness, not only in hue', () => {
    const apart = (a: keyof typeof C, b: keyof typeof C, by: number) => expect(Math.max(luminance(C[a]), luminance(C[b])) / Math.min(luminance(C[a]), luminance(C[b])), `${a} against ${b}`).toBeGreaterThanOrEqual(by);
    // the bows: wood against the grip's wrap, the horn tips, the pale string
    for (const w of ['wood', 'yew'] as const) { apart(w, 'wrap', 3); apart(w, 'horn', 3); apart(w, 'string', 1.8); }
    apart('wood', 'yew', 1.8);
    // the arrow: fletching, shaft, nock, head; in the quiver against its leather and its rim
    apart('feather', 'shaft', 1.8); apart('shaft', 'horn', 3); apart('steel', 'shaft', 1.5); apart('feather', 'leather', 3); apart('shaft', 'leather', 3); apart('band', 'leather', 3);
    // the blades: steel against the guard, the grip, the handle and the sheath; the sheath's fittings against its leather
    apart('steel', 'brass', 1.8); apart('steel', 'leather', 3); apart('brass', 'wrap', 3); apart('brass', 'wood', 1.5); apart('brass', 'leather', 3); apart('steel', 'wood', 3);
    // on the string and on a blade
    apart('string', 'serving', 3); apart('steel', 'steelShade', 1.5);
  });

  it('a vine is lighter than its ground by the gap: it reads without hue', () => {
    expect(GEAR_PAINT.vineGap).toBeGreaterThanOrEqual(0.25);
    expect(luminance(C.carve) - luminance(C.wood)).toBeGreaterThanOrEqual(GEAR_PAINT.vineGap);
    expect(luminance(C.tool) - luminance(C.leather)).toBeGreaterThanOrEqual(GEAR_PAINT.vineGap);
    expect(luminance(C.stitch) - luminance(C.leather)).toBeGreaterThanOrEqual(GEAR_PAINT.vineGap);
  });
});

/** A plain material round the paint, with the pixel's width taken at the top level as a holder's material does. */
function material(): MeshBasicNodeMaterial {
  const mat = new MeshBasicNodeMaterial();
  mat.colorNode = Fn(() => {
    const rest: N = attribute('position', 'vec3'), px: N = max(length(dFdx(rest)), length(dFdy(rest))).toVar('gearPx');
    const s = paintGear(attribute('info', 'vec4'), uv(), px);
    return vec4(s.albedo.add(s.h), 1);
  })();
  return mat;
}
/** The same with the swords' and the shield's layer, as a holder with a metal paint and rune lines uses it: every result goes into the colour. */
function armsMaterial(): MeshBasicNodeMaterial {
  const mat = new MeshBasicNodeMaterial();
  mat.colorNode = Fn(() => {
    const rest: N = attribute('position', 'vec3'), px: N = max(length(dFdx(rest)), length(dFdy(rest))).toVar('gearPx');
    const s = paintGear(attribute('info', 'vec4'), uv(), px, { rune: (along: N, across: N, count: number, on: N) => ({ groove: on.mul(across), emit: vec3(along.mul(count)).mul(on) }) });
    return vec4(s.albedo.add(s.h).mul(s.metal).add(s.scratch).add(s.recess).add(s.emit).add(s.wet ?? float(0)), 1);
  })();
  return mat;
}
/** How often the shader calls the function `name` (its own definition not counted). */
const calls = (code: string, name: string): number => (code.match(new RegExp(`\\b${name}\\s*\\(`, 'g'))?.length ?? 0) - (new RegExp(`^\\s*(fn|\\w+) ${name}\\s*\\(`, 'm').test(code) ? 1 : 0);

describe('the gear\'s paint', () => {
  const g = gearGeometry(buildGearSkin(0.05).bow, 0);
  for (const [name, B] of [['GLSL', GLSLNodeBuilder], ['WGSL', WGSLNodeBuilder]] as [string, Builder][]) {
    it(`builds in ${name}: cheap, no picture, no branch, no derivative of its own`, () => {
      const mat = material(), f = fragment(B, mat, { geometry: g });
      expect(f.length).toBeGreaterThan(500);
      expect(f.length).toBeLessThan(40000);
      expect(calls(f, 'gearVine')).toBe(1);
      expect(calls(f, 'demonFbm')).toBe(1);
      expect(f).not.toMatch(/demonVoro/);
      expect(fragmentTextures(B, mat, { geometry: g })).toEqual([]);
      expect(readsInBranches(f)).toEqual([]);
      // the only derivatives are the two the material took for the pixel's width
      expect(f.match(/\b(dFdx|dFdy|dpdx|dpdy|fwidth)\s*\(/g)?.length).toBe(2);
      mat.dispose();
    });

    it(`with the swords' and the shield's layer it builds in ${name}: one more fbm, the lion's picture, no branch, no derivative of its own`, () => {
      const shield = gearGeometry(buildGearSkin(0.05, JSON.parse(readFileSync(new URL('../../../assets-src/gear/gear.json', import.meta.url), 'utf8'))).kiteShield, 0);
      const mat = armsMaterial(), f = fragment(B, mat, { geometry: shield });
      expect(f.length).toBeLessThan(60000);
      expect(calls(f, 'gearVine')).toBe(1);
      expect(calls(f, 'demonFbm')).toBe(2);
      expect(f).not.toMatch(/demonVoro/);
      expect(fragmentTextures(B, mat, { geometry: shield })).toEqual([lionTexture()]);
      expect(readsInBranches(f)).toEqual([]);
      expect(f.match(/\b(dFdx|dFdy|dpdx|dpdy|fwidth)\s*\(/g)?.length).toBe(2);
      // without the layer the shader is shorter: a holder that hands in nothing pays nothing
      const plain = material();
      expect(fragment(B, plain, { geometry: shield }).length).toBeLessThan(f.length);
      mat.dispose(); plain.dispose();
    });
  }
});
