// Spike #518 (throwaway, untested): environment pieces modelled in Blender, drawn with the bridges' materials.
//   ?r3d=pond&blend=1   every wooden road bridge is the Blender bridge (client/assets-src/env/bridge.json), moved onto its deck.
//   ?r3d=stone&kit=1    the laid-stone wall kit (wallkit.json) laid over the map: a `wall` (one of three variants by place) on every wall/floor edge, `outer` and `inner`
//                       at convex and concave vertices, `door` on door cells, `cap` on solid cells near the open. The page lowers the
//                       code-built walls to a stub (stone/stoneStage.ts) so the kit stands in their place.
import bridgeFile from '../../assets-src/env/bridge.json';
import kitFile from '../../assets-src/env/wallkit.json';
import { TILE_ID } from '../generated/defs';
import type { TileMap } from '../sim/map';
import { CUT, PLANK, POLE, TIMBER, blend, rgbOf, type BridgeArrays } from './bridge/bridge';
import type { Deck } from './pond/pondField';

interface Part { position: number[]; normal: number[]; uv: number[] | null; info: number[]; index: number[] }
const parts = (f: unknown): Record<string, Part> => (f as { parts: Record<string, Part> }).parts;

export const spikeFlag = (key: string): boolean => typeof location !== 'undefined' && new URLSearchParams(location.search).get(key) === '1';

const WOOD = [rgbOf(PLANK), rgbOf(TIMBER), rgbOf(POLE), rgbOf(CUT), blend(rgbOf(PLANK), rgbOf(TIMBER), 0.35), rgbOf(0x4a3c2c)];
const c255 = (r: number, g: number, b: number): [number, number, number] => [r / 255, g / 255, b / 255];
/** laid stone's brown, grey and sandstone (paintLaid.ts STONES), the mortar, the wall top's cool cap stone (light.ts STONE), dressed sandstone */
const STONE = [c255(98, 78, 68), c255(84, 82, 88), c255(134, 106, 74), c255(38, 31, 31), c255(51, 46, 64), c255(150, 124, 92)];

/** Streams being collected: pieces placed by a quarter-turn count and an offset. */
function collector(pal: [number, number, number][], seedScale: number) {
  const tags: number[] = [], position: number[] = [], normal: number[] = [], colour: number[] = [], grain: number[] = [], index: number[] = [];
  const put = (p: Part, ox: number, oy: number, oz: number, turn: number): void => {
    const c = Math.round(Math.cos(turn * Math.PI / 2)), s = Math.round(Math.sin(turn * Math.PI / 2)), base = position.length / 3, n = p.position.length / 3;
    for (let i = 0; i < n; i++) {
      const [x, y, z] = [p.position[i * 3], p.position[i * 3 + 1], p.position[i * 3 + 2]], [nx, ny, nz] = [p.normal[i * 3], p.normal[i * 3 + 1], p.normal[i * 3 + 2]];
      position.push(ox + x * c + z * s, oy + y, oz - x * s + z * c);
      normal.push(nx * c + nz * s, ny, -nx * s + nz * c);
      const tag = Math.round(p.info[i * 4] * 10), seed = p.info[i * 4 + 1], k = 0.88 + 0.24 * seed;
      tags.push(tag);
      colour.push(...pal[Math.min(tag, pal.length - 1)].map((v) => Math.min(1, v * k)));
      grain.push(p.uv ? p.uv[i * 2] : 0, p.uv ? p.uv[i * 2 + 1] : 0, Math.floor(seed * seedScale));
    }
    for (const i of p.index) index.push(base + i);
  };
  const arrays = (stone: boolean): BridgeArrays => ({ position: new Float32Array(position), normal: new Float32Array(normal), colour: new Float32Array(colour), grain: new Float32Array(grain), index: new Uint32Array(index), ...(stone ? { stone } : {}), tags } as BridgeArrays);
  return { put, arrays };
}

/** The Blender road bridge on a deck (built for a 2 x 3 deck along x; a deck of another size gets it unscaled). */
export function blendBridge(d: Deck): BridgeArrays {
  const out = collector(WOOD, 64);
  out.put(parts(bridgeFile).bridge, (d.x0 + d.x1) / 2, 0, (d.z0 + d.z1) / 2, d.alongX ? 0 : 1);
  return out.arrays(false);
}

/** The wall kit laid over a map. */
export function kitArrays(map: TileMap): BridgeArrays {
  const P = parts(kitFile), out = collector(STONE, 99);
  const t = (x: number, z: number): number => (x < 0 || z < 0 || x >= map.w || z >= map.h ? TILE_ID.Wall : map.get(x, z));
  const isDoor = (x: number, z: number): boolean => t(x, z) === TILE_ID.DoorOpen || t(x, z) === TILE_ID.DoorClosed;
  const solid = (x: number, z: number): boolean => t(x, z) === TILE_ID.Wall || t(x, z) === TILE_ID.Void || isDoor(x, z);
  // a piece's front (+z) turned by `turn` quarter turns faces (sin, cos)
  const DIRS: [number, number, number][] = [[0, 1, 0], [1, 0, 1], [0, -1, 2], [-1, 0, 3]];
  for (let z = 0; z < map.h; z++) for (let x = 0; x < map.w; x++) {
    if (!solid(x, z)) continue;
    let near = false;
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) near ||= !solid(x + dx, z + dz);
    if (!near) continue;
    out.put(P.cap, x + 0.5, 0, z + 0.5, 0);
    if (isDoor(x, z)) { out.put(P.door, x + 0.5, 0, z + 0.5, solid(x - 1, z) ? 0 : 1); continue; }
    for (const [dx, dz, turn] of DIRS) if (!solid(x + dx, z + dz)) out.put([P.wall, P.wall2, P.wall3][((Math.imul(x * 31 + dx + 7, 73856093) ^ Math.imul(z * 17 + dz + 3, 19349663)) >>> 0) % 3], x + 0.5 + dx / 2, 0, z + 0.5 + dz / 2, turn);
  }
  // vertices: the cell (vx + qx, vz + qz) for qx, qz in {-1, 0} is the quadrant (2qx + 1, 2qz + 1)
  const quad = (turn: number): [number, number] => [Math.round(-Math.cos(turn * Math.PI / 2) - Math.sin(turn * Math.PI / 2)), Math.round(Math.sin(turn * Math.PI / 2) - Math.cos(turn * Math.PI / 2))];
  for (let vz = 0; vz <= map.h; vz++) for (let vx = 0; vx <= map.w; vx++) {
    const cells = [[-1, -1], [0, -1], [-1, 0], [0, 0]].map(([qx, qz]) => ({ q: [2 * qx + 1, 2 * qz + 1], s: solid(vx + qx, vz + qz) && !isDoor(vx + qx, vz + qz) }));
    const n = cells.filter((c) => c.s).length;
    if (n !== 1 && n !== 3) continue;
    // outer: the piece's wall cell is its quadrant (-1, -1); inner: the piece's floor is its quadrant (1, 1), so the solid opposite is (-1, -1)
    const odd = cells.find((c) => c.s === (n === 1))!.q, want = n === 1 ? odd : [-odd[0], -odd[1]];
    for (let turn = 0; turn < 4; turn++) if (quad(turn)[0] === want[0] && quad(turn)[1] === want[1]) out.put(n === 1 ? P.outer : P.inner, vx, 0, vz, turn);
  }
  return out.arrays(true);
}
