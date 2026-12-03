import { describe, expect, it } from 'vitest';
import blendHelm from '../../../assets-src/paladin/helm.json';
import blendShield from '../../../assets-src/paladin/kite-shield.json';
import { partFromBlend } from '../skin/blendPart';
import { buildKiteShield } from '../gear/kiteShield';
import { buildHelm } from './helm';

const box = (p: { position: Float32Array }) => [0, 1, 2].map((a) => { const v = Array.from({ length: p.position.length / 3 }, (_, i) => p.position[i * 3 + a]); return [Math.min(...v), Math.max(...v)]; });

// the two versions of a piece must stand in the same frame (#514)
describe('the comparison pieces of #514', () => {
  it('the helmets stand over the head: top at most 0.20, wider than the head', () => {
    for (const p of [buildHelm(), partFromBlend(blendHelm, 'helm', { head: 0 })]) {
      const [x, y, z] = box(p);
      expect(y[1]).toBeGreaterThan(0.17); expect(y[1]).toBeLessThanOrEqual(0.2001); expect(y[0]).toBeLessThan(-0.04);
      expect(x[1]).toBeGreaterThan(0.075); expect(z[1]).toBeGreaterThan(0.095);
    }
  });
  it('the shields span at least 0.75 along y, face +z and are about 0.45 wide', () => {
    for (const p of [buildKiteShield(), partFromBlend(blendShield, 'kiteShield', { shield: 0 })]) {
      const [x, y, z] = box(p);
      expect(y[1] - y[0]).toBeGreaterThanOrEqual(0.75); expect(x[1] - x[0]).toBeGreaterThan(0.4); expect(x[1] - x[0]).toBeLessThan(0.5); expect(z[1] - z[0]).toBeLessThan(0.1);
      let up = 0; for (let i = 0; i < p.normal.length / 3; i++) up += p.normal[i * 3 + 2] * Math.sign(p.position[i * 3 + 2]);
      expect(up).toBeGreaterThan(0);
    }
  });
});
