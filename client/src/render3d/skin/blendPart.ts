// A part exported from Blender (the pipeline of #514) as a `SkinPart`: reads the JSON of client/scripts/blender/export-skin.py (the axes are already
// the game's: left +x, up +y, front +z, 1 unit = 1 m of the model). Neutral code, no figure's look in it.
import type { SkinPart } from './mesh';

interface BlendPart { position: number[]; normal: number[]; uv: number[] | null; info: number[]; index: number[]; bones: string[]; skin: number[] }
export interface BlendFile { version: number; parts: Record<string, BlendPart> }

/** The part `name` of an exported file. `boneOf`: the figure's bone number by bone name; an unknown name or a malformed part throws. */
export function partFromBlend(file: BlendFile, name: string, boneOf: Record<string, number>): SkinPart {
  const bad = (why: string): never => { throw new Error(`blend part '${name}': ${why}`); };
  if (file?.version !== 1) bad('wrong file version');
  const p = file.parts?.[name];
  if (!p) return bad('not in the file');
  const n = p.position.length / 3;
  if (!Number.isInteger(n) || n < 3 || p.normal.length !== n * 3 || p.info.length !== n * 4 || p.skin.length !== n * 8 || (p.uv && p.uv.length !== n * 2)) bad('wrong array lengths');
  if (p.index.length % 3 || p.index.some((i) => !Number.isInteger(i) || i < 0 || i >= n)) bad('bad index');
  const si = new Uint8Array(n * 4), sw = new Float32Array(n * 4);
  for (let v = 0; v < n * 4; v++) {
    const w = p.skin[v * 2 + 1];
    if (w === 0) continue;
    const bone = Object.hasOwn(boneOf, p.bones[p.skin[v * 2]]) ? boneOf[p.bones[p.skin[v * 2]]] : undefined;
    if (bone === undefined) return bad(`unknown bone '${p.bones[p.skin[v * 2]]}'`);
    si[v] = bone; sw[v] = w;
  }
  return { position: Float32Array.from(p.position), normal: Float32Array.from(p.normal), info: Float32Array.from(p.info), uv: p.uv ? Float32Array.from(p.uv) : null, skinIndex: si, skinWeight: sw, index: Uint32Array.from(p.index) };
}

/** Several exported files as one (a figure's parts or the gear's are exported by more than one .blend); a part in two files throws. */
export function mergeBlend(files: BlendFile[]): BlendFile {
  const parts: BlendFile['parts'] = {};
  for (const f of files) for (const k of Object.keys(f.parts)) { if (Object.hasOwn(parts, k)) throw new Error(`blend part '${k}' is in two files`); parts[k] = f.parts[k]; }
  return { version: 1, parts };
}
