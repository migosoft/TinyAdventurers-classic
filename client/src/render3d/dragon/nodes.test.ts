import { describe, expect, it } from 'vitest';
import { DataTexture, DoubleSide, GLSLNodeBuilder, Texture, WGSLNodeBuilder } from 'three/webgpu';
import { makeLighting } from '../lightNodes';
import { makeSight } from '../sightNodes';
import { fragment, fragmentTextures, readsInBranches, vertex, type Builder } from '../shaderCode.testutil';
import { makeFigureShared } from '../models/nodes';
import { geometryOf } from '../skin/layer';
import { BONES, PARTS, buildDragonSkin } from './body';
import { LOOKS, type DragonKind } from './look';
import { GLOW, dragonMaterials } from './nodes';
import { PALETTE } from './paintSkin';

const KINDS: DragonKind[] = ['red', 'white', 'gold'];
function make(kind: DragonKind = 'red') {
  const lighting = makeLighting(new DataTexture(new Uint8Array(12), 4, 3), { w: 4, h: 3, top: 2 }, new Texture(), { sun: false });
  return dragonMaterials({ lighting, sight: makeSight(), shared: makeFigureShared(), kind });
}

const DERIVATIVE = /\b(fwidth|dFdx|dFdy|dpdx|dpdy)\s*\(/;
/** The 14 lines of shader code that end with the line matching `last`. */
function before(code: string, last: RegExp): string {
  const lines = code.split('\n'), i = lines.findIndex((l) => last.test(l));
  expect(i).toBeGreaterThan(14);
  return lines.slice(i - 13, i + 1).join('\n').replace(/;\s*$/, ';');
}

describe('the dragon materials', () => {
  it('are opaque, cut by alpha and two-sided; one set of bones', () => {
    const m = make();
    for (const k of PARTS) {
      expect(m[k].side).toBe(DoubleSide);
      expect(m[k].transparent).toBe(false);
      expect(m[k].depthWrite).toBe(true);
      expect(m[k].alphaTest).toBe(0.5);
    }
    expect(new Set(PARTS.map((k) => m[k])).size).toBe(3);
    expect(m.bones.array.length).toBe(BONES);
    let freed = 0;
    for (const k of PARTS) m[k].addEventListener('dispose', () => freed++);
    m.dispose();
    expect(freed).toBe(3);
  });

  it('the pose uniforms are the owner\'s own: two sets share none', () => {
    const a = make(), b = make();
    for (const k of ['life', 'glow', 'gaze'] as const) {
      expect(a.u.pose[k]).not.toBe(b.u.pose[k]);
      expect(a.u.pose[k].value).not.toBe(b.u.pose[k].value);
      expect(a.u.pose[k].value.toArray().length).toBe(4);
    }
    a.dispose(); b.dispose();
  });

  it('the colours are a table by kind: every kind has every row, and a stone dragon\'s glow is 0', () => {
    const rows = Object.keys(PALETTE.red).sort();
    expect(rows.length).toBeGreaterThan(10);
    for (const k of KINDS) expect(Object.keys(PALETTE[k]).sort(), k).toEqual(rows);
    // the kinds differ in the table's numbers
    expect(PALETTE.white.skin).not.toEqual(PALETTE.red.skin);
    expect(GLOW.gain).toBeGreaterThan(0);
    expect(GLOW.stone).toBe(0);
  });

  for (const [name, B] of [['GLSL', GLSLNodeBuilder], ['WGSL', WGSLNodeBuilder]] as [string, Builder][]) {
    describe(name, () => {
      const skin = buildDragonSkin(LOOKS.red, 0.3);
      const m = make('red');
      const built = PARTS.map((k) => {
        const g = geometryOf(skin[k]), mat = m[k];
        return { k, f: fragment(B, mat, { compare: true, geometry: g }), v: vertex(B, mat, { compare: true, geometry: g }), tex: fragmentTextures(B, mat, { compare: true, geometry: g }) };
      });

      it('every material builds for the red dragon; the bones are a uniform buffer within WebGPU\'s limit', () => {
        for (const { f, v } of built) {
          expect(v.length).toBeGreaterThan(0);
          expect(f).toMatch(/lightAmbient/);
          if (B === WGSLNodeBuilder) expect(v).toMatch(new RegExp(`array< mat4x4<f32>, ${BONES} >`));
          expect(v).toMatch(/skinIndex/);
          expect(v).toMatch(/skinWeight/);
        }
        // a skeleton may grow to 128 bones (body.test.ts) and still fit
        expect(BONES).toBeLessThanOrEqual(128);
        expect(128 * 16 * 4).toBeLessThan(65536);
      });

      it('white and gold build from the same code with their own numbers', () => {
        for (const kind of ['white', 'gold'] as const) {
          const o = make(kind);
          PARTS.forEach((k, i) => {
            const f = fragment(B, o[k], { compare: true, geometry: geometryOf(skin[k]) });
            expect(f, `${kind} ${k}`).toMatch(/lightAmbient/);
            expect(f === built[i].f, `${kind} ${k}`).toBe(false);
            expect(readsInBranches(f).filter((l) => DERIVATIVE.test(l)), `${kind} ${k}`).toEqual([]);
          });
          o.dispose();
        }
      });

      it('no picture is read: the paint binds no texture the plain lit hard parts do not', () => {
        const plain = built.find((b) => b.k === 'hard')!.tex;
        expect(plain.length).toBeGreaterThan(0);
        for (const { tex } of built) expect(tex.filter((t) => !plain.includes(t))).toEqual([]);
      });

      it('the light and every derivative stand outside branches', () => {
        for (const { k, f } of built) {
          const inBranch = readsInBranches(f);
          // the lighting's own lava read under its `darkOnly` switch is the only read the heuristic reports, once per `lightAt`
          expect(inBranch.filter((l) => DERIVATIVE.test(l)), k).toEqual([]);
          expect(inBranch.length, k).toBeLessThanOrEqual(k === 'wing' ? 2 : 1);
        }
        // the scales' relief and the webbing's face normal come from screen derivatives
        for (const k of ['body', 'wing'] as const) expect(built.find((b) => b.k === k)!.f, k).toMatch(DERIVATIVE);
      });

      it('the scales and the noise are functions written once and called', () => {
        const f = built.find((b) => b.k === 'body')!.f;
        const defs = f.split('\n').filter((l) => new RegExp(B === WGSLNodeBuilder ? '^fn dragonScales\\b' : '^\\w+ dragonScales\\s*\\(').test(l.trim()));
        expect(defs.length).toBe(1);
        expect(f.length).toBeLessThan(150000);
      });

      it('the last step of every material blacks out a colour that is not finite or too large', () => {
        for (const { k, f } of built) {
          const block = before(f, /^\s*dragonSafe = (\w+);/);
          expect(block, k).toMatch(/if \( \( dot\( (\w+), \1 \) < 100000000\.0 \) \) \{\s*(\w+) = \1;\s*\} else \{\s*\2 = vec3(<f32>)?\( 0\.0, 0\.0, 0\.0 \);\s*\}\s*dragonSafe = \2;$/);
          // and nothing but the sight and the alpha comes after it
          const rest = f.slice(f.indexOf(block) + block.length);
          expect(rest, k).not.toMatch(/lightAmbient|dragonScales/);
        }
      });

      it('a stone dragon does not glow: the glow\'s factor is 0 by the tint\'s stone flag', () => {
        for (const { k, f } of built) {
          const block = before(f, /^\s*dragonGlow = (\w+);/);
          expect(block, k).toMatch(/(\w+) = \( (?:object\.)?(\w+)\.w > 0\.5 \);\s*if \( \1 \) \{\s*(\w+) = 0\.0;\s*\} else \{\s*\3 = [\d.]+;\s*\}\s*dragonGlow = \3;$/);
          expect(Number(/else \{\s*\w+ = ([\d.]+);/.exec(block)![1]), k).toBe(GLOW.gain);
          // every glow goes through it: the one sum of the emissive colours is multiplied by it
          expect(f.split('\n').filter((l) => /\* vec3(<f32>)?\( dragonGlow \)/.test(l)).length, k).toBe(1);
        }
      });

      it('the webbing bellies and pleats in the vertex stage; the other parts do not', () => {
        for (const { k, v } of built) expect(/dragonBillow/.test(v), k).toBe(k === 'wing');
      });

      it('light comes through the webbing: the wing asks the light a second time, the other parts once', () => {
        for (const { k, f } of built) expect(/dragonBack/.test(f), k).toBe(k === 'wing');
      });
    });
  }
});
