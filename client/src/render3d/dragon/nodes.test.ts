import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SRC } from '../../testutil/importWalk';
import { DataTexture, DoubleSide, GLSLNodeBuilder, MeshBasicNodeMaterial, Texture, WGSLNodeBuilder } from 'three/webgpu';
import { Fn, float, positionWorld, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { makeLighting, type Lighting } from '../lightNodes';
import { makeSight, type Sight } from '../sightNodes';
import { fragment, fragmentTextures, readsInBranches, vertex, type Builder } from '../shaderCode.testutil';
import { makeFigureShared } from '../models/nodes';
import { geometryOf } from '../skin/layer';
import { BONES, PARTS, buildDragonSkin } from './body';
import { LOOKS, type DragonKind } from './look';
import { GLOW, dragonMaterials } from './nodes';
import { PALETTE, SEAM_REACH, seamReach } from './paintSkin';

const KINDS: DragonKind[] = ['red', 'white', 'gold'];
const world = (): { lighting: Lighting; sight: Sight } => ({ lighting: makeLighting(new DataTexture(new Uint8Array(12), 4, 3), { w: 4, h: 3, top: 2 }, new Texture(), { sun: false }), sight: makeSight() });
function make(kind: DragonKind = 'red', w = world()) {
  return dragonMaterials({ ...w, shared: makeFigureShared(), kind });
}
/** A material that only asks the world's light and sight, as every figure does: what it binds is not the paint's. */
function unpainted(w: { lighting: Lighting; sight: Sight }): MeshBasicNodeMaterial {
  const mat = new MeshBasicNodeMaterial();
  mat.colorNode = Fn(() => {
    const lit = w.lighting.lightAt(positionWorld, vec3(0, 1, 0), 0, { self: float(0), darkOnly: uniform(0) });
    return vec4(w.sight.apply(w.lighting.finish(vec3(0.5), lit), positionWorld, vec2(0, 0)), w.sight.shown(float(0), float(0)));
  })();
  return mat;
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

  it('a kind is a row of the table: the paint\'s code never asks which kind it paints', () => {
    for (const f of ['paintSkin.ts', 'paintWing.ts', 'nodes.ts']) {
      const code = readFileSync(join(SRC, 'render3d/dragon', f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
      expect(code, f).not.toMatch(/kind\s*[!=]==?|[!=]==?\s*['"](red|white|gold)['"]|switch\s*\(\s*(o\.)?kind|case\s+['"](red|white|gold)['"]/);
      // the only use of a kind is the table's index
      for (const m of code.matchAll(/['"](red|white|gold)['"]/g)) expect(`${f}: ${m[0]}`).toBe('a kind\'s name outside the table');
    }
  });

  const lum = (c: readonly number[]): number => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  it('the three read apart by lightness, not by hue alone: white lightest, red darkest, a clear step between', () => {
    for (const row of ['skin', 'wingMid', 'arm'] as const) {
      expect(lum(PALETTE.white[row]) - lum(PALETTE.gold[row]), row).toBeGreaterThan(0.15);
      expect(lum(PALETTE.gold[row]) - lum(PALETTE.red[row]), row).toBeGreaterThan(0.2);
    }
    // seen from above it is the back that shows
    const back = (k: DragonKind): number => lum(PALETTE[k].skin.map((c, i) => c * PALETTE[k].back[i]));
    expect(back('white') - back('gold')).toBeGreaterThan(0.15);
    expect(back('gold') - back('red')).toBeGreaterThan(0.2);
  });

  it('the white dragon is cold: nothing of it glows or shines warm, and its skin runs to blue', () => {
    const p = PALETTE.white;
    for (const row of ['seam', 'fire', 'thin', 'eyeIn', 'eyeOut', 'mouth'] as const) {
      expect(p[row][2], row).toBeGreaterThan(p[row][0]);
      expect(p[row][2], row).toBeGreaterThanOrEqual(p[row][1]);
    }
    // the gradient: a back bluer than the flank, scales drifting to blue, the line between them too
    expect(p.back[2]).toBeGreaterThan(p.back[0]);
    expect(p.drift[2]).toBeGreaterThan(p.drift[0]);
    expect(p.between[2]).toBeGreaterThan(p.between[0]);
    // its seam glow stands apart from its pale skin by more than hue: far less red
    expect(p.skin[0] - p.seam[0]).toBeGreaterThan(0.5);
    // little damage against the red one's wings
    expect(p.tears.holes + p.tears.rips).toBeLessThan((PALETTE.red.tears.holes + PALETTE.red.tears.rips) / 2);
  });

  it('only the white dragon has a cold light of its own, and it is blue', () => {
    expect(PALETTE.red.cold).toEqual([0, 0, 0]);
    expect(PALETTE.gold.cold).toEqual([0, 0, 0]);
    const c = PALETTE.white.cold;
    expect(c[2]).toBeGreaterThan(c[1]);
    expect(c[1]).toBeGreaterThan(c[0] * 3);
    // a glimmer, not a lamp: far below the paint's own brightness in full light
    expect(c[2]).toBeLessThan(0.5);
  });

  it('only the gold dragon has a sheen', () => {
    expect(PALETTE.red.sheen).toBe(0);
    expect(PALETTE.white.sheen).toBe(0);
    expect(PALETTE.gold.sheen).toBeGreaterThan(0);
    // paler than the skin, and still gold: red above green above blue
    const s = PALETTE.gold.shine;
    expect(lum(s)).toBeGreaterThan(lum(PALETTE.gold.skin));
    expect(s[0]).toBeGreaterThanOrEqual(s[1]);
    expect(s[1]).toBeGreaterThan(s[2]);
  });

  it('the gold dragon is gold: red above green above blue everywhere, a yellow glow, scales that differ more than the others\'', () => {
    const p = PALETTE.gold;
    for (const row of ['skin', 'belly', 'seam', 'fire', 'thorn', 'wingMid', 'arm', 'thin', 'eyeIn', 'eyeOut'] as const) {
      expect(p[row][0], row).toBeGreaterThan(p[row][1]);
      expect(p[row][1], row).toBeGreaterThan(p[row][2]);
    }
    // yellow, not the red dragon's orange: the seam's green is most of its red
    expect(p.seam[1] / p.seam[0]).toBeGreaterThan(0.75);
    expect(PALETTE.red.seam[1] / PALETTE.red.seam[0]).toBeLessThan(0.5);
    expect(p.vary).toBeGreaterThan(PALETTE.red.vary);
    expect(p.vary).toBeGreaterThan(PALETTE.white.vary);
    expect(p.tears.holes + p.tears.rips).toBeLessThan((PALETTE.red.tears.holes + PALETTE.red.tears.rips) / 2);
  });

  it('the seams\' reach round the belly: ours by default, the look spike\'s on request', () => {
    expect(seamReach.value.toArray()).toEqual([...SEAM_REACH.ours]);
    seamReach.value.fromArray(SEAM_REACH.spike);
    expect(seamReach.value.toArray()).toEqual([0.08, 0.62]);
    seamReach.value.fromArray(SEAM_REACH.ours);
    expect(SEAM_REACH.ours).toEqual([0.12, 0.8]);
  });

  for (const [name, B] of [['GLSL', GLSLNodeBuilder], ['WGSL', WGSLNodeBuilder]] as [string, Builder][]) {
    describe(name, () => {
      const skin = buildDragonSkin(LOOKS.red, 0.3);
      const w = world(), m = make('red', w);
      const built = PARTS.map((k) => {
        const g = geometryOf(skin[k]), mat = m[k];
        return { k, f: fragment(B, mat, { compare: true, geometry: g }), v: vertex(B, mat, { compare: true, geometry: g }), tex: fragmentTextures(B, mat, { compare: true, geometry: g }) };
      });

      it('every material builds for the red dragon; the bones are a uniform buffer within WebGPU\'s limit', () => {
        for (const { f, v } of built) {
          expect(v.length).toBeGreaterThan(0);
          expect(f).toMatch(/lightAmbient/);
          // what the vertex stage declares: one array of matrices, a matrix 64 bytes, within a uniform buffer's 65536
          const arrays = [...v.matchAll(B === WGSLNodeBuilder ? /array< mat4x4<f32>, (\d+) >/g : /^\s*mat4 \w+\[\s*(\d+)\s*\];/gm)].map((a) => Number(a[1]));
          expect(arrays).toEqual([BONES]);
          expect(arrays[0] * 64).toBeLessThan(65536);
          expect(v).toMatch(/skinIndex/);
          expect(v).toMatch(/skinWeight/);
        }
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

      it('no picture is read: no part binds a texture that an unpainted lit material of the same world does not', () => {
        const plain = fragmentTextures(B, unpainted(w), { compare: true });
        expect(plain.length).toBeGreaterThan(0);
        for (const { k, tex } of built) expect(tex.filter((t) => !plain.includes(t)), k).toEqual([]);
      });

      it('the scale search runs only where there are scales: inside a branch, its fade\'s derivative outside', () => {
        for (const k of ['body', 'wing'] as const) {
          const f = built.find((b) => b.k === k)!.f;
          const calls = f.split('\n').filter((l) => /= dragonScales\s*\(/.test(l));
          expect(calls.length, k).toBe(1);
          expect(f, k).toMatch(/if \( [^\n]* \) \{\s*\w+ = dragonScales\s*\(/);
        }
      });

      it('how far round the seams glow is a uniform (the dev page\'s &seam=spike)', () => {
        const f = built.find((b) => b.k === 'body')!.f;
        expect(f).toMatch(/dragonSeam/);
        for (const k of ['wing', 'hard'] as const) expect(built.find((b) => b.k === k)!.f, k).not.toMatch(/dragonSeam/);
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

      it('the white dragon\'s cold light is part of the glow: every part has it, a stone dragon none', () => {
        const o = make('white');
        PARTS.forEach((k, i) => {
          const f = fragment(B, o[k], { compare: true, geometry: geometryOf(skin[k]) });
          expect(f, k).toMatch(/dragonCold/);
          expect(built[i].f, `red ${k}`).not.toMatch(/dragonCold/);
          // it stands in the one sum the glow's factor multiplies (0 for stone)
          expect(f.split('\n').filter((l) => /\* vec3(<f32>)?\( dragonGlow \)/.test(l)).length, k).toBe(1);
          const sum = f.split('\n').find((l) => /\* vec3(<f32>)?\( dragonGlow \)/.test(l))!;
          expect(sum, k).toMatch(/dragonCold/);
          // it goes out with a dead dragon's glow: the cold is multiplied by the pose's `alive`
          expect(f.split('\n').find((l) => /^\s*dragonCold = /.test(l))!, k).toMatch(/dragonAlive/);
        });
        o.dispose();
        const g = make('gold');
        for (const k of PARTS) expect(fragment(B, g[k], { compare: true, geometry: geometryOf(skin[k]) }), `gold ${k}`).not.toMatch(/dragonCold/);
        g.dispose();
      });

      it('gold\'s sheen is part of the colour the light falls on, never of the glow; red and white have no such code', () => {
        const o = make('gold');
        PARTS.forEach((k, i) => {
          const f = fragment(B, o[k], { compare: true, geometry: geometryOf(skin[k]) });
          expect(f, k).toMatch(/dragonSheen/);
          // it is not in the sum of what glows (so it is dark in the dark and lit in the light's colour)
          expect(f.split('\n').find((l) => /\* vec3(<f32>)?\( dragonGlow \)/.test(l))!, k).not.toMatch(/dragonSheen/);
          // it reads the camera's direction, and no derivative or texture of its own in a branch
          expect(readsInBranches(f).filter((l) => DERIVATIVE.test(l)), k).toEqual([]);
          // the camera's forward way is worked out in the vertex stage, not per pixel
          expect(f, k).not.toMatch(/cameraWorldMatrix \*/);
          expect(vertex(B, o[k], { compare: true, geometry: geometryOf(skin[k]) }), k).toMatch(/cameraWorldMatrix \*/);
          expect(built[i].f, `red ${k}`).not.toMatch(/dragonSheen/);
        });
        o.dispose();
        const w = make('white');
        for (const k of PARTS) expect(fragment(B, w[k], { compare: true, geometry: geometryOf(skin[k]) }), `white ${k}`).not.toMatch(/dragonSheen/);
        w.dispose();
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
