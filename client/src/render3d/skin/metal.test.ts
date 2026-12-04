import { describe, expect, it } from 'vitest';
import { DataTexture, GLSLNodeBuilder, MeshBasicNodeMaterial, Texture, WGSLNodeBuilder } from 'three/webgpu';
import { float, normalWorld, positionWorld, vec3, vec4 } from 'three/tsl';
import { BLOOM } from '../bloom';
import { makeLighting } from '../lightNodes';
import { fragment, fragmentTextures, readsInBranches, type Builder } from '../shaderCode.testutil';
import { METAL, goldGrain, metalPaint } from './metal';

const DERIVATIVE = /\b(fwidth|dFdx|dFdy|dpdx|dpdy)\s*\(/;

function make(sun: boolean, gold = false) {
  const lighting = makeLighting(new DataTexture(new Uint8Array(12), 4, 3), { w: 4, h: 3, top: 2 }, new Texture(), { sun });
  const env = new Texture(), m = new MeshBasicNodeMaterial();
  const grain = gold ? goldGrain(positionWorld, float(0.001)) : null;
  m.colorNode = vec4(metalPaint({ base: vec3(0.5), nrm: normalWorld, view: vec3(0, 0.6, 0.8), pos: positionWorld, scratch: grain?.scratch ?? float(0.5), recess: float(0), env, lighting, sun, gold: gold ? float(1) : undefined }), 1);
  return { m, env };
}

describe('metalPaint', () => {
  it('the cap is under the bloom\'s threshold, and the numbers are in range', () => {
    expect(METAL.most).toBeLessThan(BLOOM.threshold);
    for (const k of ['sky', 'rough', 'scratch', 'rim', 'recess', 'ground'] as const) { expect(METAL[k]).toBeGreaterThanOrEqual(0); expect(METAL[k]).toBeLessThanOrEqual(1); }
  });

  it('gold is matte: far less of a mirror than steel and far more blurred, its own colour kept, its glint tinted warm', () => {
    const G = METAL.gold;
    expect(G.sky).toBeLessThan(METAL.sky / 2); expect(G.rough).toBeGreaterThan(METAL.rough * 2); expect(G.rough).toBeLessThanOrEqual(1); expect(G.pale).toBe(0);
    expect(G.tint[0]).toBeGreaterThan(G.tint[1]); expect(G.tint[1]).toBeGreaterThan(G.tint[2]);
    // a grain mark is wider than a pixel at the closest zoom (48 px a unit and more), and its bend stays inside `scratch`'s range
    expect(1 / G.grain).toBeGreaterThan(1 / 48); expect(G.bend).toBeLessThanOrEqual(1);
  });

  for (const [name, B] of [['GLSL', GLSLNodeBuilder], ['WGSL', WGSLNodeBuilder]] as [string, Builder][]) {
    it(`${name}: builds, with the lights' glint, one read of the picture and no derivative`, () => {
      const { m, env } = make(false), f = fragment(B, m);
      for (const v of ['metalSky', 'metalGlint', 'metalN']) expect(f).toContain(v);
      expect(fragmentTextures(B, m).filter((t) => t === env)).toHaveLength(1);
      expect(f.match(/metalSky\s*=/g)).toHaveLength(1);
      expect(f).not.toMatch(DERIVATIVE);
      expect(readsInBranches(f).filter((l) => /metal/.test(l))).toEqual([]);
      expect(f).not.toMatch(/sunClouds/);
    });
    it(`${name}: with \`gold\` it builds with the grain, still one read of the picture; without it the shader has no grain`, () => {
      const { m, env } = make(false, true), f = fragment(B, m);
      expect(f).toContain('goldGrain');
      expect(fragmentTextures(B, m).filter((t) => t === env)).toHaveLength(1);
      expect(f).not.toMatch(DERIVATIVE);
      expect(fragment(B, make(false).m)).not.toContain('goldGrain');
    });
    it(`${name}: with \`sun\` the sun's own lobe is added, shadowed as the sun's light`, () => {
      expect(fragment(B, make(true).m)).toMatch(/sunClouds/);
    });
  }
});
