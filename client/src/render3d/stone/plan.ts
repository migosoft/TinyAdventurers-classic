// Which chunk and which wall face owns which part of the stone sheets (#380). Pure: no three.
// The ground sheet has one page (layer) per chunk that shows ground. The wall sheet is cut into slots of FACE_W by the face's stretch (`faceRows`) px, one per wall face
// (a wall cell and a side that borders a lower cell); a chunk owns whole wall pages, one slot height per page (16 by `floor(PAGE / h)` slots), so a chunk's faces never share a page with another's.
import { CONST, TILE_ID } from '../../generated/defs';
import type { TileMap } from '../../sim/map';
import { heightAt } from '../heights';
import { FACE_W, PAGE, SLOT_H_SCALE } from './format';
import { STONE_PX } from './field';
import { CHUNK, SIDE_STEP, chunkGrid, chunksOfTile } from './grid';

/** A wall cell and the side (worldMesh's order: 0 south, 1 north, 2 east, 3 west) that borders a lower cell. */
export interface Face { x: number; z: number; side: 0 | 1 | 2 | 3 }
/** px of the slot's top-left texel in its wall page, and the slot's height `h` in px (the face's stretch, `faceRows`). */
export interface FaceSlot { layer: number; u: number; v: number; h: number }
export interface SheetPlan {
  groundLayers: number; wallLayers: number;
  /** The chunk's ground layer, or -1 for a chunk with no open and no Wall cell. */
  groundOf(cx: number, cz: number): number;
  /** The chunk's faces in a fixed order: z, x, side. */
  facesOf(cx: number, cz: number): readonly Face[];
  slotOf(f: Face): FaceSlot;
}

/** The slot's z in the mesh: the layer, with the slot's height in the fraction (the shader rounds the layer and reads the height off the rest). */
export const slotZ = (s: FaceSlot): number => s.layer + s.h / SLOT_H_SCALE;

/** The px a face stretches over: from the top of its cell down to the neighbour on its side. */
export const faceRows = (map: TileMap, f: Face): number =>
  (heightAt(map, f.x, f.z) - heightAt(map, f.x + SIDE_STEP[f.side][0], f.z + SIDE_STEP[f.side][1])) * STONE_PX;

/** The px of the wall cell's whole column: its top down to the floor. */
export const columnPx = (map: TileMap, f: Face): number => heightAt(map, f.x, f.z) * STONE_PX;

/** Slots per wall page: 16 across, `floor(PAGE / faceHeight)` down (8 at 2 tiles; the rows of a face that does not divide the page leave a strip unused). */
export const slotsPerPage = (faceHeight: number): number => (PAGE / FACE_W) * Math.floor(PAGE / faceHeight);
const ACROSS = PAGE / FACE_W;

/** Whether the chunk shows ground: any open cell (height 0), a Wall cell (its top reads the ground sheet) or a cell above the wall top (a lifted hall band). A chunk of only ordinary Void does not. */
export function groundNeeded(map: TileMap, cx: number, cz: number): boolean {
  const x1 = Math.min(map.w, (cx + 1) * CHUNK), z1 = Math.min(map.h, (cz + 1) * CHUNK);
  for (let z = cz * CHUNK; z < z1; z++) for (let x = cx * CHUNK; x < x1; x++) {
    const t = map.get(x, z);
    // shortcut: also laid halls' Void bands get a page (the plan has no stone field); narrow it to rock when the layer count of task 9 says so
    if (t === TILE_ID.Wall || heightAt(map, x, z) === 0 || heightAt(map, x, z) > CONST.WALL_TOP / 16) return true;
  }
  return false;
}

/** The faces of chunk (cx, cz): every cell above a lower neighbour on a side, in the order z, x, side. */
function chunkFaces(map: TileMap, cx: number, cz: number): Face[] {
  const out: Face[] = [];
  const x1 = Math.min(map.w, (cx + 1) * CHUNK), z1 = Math.min(map.h, (cz + 1) * CHUNK);
  for (let z = cz * CHUNK; z < z1; z++) for (let x = cx * CHUNK; x < x1; x++) {
    const h = heightAt(map, x, z);
    if (h === 0) continue;
    for (let s = 0; s < 4; s++) {
      if (heightAt(map, x + SIDE_STEP[s][0], z + SIDE_STEP[s][1]) < h) out.push({ x, z, side: s as 0 | 1 | 2 | 3 });
    }
  }
  return out;
}

/** Changes exactly when the chunk's faces change (a door opening or closing changes none). */
export function facesKey(map: TileMap, cx: number, cz: number): string {
  return chunkFaces(map, cx, cz).map((f) => `${f.x},${f.z},${f.side}`).join(';');
}

export function planSheets(map: TileMap): SheetPlan {
  const { nx, nz } = chunkGrid(map);
  const ground = new Int32Array(nx * nz);
  const faces: Face[][] = [];
  const slots = new Map<number, FaceSlot>();
  let groundLayers = 0, wallLayers = 0;
  for (let cz = 0; cz < nz; cz++) for (let cx = 0; cx < nx; cx++) {
    ground[cz * nx + cx] = groundNeeded(map, cx, cz) ? groundLayers++ : -1;
    const list = chunkFaces(map, cx, cz);
    faces.push(list);
    // a page holds one slot height: the chunk's faces are grouped by height (lowest first, `facesOf` order inside), each group on whole pages
    const groups = new Map<number, Face[]>();
    for (const f of list) {
      const h = faceRows(map, f);
      if (groups.has(h)) groups.get(h)!.push(f); else groups.set(h, [f]);
    }
    for (const h of [...groups.keys()].sort((a, b) => a - b)) {
      const group = groups.get(h)!, perPage = slotsPerPage(h), first = wallLayers;
      group.forEach((f, i) => {
        const j = i % perPage;
        slots.set((f.z * map.w + f.x) * 4 + f.side, { layer: first + Math.floor(i / perPage), u: (j % ACROSS) * FACE_W, v: Math.floor(j / ACROSS) * h, h });
      });
      wallLayers += Math.ceil(group.length / perPage);
    }
  }
  return {
    groundLayers, wallLayers,
    groundOf: (cx, cz) => (cx < 0 || cz < 0 || cx >= nx || cz >= nz ? -1 : ground[cz * nx + cx]),
    facesOf: (cx, cz) => (cx < 0 || cz < 0 || cx >= nx || cz >= nz ? [] : faces[cz * nx + cx]),
    slotOf(f) {
      const s = slots.get((f.z * map.w + f.x) * 4 + f.side);
      if (!s) throw new Error(`no slot for the face ${f.x},${f.z} side ${f.side}`);
      return s;
    },
  };
}

/** What a chunk's page layout depends on: its faces, and whether it has a ground page. */
const planKey = (map: TileMap, cx: number, cz: number): string => `${facesKey(map, cx, cz)}|${groundNeeded(map, cx, cz)}`;

/** `planKey` of every chunk, chunk row by row: what a plan was made from (`layoutMoved` compares against it). */
export function planKeys(map: TileMap): string[] {
  const { nx, nz } = chunkGrid(map);
  return Array.from({ length: nx * nz }, (_, i) => planKey(map, i % nx, Math.floor(i / nx)));
}

/**
 * Whether the tile change at (x, z) (the map holds the new tile) moves the sheets' layout, so the plan, sheets and job are made
 * again: a chunk it touches has other faces or gained or lost its ground page. A door opening or closing does not.
 * `keys` are the plan's `planKeys`; on a move the caller makes new ones.
 */
export function layoutMoved(map: TileMap, x: number, z: number, keys: readonly string[]): boolean {
  const { nx } = chunkGrid(map);
  return chunksOfTile(map, x, z).some(([cx, cz]) => planKey(map, cx, cz) !== keys[cz * nx + cx]);
}

/** The plan of a map that draws no stone sheets (the woodland): no layers, so every sheet read has weight 0 and the stone cells show the flat stone colour. */
export function unplanned(): SheetPlan {
  return { groundLayers: 0, wallLayers: 0, groundOf: () => -1, facesOf: () => [], slotOf: () => ({ layer: -1, u: 0, v: 0, h: 64 }) };
}

/** Whether two plans of `map` lay out the same pages and slots (a rebuilt view's plan against the one its sheets were painted for). */
export function samePlan(a: SheetPlan, b: SheetPlan, map: TileMap): boolean {
  if (a.groundLayers !== b.groundLayers || a.wallLayers !== b.wallLayers) return false;
  const { nx, nz } = chunkGrid(map);
  for (let cz = 0; cz < nz; cz++) for (let cx = 0; cx < nx; cx++) {
    if (a.groundOf(cx, cz) !== b.groundOf(cx, cz)) return false;
    const fa = a.facesOf(cx, cz), fb = b.facesOf(cx, cz);
    if (fa.length !== fb.length) return false;
    for (let i = 0; i < fa.length; i++) {
      if (fa[i].x !== fb[i].x || fa[i].z !== fb[i].z || fa[i].side !== fb[i].side) return false;
      const sa = a.slotOf(fa[i]), sb = b.slotOf(fb[i]);
      if (sa.layer !== sb.layer || sa.u !== sb.u || sa.v !== sb.v || sa.h !== sb.h) return false;
    }
  }
  return true;
}
