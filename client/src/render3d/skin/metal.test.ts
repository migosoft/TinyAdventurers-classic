import { describe, expect, it } from 'vitest';
import { DataTexture, GLSLNodeBuilder, MeshBasicNodeMaterial, Texture, WGSLNodeBuilder } from 'three/webgpu';
import { float, normalWorld, positionWorld, vec3, vec4 } from 'three/tsl';
import { BLOOM } from '../bloom';
import { makeLighting } from '../lightNodes';
import { fragment, fragmentTextures, readsInBranches, type Builder } from '../shaderCode.testutil';
import { METAL, metalPaint } from './metal';

const DERIVATIVE = /\b(fwidth|dFdx|dFdy|dpdx|dpdy)\s*\(/;

function make(sun: boolean) {
  const lighting = makeLighting(new DataTexture(new Uint8Array(12), 4, 3), { w: 4, h: 3, top: 2 }, new Texture(), { sun });
  const env = new Texture(), m = new MeshBasicNodeMaterial();
  m.colorNode = vec4(metalPaint({ base: vec3(0.5), nrm: normalWorld, view: vec3(0, 0.6, 0.8), pos: positionWorld, scratch: float(0.5), recess: float(0), env, lighting, sun }), 1);
  return { m, env };
}

describe('metalPaint', () => {
  it('the cap is under the bloom\'s threshold, and the numbers are in range', () => {
    expect(METAL.most).toBeLessThan(BLOOM.threshold);
    for (const k of ['sky', 'rough', 'scratch', 'rim', 'recess', 'ground'] as const) { expect(METAL[k]).toBeGreaterThanOrEqual(0); expect(METAL[k]).toBeLessThanOrEqual(1); }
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
    it(`${name}: with \`sun\` the sun's own lobe is added, shadowed as the sun's light`, () => {
      expect(fragment(B, make(true).m)).toMatch(/sunClouds/);
    });
  }
});
