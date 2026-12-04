// Spike #518: today's code-built environment pieces as SkinParts for parts-obj.ts (`build:scripts/blender/env/codeParts.ts:<export>`),
// with the tag of each vertex guessed from its colour (nearest of the bridge's palette; TAG_SCALE=0.1). Throwaway.
import { buildBridge, CUT, PLANK, POLE, TIMBER, rgbOf, type BridgeArrays } from '../../../src/render3d/bridge/bridge';
import type { SkinPart } from '../../../src/render3d/skin/mesh';

/** The road bridge of `?r3d=pond&pond=1` (pond-demo.json level 1: rect 140,53 1x3 along x), centred on the origin. */
export const ROAD_DECK = { x0: 140, z0: 53, x1: 141, z1: 56, alongX: true, road: true, kind: 0, y: 0.14 };

const PAL = [PLANK, TIMBER, POLE, CUT].map(rgbOf);
function partOf(a: BridgeArrays, cx: number, cz: number): SkinPart {
  const n = a.position.length / 3, info = new Float32Array(n * 4), position = a.position.slice();
  for (let i = 0; i < n; i++) {
    position[i * 3] -= cx; position[i * 3 + 2] -= cz;
    const c = [a.colour[i * 3], a.colour[i * 3 + 1], a.colour[i * 3 + 2]];
    // shaded faces (end grain, undersides) are darker copies: compare hue by normalising brightness
    const s = Math.max(...c) || 1, k = PAL.map((p) => { const q = Math.max(...p); return Math.hypot(p[0] / q - c[0] / s, p[1] / q - c[1] / s, p[2] / q - c[2] / s); });
    info[i * 4] = k.indexOf(Math.min(...k)) * 0.1;
  }
  return { position, normal: a.normal, info, uv: null, skinIndex: new Uint8Array(n * 4), skinWeight: new Float32Array(n * 4), index: a.index };
}

export const codeBridge = (): SkinPart => partOf(buildBridge(ROAD_DECK), 140.5, 54.5);
