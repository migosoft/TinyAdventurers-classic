import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { specifiers, SRC } from '../../testutil/importWalk';
import { BackSide, DataTexture, DoubleSide, GLSLNodeBuilder, Texture, WGSLNodeBuilder } from 'three/webgpu';
import { BLOOM } from '../bloom';
import { LUM } from '../film';
import { makeLighting } from '../lightNodes';
import { makeSight } from '../sightNodes';
import { fragment, fragmentTextures, readsInBranches, vertex, type Builder } from '../shaderCode.testutil';
import { makeFigureShared } from '../models/nodes';
import { geometryOf } from '../skin/layer';
import { gearGeometry } from '../gear/skinFile';
import { BONES, GEAR_BASE, SKIN_PARTS } from './body';
import { PAINT_OF, RANGER_PAINT, materialOf, rangerMaterials } from './nodes';
import { rgbOf } from './paint';
import { testGearSkin } from '../paladin/skins.testutil';
import { testRangerSkin } from './skins.testutil';

function make(outline = 0) {
  const lighting = makeLighting(new DataTexture(new Uint8Array(12), 4, 3), { w: 4, h: 3, top: 2 }, new Texture(), { sun: false });
  return rangerMaterials({ lighting, sight: makeSight(), shared: makeFigureShared(), outline });
}

const MATS = ['skin', 'cloth', 'leather', 'mantle', 'cloak', 'hair', 'gear'] as const;
/** The parts whose ornaments shimmer: the tunic's knotwork, the leather's vines and gems, the quiver's vine. */
const SHIMMER = ['cloth', 'leather', 'gear'];
/** The parts without a relief: the skin and the hair are smooth paint on modelled shapes. */
const SMOOTH = ['body', 'head', 'hair', 'hairUp'];
const DERIVATIVE = /\b(fwidth|dFdx|dFdy|dpdx|dpdy)\s*\(/;
/** The 14 lines of shader code that end with the line matching `last`. */
function before(code: string, last: RegExp): string {
  const lines = code.split('\n'), i = lines.findIndex((l) => last.test(l));
  expect(i).toBeGreaterThan(14);
  return lines.slice(i - 13, i + 1).join('\n').replace(/;\s*$/, ';');
}
/** How often the shader calls the function `name` (its own definition not counted). */
const calls = (code: string, name: string): number => (code.match(new RegExp(`\\b${name}\\s*\\(`, 'g'))?.length ?? 0) - (new RegExp(`^\\s*(fn|\\w+) ${name}\\s*\\(`, 'm').test(code) ? 1 : 0);
/** A shown colour's relative luminance (sRGB hex), painted `times` as bright. */
const luminance = (hex: number, times = 1): number => rgbOf(hex).map((c) => Math.min(1, c * times)).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * LUM[i], 0);

describe('the Ranger\'s paint table', () => {
  const C = RANGER_PAINT.colour;

  it('the vine, the knotwork and the gems are brighter than their ground by the gap: they read without hue', () => {
    expect(RANGER_PAINT.ornGap).toBeGreaterThanOrEqual(0.25);
    // the grain multiplies the leather by 1 + (g - 0.5) * mottle, g up to 1; a crease only darkens it: the gap holds at the grain's brightest
    const brightest = 1 + RANGER_PAINT.leather.mottle / 2;
    expect(luminance(C.vine) - luminance(C.leather, brightest)).toBeGreaterThanOrEqual(RANGER_PAINT.ornGap);
    for (const k of ['tunic', 'darkCloth'] as const) expect(luminance(C.knot) - luminance(C[k]), k).toBeGreaterThanOrEqual(RANGER_PAINT.ornGap);
    for (const k of ['leather', 'boot'] as const) expect(luminance(C.gem) - luminance(C[k], brightest), k).toBeGreaterThanOrEqual(RANGER_PAINT.ornGap);
    // from afar the ornaments are a tint: part of them still shows, never all
    expect(RANGER_PAINT.far).toBeGreaterThan(0); expect(RANGER_PAINT.far).toBeLessThan(0.5);
  });

  it('neighbouring materials differ in brightness, not only in hue', () => {
    const apart = (a: keyof typeof C, b: keyof typeof C, by: number) => expect(Math.max(luminance(C[a]), luminance(C[b])) / Math.min(luminance(C[a]), luminance(C[b])), `${a} against ${b}`).toBeGreaterThanOrEqual(by);
    // the figure at game size: the cloak and the hood against the tunic and against the mantle, the face in the hood
    apart('tunic', 'cloak', 1.5); apart('cloak', 'featherDark', 1.5); apart('skin', 'cloak', 5); apart('cloak', 'lining', 2);
    apart('tunic', 'leather', 1.5); apart('leather', 'boot', 1.8); apart('tunic', 'darkCloth', 3); apart('featherGreen', 'featherDark', 1.4);
    // the fittings on the leather and on the feathers, a gem in its gold frame
    apart('gold', 'leather', 3); apart('gold', 'featherDark', 3); apart('gem', 'gold', 1.8); apart('gold', 'darkMetal', 3);
    apart('hair', 'skin', 1.4); apart('brow', 'skin', 2); apart('brow', 'hair', 3); apart('skin', 'earring', 2);
  });

  it('the paint reads no shape: from body.ts it takes the material numbers alone, and no resting position', () => {
    const src = readFileSync(join(SRC, 'render3d/ranger/paint.ts'), 'utf8');
    const fromBody = [...src.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+'\.\/body'/g)].flatMap((m) => m[1].split(',').map((s) => s.trim()).filter(Boolean));
    expect(fromBody.sort()).toEqual(['RANGER_MAT', 'RANGER_TAG']);
    expect(specifiers(src).sort()).toEqual(['../skin/nodes', './body', 'three/tsl']);
    expect(src).not.toMatch(/attribute\(|positionLocal|positionWorld/);
  });

  it('the shimmer stays under the bloom\'s threshold, also at a cast\'s peak', () => {
    const S = RANGER_PAINT.shimmer, light = S.colour.reduce((s, c, i) => s + c * LUM[i], 0);
    // a cast doubles it (`1 + cast`)
    expect(S.peak * S.gain * 2 * light).toBeLessThan(BLOOM.threshold);
    expect(S.cap).toBeLessThan(BLOOM.threshold);
    expect(S.peak).toBeGreaterThan(0); expect(S.rest).toBeLessThan(1);
  });

  it('the paint\'s four floats', () => {
    expect(PAINT_OF).toEqual({ clock: 0, shimmer: 1, cast: 2, wet: 3 });
  });
});

describe('the Ranger\'s materials', () => {
  it('are opaque, cut by alpha and two-sided; one set of bones; no hull unless asked', () => {
    const m = make();
    for (const k of MATS) {
      expect(m[k].side).toBe(DoubleSide);
      expect(m[k].transparent).toBe(false);
      expect(m[k].depthWrite).toBe(true);
      expect(m[k].alphaTest).toBe(0.5);
    }
    expect(new Set(MATS.map((k) => m[k])).size).toBe(7);
    expect(m.hull).toBeNull();
    expect(m.bones.array.length).toBe(BONES);
    expect(SKIN_PARTS.map((k) => MATS.find((n) => m[n] === materialOf(m, k)))).toEqual(['skin', 'skin', 'hair', 'hair', 'cloak', 'cloak', 'cloth', 'leather', 'mantle', 'cloak']);
    m.dispose();
  });

  it('the outline hull shows its inside and is freed with the set', () => {
    const m = make(0.5);
    expect(m.hull!.side).toBe(BackSide);
    // it writes no depth: the figure, drawn after it, covers it wherever the figure is
    expect(m.hull!.depthWrite).toBe(false);
    let freed = 0;
    m.hull!.addEventListener('dispose', () => freed++);
    m.dispose();
    expect(freed).toBe(1);
  });

  it('the paint uniform is the owner\'s own, and starts with the shimmer on', () => {
    const a = make(), b = make();
    expect(a.pose.life).not.toBe(b.pose.life);
    expect(a.pose.life.value).not.toBe(b.pose.life.value);
    expect(a.pose.life.value.toArray()).toEqual([0, 1, 0, 0]);
    a.dispose(); b.dispose();
  });

  for (const [name, B] of [['GLSL', GLSLNodeBuilder], ['WGSL', WGSLNodeBuilder]] as [string, Builder][]) {
    describe(name, () => {
      const skin = testRangerSkin();
      const m = make(0.5);
      const built = [...SKIN_PARTS.map((k) => ({ k: k as string, g: geometryOf(skin[k]), mat: materialOf(m, k) })), { k: 'gear', g: gearGeometry(testGearSkin().bow, GEAR_BASE), mat: m.gear }]
        .map(({ k, g, mat }) => ({ k, f: fragment(B, mat, { compare: true, geometry: g }), v: vertex(B, mat, { compare: true, geometry: g }), tex: fragmentTextures(B, mat, { compare: true, geometry: g }) }));

      it('every material builds; the bones are a uniform buffer', () => {
        for (const { k, f, v } of built) {
          expect(v.length, k).toBeGreaterThan(0);
          expect(f, k).toMatch(/lightAmbient/);
          if (B === WGSLNodeBuilder) expect(v, k).toMatch(new RegExp(`array< mat4x4<f32>, ${BONES} >`));
          expect(v, k).toMatch(/skinIndex/);
          expect(v, k).toMatch(/skinWeight/);
        }
        const hull = { f: fragment(B, m.hull!, { compare: true, geometry: geometryOf(skin.body) }), v: vertex(B, m.hull!, { compare: true, geometry: geometryOf(skin.body) }) };
        expect(hull.v).toMatch(/skinIndex/);
        // the hull is not lit and not painted
        expect(hull.f).not.toMatch(/lightAmbient|rangerVine|demonFbm/);
      });

      it('no picture is read: every part binds the same textures (the light\'s), the hair with the least paint among them', () => {
        const plain = built.find((b) => b.k === 'hair')!.tex;
        expect(plain.length).toBeGreaterThan(0);
        for (const { k, tex } of built) expect(tex.filter((t) => !plain.includes(t)), k).toEqual([]);
      });

      it('every derivative stands outside branches, and the paint takes them from the top level', () => {
        for (const { k, f } of built) {
          const inBranch = readsInBranches(f);
          expect(inBranch.filter((l) => DERIVATIVE.test(l)), k).toEqual([]);
          // the lighting's own lava read under its `darkOnly` switch is the only read the heuristic reports
          expect(inBranch.length, k).toBeLessThanOrEqual(1);
          // the pixel's width on the resting skin is taken once, for every part with a pattern (the skin and the hair have none)
          expect(f.split('\n').filter((l) => /^\s*rangerPx = /.test(l)).length, k).toBe(SMOOTH.includes(k) ? 0 : 1);
        }
        // the relief: cloth, leather, the mantle's feathers, the cloak's wool and the gear; the skin and the hair are smooth
        for (const { k, f } of built) expect(/rangerRelief/.test(f), k).toBe(!SMOOTH.includes(k));
      });

      it('the paint is cheap: at most one fbm, no cells, the vine written once', () => {
        for (const { k, f } of built) {
          expect(calls(f, 'demonFbm'), k).toBeLessThanOrEqual(1);
          expect(f, k).not.toMatch(/demonVoro/);
          expect(calls(f, 'rangerVine'), k).toBe(k === 'leather' ? 1 : 0);
          // the gear has the shared gear's own paint, with its own vine
          expect(calls(f, 'gearVine'), k).toBe(k === 'gear' ? 1 : 0);
          expect(f.length, k).toBeLessThan(120000);
        }
        expect(calls(built.find((b) => b.k === 'hair')!.f, 'demonFbm')).toBe(0);
      });

      it('the gear\'s shader has no layer for the swords and the shield (#493): no metal, no rune lines, no picture', () => {
        const gear = built.find((b) => b.k === 'gear')!;
        expect(gear.f).not.toMatch(/metalSky|metalGlint|paladinGlow|goldGrain/);
        expect(gear.tex.filter((t) => !built.find((b) => b.k === 'hair')!.tex.includes(t))).toEqual([]);
      });

      it('the last step of every material blacks out a colour that is not finite or too large', () => {
        for (const { k, f } of built) {
          const block = before(f, /^\s*rangerSafe = (\w+);/);
          expect(block, k).toMatch(/if \( \( dot\( (\w+), \1 \) < 100000000\.0 \) \) \{\s*(\w+) = \1;\s*\} else \{\s*\2 = vec3(<f32>)?\( 0\.0, 0\.0, 0\.0 \);\s*\}\s*rangerSafe = \2;$/);
          const rest = f.slice(f.indexOf(block) + block.length);
          expect(rest, k).not.toMatch(/demonShown|lightAmbient/);
        }
      });

      it('a stone Ranger does not shimmer: the shimmer\'s factor is 0 by the tint\'s stone flag; the other parts have no shimmer at all', () => {
        for (const { k, f } of built) {
          if (!SHIMMER.includes(k)) { expect(f, k).not.toMatch(/rangerGlow|demonShown/); continue; }
          const block = before(f, /^\s*rangerGlow = (\w+);/);
          const pick = /if \( (\w+) \) \{\s*(\w+) = 0\.0;\s*\} else \{\s*\2 = ([\d.]+);\s*\}\s*rangerGlow = \2;$/.exec(block);
          expect(pick, k).not.toBeNull();
          expect(Number(pick![3]), k).toBe(RANGER_PAINT.shimmer.gain);
          // the stone flag is the tint's fourth float (`packLook`), the one the albedo's grey reads too
          expect(f, k).toMatch(new RegExp(`${pick![1]} = \\( (?:object\\.)?\\w+\\.w > 0\\.5 \\);`));
          // the same flag turns the albedo grey: the tint's, not the paint's uniform
          const stone = new RegExp(`${pick![1]} = \\( ((?:object\\.)?\\w+)\\.w > 0\\.5 \\);`).exec(f)![1];
          // the one shimmer light is multiplied by it, and nothing else reaches the film curve
          const lights = f.split('\n').filter((l) => /\* vec3(<f32>)?\( rangerGlow \)/.test(l));
          expect(lights.length, k).toBe(1);
          // that light is the paint's: its clock, its level and the cast come from the life uniform, each level held in 0..1
          const life = /((?:object\.)?\w+)\.x \* [\d.]+ \)/.exec(lights[0])![1];
          expect(life, k).not.toBe(stone);
          for (const c of ['y', 'z']) expect(lights[0].includes(`clamp( ${life}.${c}, 0.0, 1.0 )`), `${k} ${c}`).toBe(true);
        }
      });

      it('no shimmer lifts a pixel over the cap: what it adds is scaled by the room left under it', () => {
        for (const { k, f } of built) {
          const room = f.split('\n').filter((l) => /^\s*rangerRoom = /.test(l));
          expect(room.length, k).toBe(SHIMMER.includes(k) ? 1 : 0);
          if (!room.length) continue;
          // room = clamp((cap - brightness of the lit colour) / brightness of the added light, 0, 1), by the bloom's own weights
          const m = /rangerRoom = clamp\( \( \( ([\d.]+) - dot\( (\w+), vec3(?:<f32>)?\( 0\.2126, 0\.7152, 0\.0722 \) \) \) \/ max\( dot\( (\w+), vec3(?:<f32>)?\( 0\.2126, 0\.7152, 0\.0722 \) \), 0\.0001 \) \), 0\.0, 1\.0 \);/.exec(room[0]);
          expect(m, k).not.toBeNull();
          expect(Number(m![1]), k).toBe(RANGER_PAINT.shimmer.cap);
          // the colour is the lit one plus the added light times the room, and that sum is what the guard takes
          expect(f, k).toMatch(new RegExp(`\\( ${m![2]} \\+ \\( ${m![3]} \\* vec3(<f32>)?\\( rangerRoom \\) \\) \\)`));
        }
      });
    });
  }
});
