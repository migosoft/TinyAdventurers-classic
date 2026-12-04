import { describe, expect, it } from 'vitest';
import { GLSLNodeBuilder, MeshBasicNodeMaterial, WGSLNodeBuilder } from 'three/webgpu';
import { Fn, attribute, dFdx, dFdy, length, max, uv, vec4 } from 'three/tsl';
import { LUM } from '../film';
import { fragment, fragmentTextures, readsInBranches, type Builder } from '../shaderCode.testutil';
import { float, vec3 } from 'three/tsl';
import { GEAR_PAINT, paintGear, rgbOf } from './paint';
import { GEAR_BUILD, GEAR_MAT } from './shapes';
import { gearGeometry } from './skinFile';
import { testGearSkin } from '../paladin/skins.testutil';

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
    expect(arms.sort()).toEqual(['blade', 'gilt', 'gold', 'guard', 'rust', 'scabbard', 'shieldBack', 'shieldFace', 'shieldRim']);
    const byte = (k: keyof typeof GEAR_MAT) => Math.round(GEAR_MAT[k] * GEAR_BUILD.tag * 127);
    expect(new Set((Object.keys(GEAR_MAT) as (keyof typeof GEAR_MAT)[]).map(byte)).size).toBe(Object.keys(GEAR_MAT).length);
    for (const k of arms) {
      // within the old shader's half step of a whole number, and the layer's window of 0.1 holds the byte it comes back as
      expect(Math.abs(GEAR_MAT[k] - Math.round(GEAR_MAT[k])), k).toBeLessThan(0.45);
      expect(Math.abs(byte(k) / 127 / GEAR_BUILD.tag - GEAR_MAT[k]), k).toBeLessThan(0.05);
      expect(Object.values(GEAR_MAT).filter((n) => Math.abs(n - GEAR_MAT[k]) < 0.15), k).toHaveLength(1);
    }
    expect(Math.round(GEAR_MAT.blade)).toBe(GEAR_MAT.steel); expect(Math.round(GEAR_MAT.gilt)).toBe(GEAR_MAT.brass); expect(Math.round(GEAR_MAT.scabbard)).toBe(GEAR_MAT.leather);
    expect(Math.round(GEAR_MAT.gold)).toBe(GEAR_MAT.brass);
  });

  it('the sun\'s gold is a clear mark on the ivory face: darker than it by at least 0.2, and far more yellow', () => {
    const [r, , b] = rgbOf(C.gold), [fr, , fb] = rgbOf(C.shieldFace);
    expect(luminance(C.shieldFace) - luminance(C.gold)).toBeGreaterThanOrEqual(0.2);
    expect(r / b).toBeGreaterThan(3 * (fr / fb));
  });

  it('neighbouring materials differ in brightness, not only in hue', () => {
    const apart = (a: keyof typeof C, b: keyof typeof C, by: number) => expect(Math.max(luminance(C[a]), luminance(C[b])) / Math.min(luminance(C[a]), luminance(C[b])), `${a} against ${b}`).toBeGreaterThanOrEqual(by);
    // the bow's language: dark wood, black leather, dark horn, dark leather, black feathers and a dark shaft, told apart by the old gold between them
    for (const dark of ['wood', 'yew', 'wrap', 'horn', 'leather', 'feather', 'shaft'] as const) apart('brass', dark, 3);
    // the string against the bows; the arrow's head against its shaft
    for (const w of ['wood', 'yew'] as const) apart(w, 'string', 3);
    apart('steel', 'shaft', 3);
    // the blades: steel against the gold, the Rapier's dark guard, the grip and the sheath
    apart('steel', 'brass', 1.8); apart('steel', 'darkMetal', 3); apart('steel', 'wrap', 3); apart('steel', 'leather', 3); apart('brass', 'darkMetal', 3);
    // on the string, on a blade, in carved gold
    apart('string', 'serving', 3); apart('steel', 'steelShade', 1.5); apart('brass', 'carveGold', 3);
    // the swords' grip and the shield's straps are the leather #493 made them with
    expect(C.swordGrip).toBe(0x3a2313); expect(C.shieldStrap).toBe(0x5c3a20);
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
  const g = gearGeometry(testGearSkin().bow, 0);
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

    it(`with the swords' and the shield's layer it builds in ${name}: one more fbm, no picture, no branch, no derivative of its own`, () => {
      const shield = gearGeometry(testGearSkin().kiteShield, 0);
      const mat = armsMaterial(), f = fragment(B, mat, { geometry: shield });
      expect(f.length).toBeLessThan(60000);
      expect(calls(f, 'gearVine')).toBe(1);
      expect(calls(f, 'demonFbm')).toBe(2);
      expect(f).not.toMatch(/demonVoro/);
      expect(fragmentTextures(B, mat, { geometry: shield })).toEqual([]);
      expect(readsInBranches(f)).toEqual([]);
      expect(f.match(/\b(dFdx|dFdy|dpdx|dpdy|fwidth)\s*\(/g)?.length).toBe(2);
      // without the layer the shader is shorter: a holder that hands in nothing pays nothing
      const plain = material();
      expect(fragment(B, plain, { geometry: shield }).length).toBeLessThan(f.length);
      mat.dispose(); plain.dispose();
    });
  }
});
