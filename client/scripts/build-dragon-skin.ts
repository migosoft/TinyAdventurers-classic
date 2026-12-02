// Builds the dragons' skins ahead of time into public/assets/dragon-<kind>-skin.bin (gitignored, like the atlas), one file per kind
// (#377). The header holds a hash of every source file the bytes depend on (the shared shapes, mesher and file format in
// render3d/skin, the dragon's looks and shapes), so an unchanged skin is not built again (a fine build takes about 15 s a kind);
// FORCE=1 rebuilds, KIND=red builds one. It fails if a body is outside 200 000 to 250 000 points: then `cell` in dragon/look.ts is wrong.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDragonSkin } from '../src/render3d/dragon/body';
import { LOOKS, type DragonKind } from '../src/render3d/dragon/look';
import { encodeSkin, skinFileHash } from '../src/render3d/skin/file';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'src', 'render3d');

const h = crypto.createHash('sha256');
for (const f of ['skin/sdf.ts', 'skin/mesh.ts', 'skin/file.ts', 'dragon/look.ts', 'dragon/body.ts']) h.update(fs.readFileSync(path.join(src, f)));
const hash = h.digest().readUInt32LE(0) || 1;

const kinds = Object.keys(LOOKS) as DragonKind[];
if (process.env.KIND && !kinds.includes(process.env.KIND as DragonKind)) throw new Error(`KIND must be one of ${kinds.join(', ')}`);
for (const kind of kinds) {
  if (process.env.KIND && process.env.KIND !== kind) continue;
  const out = path.join(root, 'public', 'assets', `dragon-${kind}-skin.bin`);
  if (!process.env.FORCE && fs.existsSync(out)) {
    const b = fs.readFileSync(out);
    if (skinFileHash(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer) === hash) {
      console.log(`dragon skin (${kind}): up to date`);
      continue;
    }
  }
  const t0 = Date.now(), skin = buildDragonSkin(LOOKS[kind]);
  const counts = Object.entries(skin).map(([name, p]) => `${name} ${p.position.length / 3}`).join(', ');
  const body = skin.body.position.length / 3;
  if (body < 200_000 || body > 250_000) throw new Error(`dragon skin (${kind}): the body has ${body} points, outside 200 000 to 250 000: change its cell in dragon/look.ts (points: ${counts})`);
  const buf = encodeSkin(skin, hash);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, Buffer.from(buf));
  console.log(`dragon skin (${kind}): points ${counts}; ${(buf.byteLength / 1e6).toFixed(1)} MB in ${((Date.now() - t0) / 1000).toFixed(0)} s -> ${path.relative(root, out)}`);
}
