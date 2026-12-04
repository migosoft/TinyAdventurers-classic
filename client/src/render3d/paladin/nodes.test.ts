import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { BackSide, DataTexture, DoubleSide, GLSLNodeBuilder, Texture, WGSLNodeBuilder } from 'three/webgpu';
import { BLOOM } from '../bloom';
import { LUM } from '../film';
import { makeLighting } from '../lightNodes';
import { viewTowardUniform } from '../materials';
import { makeSight } from '../sightNodes';
import { fragment, fragmentTextures, readsInBranches, vertex, type Builder } from '../shaderCode.testutil';
import { makeFigureShared } from '../models/nodes';
import { geometryOf } from '../skin/layer';
import { METAL } from '../skin/metal';
import { buildGearSkin } from '../gear/shapes';
import { gearGeometry } from '../gear/skinFile';
import { BONES, GEAR_BASE, SKIN_PARTS, buildPaladinSkin } from './body';
import { PAINT_OF, PALADIN_PAINT, materialOf, mirrorSky, paladinMaterials } from './nodes';
import { RUNE_STRIP, rgbOf, runeStrip } from './paint';

function make(o: { outline?: number; sun?: boolean } = {}) {
  const lighting = makeLighting(new DataTexture(new Uint8Array(12), 4, 3), { w: 4, h: 3, top: 2 }, new Texture(), { sun: !!o.sun });
  return paladinMaterials({ lighting, sight: makeSight(), shared: makeFigureShared(), toward: viewTowardUniform(), ...o });
}

const MATS = ['mail', 'plate', 'cloth', 'plume', 'skin', 'hair', 'gear'] as const;
const DERIVATIVE = /\b(fwidth|dFdx|dFdy|dpdx|dpdy)\s*\(/;
/** The 14 lines of shader code that end with the line matching `last`. */
function before(code: string, last: RegExp): string {
  const lines = code.split('\n'), i = lines.findIndex((l) => last.test(l));
  expect(i).toBeGreaterThan(14);
  return lines.slice(i - 13, i + 1).join('\n').replace(/;\s*$/, ';');
}
/** How often the shader calls the function `name` (its own definition not counted). */
const calls = (code: string, name: string): number => (code.match(new RegExp(`\\b${name}\\s*\\(`, 'g'))?.length ?? 0) - (new RegExp(`^\\s*(fn|\\w+) ${name}\\s*\\(`, 'm').test(code) ? 1 : 0);
/** A shown colour's relative luminance (sRGB, 0..1 floats). */
const luminance = (rgb: readonly number[]): number => rgb.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * LUM[i], 0);

describe('the Paladin\'s paint table', () => {
  const C = PALADIN_PAINT.colour, U = PALADIN_PAINT.rune, K = PALADIN_PAINT.cloth;
  const lum = (k: keyof typeof C) => luminance(rgbOf(C[k]));

  it('the rune\'s colour is brighter than the steel by the gap: the lines read without hue', () => {
    expect(U.gap).toBeGreaterThanOrEqual(0.25);
    for (const k of ['steel', 'steelDark', 'boss', 'rivet'] as const) expect(luminance(U.colour) - lum(k), k).toBeGreaterThanOrEqual(U.gap);
    // as painted: the age's cloud lifts the steel by at most half its mottle
    expect(luminance(U.colour) - luminance(rgbOf(C.steel).map((c) => c * (1 + PALADIN_PAINT.steel.mottle / 2)))).toBeGreaterThanOrEqual(U.gap);
  });

  it('the rune\'s light stays under the bloom\'s threshold, also at a cast\'s peak', () => {
    const light = U.colour.reduce((s, c, i) => s + c * LUM[i], 0);
    // a cast doubles it (`1 + cast`)
    expect(U.peak * U.gain * 2 * light).toBeLessThan(BLOOM.threshold);
    expect(U.cap).toBeLessThan(BLOOM.threshold);
    expect(U.peak).toBeGreaterThan(0); expect(U.rest).toBeLessThan(1);
    // the sun's glimmer too: a slight warm light, never off between its waves, slow
    const G = PALADIN_PAINT.glimmer, glim = G.colour.reduce((s, c, i) => s + c * LUM[i], 0);
    expect(G.peak * U.gain * glim).toBeLessThan(BLOOM.threshold / 2);
    expect(G.rest).toBeGreaterThan(0); expect(G.rest).toBeLessThan(1); expect(G.speed).toBeLessThan(U.speed);
    expect(G.colour[0]).toBeGreaterThan(G.colour[1]); expect(G.colour[1]).toBeGreaterThan(G.colour[2]);
  });

  it('the tabard\'s rune bands: one along the hem above its tear, a narrower one down each side that ends above it; the runes are about as tall as wide', () => {
    const E = K.runes, fill = PALADIN_PAINT.rune.fill, box = RUNE_STRIP.box;
    expect(E.hem[0]).toBeGreaterThan(2 / 3); expect(E.hem[1]).toBeLessThan(1 - K.tear[0]);
    expect(E.sideV[1]).toBeLessThan(E.hem[0]); expect(E.side[0]).toBeGreaterThan(0); expect(E.side[1]).toBeLessThan(0.2);
    const hemWide = (E.hem[1] - E.hem[0]) * K.tabardLong, sideWide = (E.side[1] - E.side[0]) * K.tabardWide;
    expect(sideWide).toBeLessThan(hemWide);
    // a rune's cell along a band against its height across it: the strip's box, within a third
    const shape = (cell: number, wide: number) => (cell * fill[0]) / (wide * fill[1]) / (box[0] / box[1]);
    for (const s of [shape(K.tabardWide / E.hemN, hemWide), shape(((E.sideV[1] - E.sideV[0]) * K.tabardLong) / E.sideN, sideWide)]) { expect(s).toBeGreaterThan(0.67); expect(s).toBeLessThan(1.5); }
    expect(E.glow).toBeGreaterThan(0); expect(E.glow).toBeLessThanOrEqual(1);
    // the rear panels' marks too, above the deepest tear
    expect(K.marks[0]).toBeGreaterThan(2 / 3); expect(K.marks[1]).toBeLessThan(1 - K.tear[1]);
  });

  it('neighbouring materials differ in brightness, not only in hue', () => {
    const apart = (a: keyof typeof C, b: keyof typeof C, by: number) => expect(Math.max(lum(a), lum(b)) / Math.min(lum(a), lum(b)), `${a} against ${b}`).toBeGreaterThanOrEqual(by);
    apart('steel', 'mail', 3); apart('steel', 'belt', 2); apart('tabard', 'thread', 2.5); apart('tabard', 'steel', 1.5); apart('rear', 'mark', 2.5); apart('tabard', 'rear', 1.5);
    apart('belt', 'leather', 2); apart('skin', 'hair', 5); apart('skin', 'brow', 8); apart('steel', 'slit', 50);
  });

  it('the paint\'s four floats', () => {
    expect(PAINT_OF).toEqual({ clock: 0, runes: 1, cast: 2, wet: 3 });
  });

  it('paint.ts takes no screen derivative: nodes.ts takes them at its top level', () => {
    expect(readFileSync(new URL('./paint.ts', import.meta.url), 'utf8')).not.toMatch(/\b(dFdx|dFdy|fwidth)\b/);
  });
});

describe('the Paladin\'s materials', () => {
  it('are opaque, cut by alpha and two-sided; the helmet has the plate\'s; one set of bones; no hull unless asked', () => {
    const m = make();
    for (const k of MATS) {
      expect(m[k].side).toBe(DoubleSide);
      expect(m[k].transparent).toBe(false);
      expect(m[k].depthWrite).toBe(true);
      expect(m[k].alphaTest).toBe(0.5);
    }
    expect(new Set(MATS.map((k) => m[k])).size).toBe(7);
    expect(m.helm).toBe(m.plate);
    expect(m.hull).toBeNull();
    expect(m.bones.array.length).toBe(BONES);
    expect(SKIN_PARTS.map((k) => MATS.find((n) => m[n] === materialOf(m, k)))).toEqual(['mail', 'plate', 'cloth', 'plate', 'plume', 'skin', 'hair']);
    m.dispose();
  });

  it('the outline hull shows its inside and is freed with the set', () => {
    const m = make({ outline: 0.5 });
    expect(m.hull!.side).toBe(BackSide);
    expect(m.hull!.depthWrite).toBe(false);
    let freed = 0;
    m.hull!.addEventListener('dispose', () => freed++);
    m.dispose();
    expect(freed).toBe(1);
  });

  it('the paint uniform is the owner\'s own, and starts with the runes on', () => {
    const a = make(), b = make();
    expect(a.pose.life).not.toBe(b.pose.life);
    expect(a.pose.life.value.toArray()).toEqual([0, 1, 0, 0]);
    a.dispose(); b.dispose();
  });

  const skin = buildPaladinSkin(JSON.parse(readFileSync(new URL('../../../assets-src/paladin/body.json', import.meta.url), 'utf8')));
  const gear = buildGearSkin(0.05, JSON.parse(readFileSync(new URL('../../../assets-src/gear/gear.json', import.meta.url), 'utf8')));
  for (const [name, B] of [['GLSL', GLSLNodeBuilder], ['WGSL', WGSLNodeBuilder]] as [string, Builder][]) {
    describe(name, () => {
      const m = make({ outline: 0.5 });
      // every part with its own material, and the gear's on the shield
      const built = [...SKIN_PARTS.map((k) => ({ k: k as string, g: geometryOf(skin[k]), mat: materialOf(m, k) })), { k: 'gear', g: gearGeometry(gear.kiteShield, GEAR_BASE), mat: m.gear }]
        .map(({ k, g, mat }) => ({ k, f: fragment(B, mat, { compare: true, geometry: g }), v: vertex(B, mat, { compare: true, geometry: g }), tex: fragmentTextures(B, mat, { compare: true, geometry: g }) }));
      // the gear's swords and the shield's rim are steel too, with the rim's rune lines
      const STEEL = ['plate', 'helm', 'gear'];

      it('every material builds; the bones are a uniform buffer', () => {
        for (const { k, f, v } of built) {
          expect(v.length, k).toBeGreaterThan(0);
          expect(f, k).toMatch(/lightAmbient/);
          if (B === WGSLNodeBuilder) expect(v, k).toMatch(new RegExp(`array< mat4x4<f32>, ${BONES} >`));
          expect(v, k).toMatch(/skinIndex/);
          expect(v, k).toMatch(/skinWeight/);
        }
        const hull = { f: fragment(B, m.hull!, { compare: true, geometry: geometryOf(skin.plate) }), v: vertex(B, m.hull!, { compare: true, geometry: geometryOf(skin.plate) }) };
        expect(hull.v).toMatch(/skinIndex/);
        expect(hull.f).not.toMatch(/lightAmbient|metalSky|demonFbm/);
      });

      it('only the steel reads pictures of its own: the mirrored sky and the rune strip, each once; the cloth the rune strip once, for the tabard\'s bands', () => {
        const plain = built.find((b) => b.k === 'hair')!.tex;
        for (const { k, tex } of built) {
          const own = tex.filter((t) => !plain.includes(t));
          if (STEEL.includes(k)) {
            expect(own.filter((t) => t === mirrorSky()), k).toHaveLength(1); expect(own.filter((t) => t === runeStrip()), k).toHaveLength(1);
            expect(own, k).toHaveLength(2);
          }
          else if (k === 'cloth') expect(own, k).toEqual([runeStrip()]);
          else expect(own, k).toEqual([]);
        }
      });

      it('every derivative stands outside branches, and the paint takes the pixel\'s width from the top level', () => {
        for (const { k, f } of built) {
          const inBranch = readsInBranches(f);
          expect(inBranch.filter((l) => DERIVATIVE.test(l)), k).toEqual([]);
          // the lighting's own lava read under its `darkOnly` switch is the only read the heuristic reports
          expect(inBranch.length, k).toBeLessThanOrEqual(1);
          // taken once for every painted part
          expect(f.split('\n').filter((l) => /^\s*paladinPx = /.test(l)).length, k).toBe(1);
        }
      });

      it('the paint is cheap: at most one fbm (the gear two: the shared paint\'s and its layer for swords and shield), no cells', () => {
        for (const { k, f } of built) {
          expect(calls(f, 'demonFbm'), k).toBeLessThanOrEqual(k === 'gear' ? 2 : 1);
          expect(f, k).not.toMatch(/demonVoro/);
          expect(f.length, k).toBeLessThan(120000);
        }
      });

      it('the last step of every material blacks out a colour that is not finite or too large', () => {
        for (const { k, f } of built) {
          const block = before(f, /^\s*paladinSafe = (\w+);/);
          expect(block, k).toMatch(/if \( \( dot\( (\w+), \1 \) < 100000000\.0 \) \) \{\s*(\w+) = \1;\s*\} else \{\s*\2 = vec3(<f32>)?\( 0\.0, 0\.0, 0\.0 \);\s*\}\s*paladinSafe = \2;$/);
          const rest = f.slice(f.indexOf(block) + block.length);
          expect(rest, k).not.toMatch(/demonShown|lightAmbient|metalSky/);
        }
      });

      it('a stone Paladin has no rune lines and no mirror: the rune\'s factor is 0 by the tint\'s stone flag; with the runes off the term is 0', () => {
        for (const { k, f } of built) {
          if (k !== 'cloth') { if (!STEEL.includes(k)) { expect(f, k).not.toMatch(/paladinGlow|demonShown|metalSky/); continue; } } else expect(f, k).not.toMatch(/metalSky/);
          const block = before(f, /^\s*paladinGlow = (\w+);/);
          const pick = /if \( (\w+) \) \{\s*(\w+) = 0\.0;\s*\} else \{\s*\2 = ([\d.]+);\s*\}\s*paladinGlow = \2;$/.exec(block);
          expect(pick, k).not.toBeNull();
          expect(Number(pick![3]), k).toBe(PALADIN_PAINT.rune.gain);
          // the stone flag is the tint's fourth float (`packLook`), the one the albedo's grey reads too
          const stone = new RegExp(`${pick![1]} = \\( ((?:object\\.)?\\w+)\\.w > 0\\.5 \\);`).exec(f);
          expect(stone, k).not.toBeNull();
          // the one rune light is multiplied by it, and nothing else reaches the film curve
          const lights = f.split('\n').filter((l) => /\* vec3(<f32>)?\( paladinGlow \)/.test(l));
          expect(lights.length, k).toBe(1);
          // that light is a product with the paint's levels: the clock, the runes' switch and the cast, each level held in 0..1
          // (so `life[runes]` 0 makes it 0, and a cast at most doubles it)
          const life = /((?:object\.)?\w+)\.x \* [\d.]+ \)/.exec(lights[0])![1];
          expect(life, k).not.toBe(stone![1]);
          expect(lights[0].includes(`* clamp( ${life}.y, 0.0, 1.0 ) )`), k).toBe(true);
          expect(lights[0].includes(`( clamp( ${life}.z, 0.0, 1.0 ) + 1.0 )`), k).toBe(true);
          expect(lights[0], k).not.toMatch(/\+ vec3/);
          // the same flag picks the plain lit stone over the mirror
          expect(f, k).toMatch(new RegExp(`if \\( ${pick![1]} \\) \\{`));
        }
      });

      it('no rune lifts a pixel over the cap: what it adds is scaled by the room left under it', () => {
        for (const { k, f } of built) {
          const room = f.split('\n').filter((l) => /^\s*paladinRoom = /.test(l));
          expect(room.length, k).toBe(STEEL.includes(k) || k === 'cloth' ? 1 : 0);
          if (!room.length) continue;
          const r = /paladinRoom = clamp\( \( \( ([\d.]+) - dot\( (\w+), vec3(?:<f32>)?\( 0\.2126, 0\.7152, 0\.0722 \) \) \) \/ max\( dot\( (\w+), vec3(?:<f32>)?\( 0\.2126, 0\.7152, 0\.0722 \) \), 0\.0001 \) \), 0\.0, 1\.0 \);/.exec(room[0]);
          expect(r, k).not.toBeNull();
          expect(Number(r![1]), k).toBe(PALADIN_PAINT.rune.cap);
          expect(f, k).toMatch(new RegExp(`\\( ${r![2]} \\+ \\( ${r![3]} \\* vec3(<f32>)?\\( paladinRoom \\) \\) \\)`));
        }
        expect(PALADIN_PAINT.rune.cap).toBeLessThanOrEqual(METAL.most);
      });

      it('the cloth and the plume are cut where the paint tears them; the sun\'s lobe only in a world with a sun', () => {
        for (const { k, f } of built) expect(f, k).not.toMatch(/sunClouds/);
        const sunny = make({ sun: true });
        expect(fragment(B, sunny.plate, { compare: true, geometry: geometryOf(skin.plate) })).toMatch(/sunClouds/);
        expect(fragment(B, sunny.cloth, { compare: true, geometry: geometryOf(skin.cloth) })).toMatch(/sunClouds/);
        sunny.dispose();
      });
    });
  }
});
