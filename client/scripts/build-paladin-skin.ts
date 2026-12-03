// Builds the Paladin's skin ahead of time into public/assets/paladin-skin.bin (gitignored, like the atlas; #493). The shapes come from
// Blender: assets-src/paladin/body.json, exported from body.blend (scripts/blender/paladin/body.py is its source); no Blender runs here.
// The header holds a hash of every file the bytes depend on (the Ranger's list of shared sources, the Paladin's own, the exported
// JSON), so an unchanged skin is not built again; FORCE=1 rebuilds.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPaladinSkin } from '../src/render3d/paladin/body';
import { encodeSkin, skinFileHash } from '../src/render3d/skin/file';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'src', 'render3d');
const json = path.join(root, 'assets-src', 'paladin', 'body.json');
const out = path.join(root, 'public', 'assets', 'paladin-skin.bin');

const h = crypto.createHash('sha256');
for (const f of ['skin/sdf.ts', 'skin/mesh.ts', 'skin/sheet.ts', 'skin/tidy.ts', 'skin/file.ts', 'skin/blendPart.ts', 'human/skeleton.ts', 'gear/slots.ts', 'paladin/body.ts', 'paladin/plates.ts']) h.update(fs.readFileSync(path.join(src, f)));
h.update(fs.readFileSync(json));
const hash = h.digest().readUInt32LE(0) || 1;

if (!process.env.FORCE && fs.existsSync(out)) {
  const b = fs.readFileSync(out);
  if (skinFileHash(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer) === hash) {
    console.log('paladin skin: up to date');
    process.exit(0);
  }
}
const t0 = Date.now();
const buf = encodeSkin(buildPaladinSkin(JSON.parse(fs.readFileSync(json, 'utf8'))), hash);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Buffer.from(buf));
console.log(`paladin skin: ${(buf.byteLength / 1e6).toFixed(2)} MB in ${((Date.now() - t0) / 1000).toFixed(1)} s -> ${path.relative(root, out)}`);
