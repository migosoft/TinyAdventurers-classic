import { describe, expect, it } from 'vitest';
import { LIGHT_KIND } from '../../generated/defs';
import { ROCK, stoneField } from './field';
import { chunkGrid } from './grid';
import { buildStoneChunk } from './mesh';
import { placeMarks } from './place';
import { planSheets } from './plan';
import { stoneHeight } from './shape';
import { CRYSTAL_TILES, STONE_SEED, STONE_SPAWN, stoneMap } from './stoneMap';

// #509 reshapes only tall rock: these two hashes pin the stone page's 2-tile rock. Never re-record them.
const MESH_HASH = 1291309561;
const HEIGHT_HASH = 2309916934;

const fnv = (h: number, b: Uint8Array): number => { for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 16777619) >>> 0; return h; };
const bytes = (a: ArrayBufferView): Uint8Array => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

describe('2-tile rock', () => {
  it('2-tile rock is unchanged (#509)', () => {
    const map = stoneMap(), f = stoneField(map, new Uint8Array(map.w * map.h).fill(ROCK), STONE_SEED);
    const marks = placeMarks(map, f, { lights: CRYSTAL_TILES.map(([x, y], i) => ({ id: i + 1, kind: LIGHT_KIND.Crystal, x, y, wall: 1 })), spawn: STONE_SPAWN });
    const plan = planSheets(map), { nx, nz } = chunkGrid(map);
    let mesh = 2166136261;
    for (let cz = 0; cz < nz; cz++) for (let cx = 0; cx < nx; cx++) {
      const a = buildStoneChunk(map, f, plan, marks, cx, cz);
      for (const k of ['position', 'normal', 'kind', 'sheet', 'faceA', 'faceB', 'push', 'index'] as const) mesh = fnv(mesh, bytes(a[k]));
    }
    let height = 2166136261;
    const one = new Float64Array(1);
    for (let z = 0; z < map.h * 10; z++) for (let x = 0; x < map.w * 10; x++) { one[0] = stoneHeight(f, map, marks, x / 10, z / 10); height = fnv(height, bytes(one)); }
    expect({ mesh, height }).toEqual({ mesh: MESH_HASH, height: HEIGHT_HASH });
  });
});
