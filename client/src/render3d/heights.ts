import { CONST, TILE_ID } from '../generated/defs';
import { TileMap, wallTopsOf } from '../sim/map';

/** The height texture stores wall_top (sixteenths of a tile) in an 8-bit channel; the shader reads r * HEIGHT_SCALE. */
export const HEIGHT_SCALE = 255 / 16;

/** The tallest wall of the map in tiles: `raised`'s bound and the woodland's lighting top. Everything else asks `topIn` for its own part of the map (#454); outside the map a wall is the ordinary one's (`heightAt`). */
export function maxHeight(map: TileMap): number {
  return map.maxTop / 16;
}

/** Wall height at a cell in tiles (0 on open ground); outside the map it is the ordinary wall's (the rock the level stands in), whatever the tallest cell. */
export function heightAt(map: TileMap, x: number, z: number): number {
  if (x < 0 || z < 0 || x >= map.w || z >= map.h) return CONST.WALL_TOP / 16;
  return map.wallTop[z * map.w + x] / 16;
}

/** The tallest `heightAt` (tiles) over the cells [x0, x1) by [z0, z1) that lie in the map; 0 if none. */
export function topIn(map: TileMap, x0: number, z0: number, x1: number, z1: number): number {
  let top = 0;
  for (let z = Math.max(0, z0); z < Math.min(map.h, z1); z++) for (let x = Math.max(0, x0); x < Math.min(map.w, x1); x++) top = Math.max(top, map.wallTop[z * map.w + x]);
  return top / 16;
}

/** The floor level at (x, z) that the wall cut's stub rises from. */
// shortcut: one floor level (0) for the whole map; a future layered-layout issue replaces the body with the top of the span the hero stands on
export function floorAt(_map: TileMap, _x: number, _z: number): number {
  return 0;
}

/** A copy of the map's wall_top, row by row, for the height texture. */
export function heightBytes(map: TileMap): Uint8Array {
  return map.wallTop.slice();
}

/** The wall a light hangs on: the point on the wall cell's edge and the normal into the room. wall 0: the tile's centre, normal 0. */
export function wallOf(l: { x: number; y: number; wall: number }): { x: number; z: number; nx: number; nz: number } {
  if (l.wall === 1) return { x: l.x + 0.5, z: l.y, nx: 0, nz: 1 };
  if (l.wall === 2) return { x: l.x, z: l.y + 0.5, nx: 1, nz: 0 };
  if (l.wall === 3) return { x: l.x + 1, z: l.y + 0.5, nx: -1, nz: 0 };
  return { x: l.x + 0.5, z: l.y + 0.5, nx: 0, nz: 0 };
}

/** A height in tiles from the query key: a number above 0 and at most 255/16 (the byte's range), else undefined. */
function heightParam(q: URLSearchParams, key: string): number | undefined {
  const v = q.get(key), n = v === null || v === '' ? NaN : Number(v);
  return Math.round(n * 16) >= 1 && n <= 255 / 16 ? n : undefined;
}

/** `&wallh=<tiles>` on a dev page (every wall). */
export function wallhParam(q: URLSearchParams): number | undefined {
  return heightParam(q, 'wallh');
}

/** `&hallh=<tiles>` on a dev page (the boss hall's walls, #454). */
export function hallhParam(q: URLSearchParams): number | undefined {
  return heightParam(q, 'hallh');
}

/** The map with every wall at `wallh` tiles: a dev page calls it once its tiles are final (the returned map carries fixed bytes, so a later `set()` leaves them stale). No `wallh`: the map itself. */
export function withHeight(map: TileMap, wallh: number | undefined): TileMap {
  return wallh === undefined ? map : new TileMap(map.w, map.h, map.tiles, wallTopsOf(map.tiles, wallh));
}

/**
 * The map with the boss hall's walls at `hallh` tiles, the server's rule (`Map::raise_hall`): a Wall cell within Chebyshev distance 1 of the hall rect
 * (the rect's own pillars too) and filler (a Wall with no open cell within 1 other than the hall's: the dev maps have no Void) within 4 are lifted; other walls and all floor keep their bytes.
 * Call it after `withHeight`. No `hallh`: the map itself.
 */
export function withHall(map: TileMap, hallh: number | undefined, hall: { x: number; z: number; w: number; h: number }): TileMap {
  if (hallh === undefined) return map;
  const wt = map.wallTop.slice(), top = Math.round(hallh * 16);
  const dist = (x: number, z: number): number => Math.max(hall.x - x, 0, x - (hall.x + hall.w - 1), hall.z - z, 0, z - (hall.z + hall.h - 1));
  const open = (x: number, z: number): boolean => {
    const t = map.get(x, z);
    return t !== TILE_ID.Wall && t !== TILE_ID.Void && dist(x, z) > 0;
  };
  for (let z = 0; z < map.h; z++) {
    for (let x = 0; x < map.w; x++) {
      const t = map.get(x, z), d = dist(x, z);
      if ((t !== TILE_ID.Wall && t !== TILE_ID.Void) || d > 4) continue;
      let filler = true;
      for (let k = 0; k < 9 && filler; k++) filler = !open(x + (k % 3) - 1, z + Math.floor(k / 3) - 1);
      if (d <= 1 || filler) wt[z * map.w + x] = top;
    }
  }
  return new TileMap(map.w, map.h, map.tiles, wt);
}
