// Builds the Ranger's skin ahead of time into public/assets/ranger-skin.bin (gitignored, like the atlas; #486). The header holds a hash
// of every file the bytes depend on (the shared mesh helpers and file format in render3d/skin, the human skeleton, the gear slots, the
// Ranger's bones and part list, the exported Blender files assets-src/ranger/body.json and clothes.json), so an unchanged skin is not
// built again; FORCE=1 rebuilds. No Blender runs here: scripts/blender/ranger/body.py and clothes.py are the files' sources.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRangerSkin } from '../src/render3d/ranger/body';
import { mergeBlend } from '../src/render3d/skin/blendPart';
import { encodeSkin, skinFileHash } from '../src/render3d/skin/file';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'src', 'render3d');
const jsons = ['body', 'clothes'].map((n) => path.join(root, 'assets-src', 'ranger', `${n}.json`));
const out = path.join(root, 'public', 'assets', 'ranger-skin.bin');

const h = crypto.createHash('sha256');
for (const f of ['skin/mesh.ts', 'skin/file.ts', 'skin/blendPart.ts', 'human/skeleton.ts', 'gear/slots.ts', 'ranger/body.ts']) h.update(fs.readFileSync(path.join(src, f)));
for (const j of jsons) h.update(fs.readFileSync(j));
const hash = h.digest().readUInt32LE(0) || 1;

if (!process.env.FORCE && fs.existsSync(out)) {
  const b = fs.readFileSync(out);
  if (skinFileHash(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer) === hash) {
    console.log('ranger skin: up to date');
    process.exit(0);
  }
}
const t0 = Date.now();
const buf = encodeSkin(buildRangerSkin(mergeBlend(jsons.map((j) => JSON.parse(fs.readFileSync(j, 'utf8'))))), hash);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Buffer.from(buf));
console.log(`ranger skin: ${(buf.byteLength / 1e6).toFixed(2)} MB in ${((Date.now() - t0) / 1000).toFixed(1)} s -> ${path.relative(root, out)}`);
