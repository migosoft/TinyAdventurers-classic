import { describe, expect, it } from 'vitest';
import { GLSLNodeBuilder, MeshBasicNodeMaterial, WGSLNodeBuilder } from 'three/webgpu';
import { Fn, attribute, dFdx, dFdy, length, max, uv, vec4 } from 'three/tsl';
import { LUM } from '../film';
import { fragment, fragmentTextures, readsInBranches, type Builder } from '../shaderCode.testutil';
import { GEAR_PAINT, paintGear, rgbOf } from './paint';
import { GEAR_MAT, buildGearSkin } from './shapes';
import { gearGeometry } from './skinFile';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const C = GEAR_PAINT.colour;
/** A shown colour's relative luminance (sRGB hex). */
const luminance = (hex: number): number => rgbOf(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * LUM[i], 0);

describe('the gear\'s paint table', () => {
  it('has a colour and a streak for every material', () => {
    for (const k of Object.keys(GEAR_MAT) as (keyof typeof GEAR_MAT)[]) { expect(C[k], k).toBeGreaterThan(0); expect(GEAR_PAINT.streaks[k], k).toBeGreaterThanOrEqual(0); }
  });

  it('a wet holder darkens wood, cord, leather and feathers, not steel, brass or horn', () => {
    const dry = (Object.keys(GEAR_MAT) as (keyof typeof GEAR_MAT)[]).filter((k) => GEAR_PAINT.wet[k] === 0);
    expect(dry.sort()).toEqual(['brass', 'horn', 'steel']);
    for (const k of Object.keys(GEAR_MAT) as (keyof typeof GEAR_MAT)[]) expect([0, 1], k).toContain(GEAR_PAINT.wet[k]);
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
  }
});
