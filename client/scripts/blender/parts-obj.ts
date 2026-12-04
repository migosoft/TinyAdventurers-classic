// Writes skin parts as OBJ files for render-parts.py (#493). Each part's tag (`info` R / TAG_SCALE, rounded) goes in as the vertex colour R
// (tag / 10); game axes (x, y, z) become Blender's (x, -z, y). Run from client/:
//   bash -lic 'npx tsx scripts/blender/parts-obj.ts <outDir> <spec>...'
// <spec> is <name>=<source>, writing <outDir>/<name>.obj. Sources:
//   json:<file.json>:<part>[:<bone>=<n>,...]  an export-skin.py file through partFromBlend (bone numbers default to 0 for every bone)
//   skin:<file.bin>:<part>                     a part of a built skin file (decodeSkin)
//   build:<module>:<export>                    the SkinPart returned by calling that export (module path relative to client/)
// Env: TAG_SCALE (0.18, the spike's: info R = tag * 0.18). Then: blender --background --python scripts/blender/render-parts.py -- <outDir>/<name>.obj ...
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { decodeSkin } from '../../src/render3d/skin/file';
import { partFromBlend } from '../../src/render3d/skin/blendPart';
import type { SkinPart } from '../../src/render3d/skin/mesh';

const scale = Number(process.env.TAG_SCALE ?? 0.18);

export function objOf(p: SkinPart): string {
  const n = p.position.length / 3, L: string[] = [];
  for (let i = 0; i < n; i++) L.push(`v ${p.position[i * 3]} ${-p.position[i * 3 + 2]} ${p.position[i * 3 + 1]} ${Math.round(p.info[i * 4] / scale) / 10} 0 0`);
  for (let i = 0; i < n; i++) L.push(`vn ${p.normal[i * 3]} ${-p.normal[i * 3 + 2]} ${p.normal[i * 3 + 1]}`);
  for (let t = 0; t < p.index.length; t += 3) { const [a, b, c] = [p.index[t] + 1, p.index[t + 1] + 1, p.index[t + 2] + 1]; L.push(`f ${a}//${a} ${b}//${b} ${c}//${c}`); }
  return L.join('\n');
}

async function load(src: string): Promise<SkinPart> {
  const [kind, file, part, bones] = src.split(':');
  if (kind === 'json') {
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    // every bone of the part at 0 unless named (an own property each: partFromBlend checks with Object.hasOwn)
    const boneOf: Record<string, number> = { ...Object.fromEntries((json.parts?.[part]?.bones ?? []).map((b: string) => [b, 0])), ...(bones ? Object.fromEntries(bones.split(',').map((b) => { const [k, v] = b.split('='); return [k, Number(v)]; })) : {}) };
    return partFromBlend(json, part, boneOf);
  }
  if (kind === 'skin') {
    const b = fs.readFileSync(file), s = decodeSkin(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
    if (!s[part]) throw new Error(`${file}: no part '${part}' (has ${Object.keys(s).join(', ')})`);
    return s[part];
  }
  if (kind === 'build') return (await import(pathToFileURL(path.resolve(file)).href))[part]();
  throw new Error(`unknown source '${src}'`);
}

if (process.argv[1]?.endsWith('parts-obj.ts')) {
  const [dir, ...specs] = process.argv.slice(2);
  if (!dir || !specs.length) throw new Error('usage: parts-obj.ts <outDir> <name>=<source>...');
  fs.mkdirSync(dir, { recursive: true });
  for (const s of specs) {
    const eq = s.indexOf('='), name = s.slice(0, eq);
    fs.writeFileSync(path.join(dir, `${name}.obj`), objOf(await load(s.slice(eq + 1))));
    console.log(`${name}.obj`);
  }
}
