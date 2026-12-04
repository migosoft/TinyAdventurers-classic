// Builds the shared gear's skin ahead of time into public/assets/gear-skin.bin (gitignored, like the atlas; #486). The header holds a
// hash of every source file the bytes depend on (the shared mesh helpers and file format in render3d/skin, the gear's slots, names and
// shapes, the Blender exports assets-src/gear/*.json), so an unchanged skin is not built again; FORCE=1 rebuilds. No Blender runs here:
// scripts/blender/gear/ and scripts/blender/paladin/gear.py are the files' sources.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildGearSkin } from '../src/render3d/gear/shapes';
import { mergeBlend } from '../src/render3d/skin/blendPart';
import { encodeSkin, skinFileHash } from '../src/render3d/skin/file';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'src', 'render3d');
const jsons = fs.readdirSync(path.join(root, 'assets-src', 'gear')).filter((f) => f.endsWith('.json')).sort().map((f) => path.join(root, 'assets-src', 'gear', f));
const out = path.join(root, 'public', 'assets', 'gear-skin.bin');

const h = crypto.createHash('sha256');
for (const f of ['skin/sdf.ts', 'skin/mesh.ts', 'skin/file.ts', 'skin/blendPart.ts', 'gear/slots.ts', 'gear/table.ts', 'gear/shapes.ts']) h.update(fs.readFileSync(path.join(src, f)));
for (const j of jsons) h.update(fs.readFileSync(j));
const hash = h.digest().readUInt32LE(0) || 1;

if (!process.env.FORCE && fs.existsSync(out)) {
  const b = fs.readFileSync(out);
  if (skinFileHash(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer) === hash) {
    console.log('gear skin: up to date');
    process.exit(0);
  }
}
const t0 = Date.now();
const buf = encodeSkin(buildGearSkin(mergeBlend(jsons.map((j) => JSON.parse(fs.readFileSync(j, 'utf8'))))), hash);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Buffer.from(buf));
console.log(`gear skin: ${(buf.byteLength / 1e6).toFixed(2)} MB in ${((Date.now() - t0) / 1000).toFixed(1)} s -> ${path.relative(root, out)}`);
