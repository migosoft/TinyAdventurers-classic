// Check shots of the built dragons (#377) in the ?r3d=dragon page: every act as a strip of instants for each kind, the three side by side,
// four sides, the circles, and a lost device (the built layer's drawn count before and after equal, for each kind). Every page is pinned
// (`&at=<s>` into the act's loop, which pins `&t=3`), so a shot is the same picture every time. Fails on a console error, a "3D model <key>: ..." /
// "built figure <key>: ..." / "skin ..." warning, a shader warning, a device-lost warning (but in the `lose` run) and a page whose
// `window.__r3d.built` stays below the expected count.
// Usage: node dragon-shot.mjs [baseUrl] [outDir] [mode]     mode: webgl (default) or webgpu
// Env: BROWSER (the executable), GPU=1 (a visible window on the real GPU, gpu.mjs), HEADED=1, READBACK=1 is always on (saves
//      <name>-readback.png; READBACK=0 turns it off), R3D_W / R3D_H (1280x768), ONLY=<regex> (only shots whose name matches), HIDE=0 (keep the panel on),
//      ZOOM (default 3), Q (a query added to every page, e.g. Q='&light=work'); each act is a strip of six instants (`<kind>-<act>-0..5`), then four sides, circles, work-light, look shots, KIND=red|white|gold|all (default all: every shot is taken for each kind, named <kind>-<shot>; `three` is taken once).
import { mkdirSync } from 'node:fs';
import { launch, gpuOn, printGpu } from './gpu.mjs';
import { VIEWPORT, saveReadback, watchPage } from './r3d-page.mjs';

// (saveReadback saves only with READBACK set: here it is on unless READBACK=0)
if (process.env.READBACK === undefined) process.env.READBACK = '1';
if (process.env.READBACK === '0') delete process.env.READBACK;

const base = process.argv[2] ?? 'http://localhost:5173/';
const out = process.argv[3] ?? 'shots-dragon';
const mode = process.argv[4] || 'webgl';
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const zoom = process.env.ZOOM ?? '3';
mkdirSync(out, { recursive: true });

// The acts: [name, first s, last s] of the act's loop (the kit's times: dragonScript.ts).
// (the walk: on its way out at 1.5 s, arrived and turning round at 3.6 s, on its way back at 5.7 s)
const STRIPS = [['stand', 0, 3], ['walk', 1.5, 5.7],['bite', 0.3, 0.6], ['claw', 0.25, 0.55], ['tail', 0.2, 0.6], ['breath', 0.5, 1.5], ['ball', 0.4, 0.8], ['takeoff', 2, 3.6], ['hover', 0, 3], ['hoverbreath', 0, 2.2], ['land', 2.4, 3.8], ['hurt', 0.05, 0.35], ['dead', 1, 4], ['died', 0.2, 3]];
// (the attacks: drawn back, the blow (the six instants are spread evenly over each strip's span, so none is pinned to the wind-up's end), the weight coming down after it; `dead` stands 0.5 s first)
const N = 6;
const at = (a, b, n, i) => (a + ((b - a) * i) / (n - 1)).toFixed(2);
const T = '&t=3';
const shots = [];
for (const [act, a, b] of STRIPS) for (let i = 0; i < N; i++) shots.push({ name: `${act}-${i}`, q: `&act=${act}&at=${at(a, b, N, i)}${T}` });
// The knight stands 1.6 tiles east and 2.4 south of the hall's middle (15, 12); the dragon is 4 tiles west of the middle.
for (const deg of [0, 90, 180, 270]) shots.push({ name: `side-${deg}`, q: `&face=${deg}${T}` });
shots.push({ name: 'circles', q: `&circles=1&act=breath&at=1.5${T}` });
shots.push({ name: 'work-light', q: `&light=work${T}` });
shots.push({ name: 'look-30', q: `&look=30${T}` });
// the head's reach to both sides, the body fixed
for (const deg of [-120, 120]) shots.push({ name: `look${deg}`, q: `&face=0&look=${deg}${T}` });

const b = await launch(mode);
const backend = mode === 'webgl' ? '&backend=webgl' : '';
const kinds = ['red', 'white', 'gold'].includes(process.env.KIND) ? [process.env.KIND] : ['red', 'white', 'gold'];
const all = [...kinds.flatMap((k) => shots.map((s) => ({ ...s, name: `${k}-${s.name}`, q: `&kind=${k}${s.q}` }))), { name: 'three', q: `&three=1${T}`, built: 3, zoom: '2' }, { name: 'three-circles', q: `&three=1&circles=1${T}`, built: 3, zoom: '2' }];
const errs = [];

/** A new page on the dragon page with `q`; its console problems go to `errs` tagged with `tag` (the loss run expects device-lost noise). */
async function open(q, tag, zoomOf = zoom, lose = false) {
  const p = await b.newPage({ viewport: VIEWPORT });
  const mine = [];
  watchPage(p, tag, mine, () => lose);
  p.on('console', (m) => m.type() === 'warning' && /shader|uniform|validation|WGSL|skin /i.test(m.text()) && mine.push(`${tag}: ${m.text()}`));
  p._mine = mine;
  await p.goto(`${base}?r3d=dragon&zoom=${zoomOf}${backend}${q}${process.env.Q ?? ''}`);
  await p.waitForFunction(() => window.__r3d?.frames > 10, null, { timeout: 60000 });
  await p.waitForFunction(() => window.__r3d?.built >= 1, null, { timeout: 60000 });
  return p;
}

async function snap(p, name) {
  if (process.env.HIDE !== '0') await p.evaluate(() => { const t = document.querySelector('.r3d-toggle'); if (t && t.textContent === 'Hide') t.click(); });
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${out}/${name}.png` });
  if (!(await saveReadback(p, `${out}/${name}-readback.png`))) errs.push(`${name}: readback returned nothing`);
}

const first = await open(all[0].q, 'start');
console.log(`backend: ${await first.evaluate(() => window.__r3d.backend)}`);
if (gpuOn) await printGpu(first);
errs.push(...first._mine);
await first.close();

for (const s of all) {
  if (only && !only.test(s.name)) continue;
  const t0 = Date.now();
  let p = null;
  try {
    p = await open(s.q, s.name, s.zoom ?? zoom);
    await p.waitForTimeout(800);
    await snap(p, s.name);
    const r = await p.evaluate(() => ({ built: window.__r3d.built, ms: window.__r3d.dragonMs, draws: window.__r3d.models?.draws, fx: window.__r3d.fx }));
    console.log(`${s.name}: ${((Date.now() - t0) / 1000).toFixed(1)} s, built ${r.built}, dragonMs ${r.ms?.toFixed(2)}, draws ${r.draws}, fx tris ${r.fx?.tris} dropped ${r.fx?.dropped}`);
    if (!(r.built >= (s.built ?? 1))) errs.push(`${s.name}: ${r.built} built dragons, ${s.built ?? 1} expected`);
    errs.push(...p._mine.splice(0));
  } catch (e) {
    errs.push(`${s.name}: ${e.message}`);
    if (p) errs.push(...p._mine.splice(0));
  } finally {
    await p?.close().catch(() => {});
  }
}

// A lost device: the stage's kit lives on, so the new view makes its own layers from it; the built layers' drawn count before and after are equal.
for (const k of kinds) {
  if (only && !only.test(`${k}-lose`)) continue;
  let p = null;
  try {
    p = await open(`&kind=${k}&t=3&act=claw&at=0.2`, `${k}-lose`, zoom, true);
    await p.waitForTimeout(800);
    await snap(p, `${k}-lose-before`);
    const before = await p.evaluate(() => ({ built: window.__r3d.built, drawn: window.__r3d.builtDrawn }));
    console.log(`${k}-lose: forceLoss() returned ${await p.evaluate(() => window.__r3d.forceLoss())}`);
    const f0 = await p.evaluate(() => window.__r3d.frames);
    await p.waitForFunction((n) => window.__r3d.frames >= n + 10, f0, { timeout: 30000 });
    await p.waitForTimeout(1500);
    const after = await p.evaluate(() => ({ built: window.__r3d.built, drawn: window.__r3d.builtDrawn }));
    await snap(p, `${k}-lose-after`);
    console.log(`${k}-lose: built ${before.built} before, ${after.built} after; built layers drew ${before.drawn} before, ${after.drawn} after`);
    if (!(after.built >= 1)) errs.push(`${k}-lose: no built dragon after the loss`);
    if (!(before.drawn >= 1) || after.drawn !== before.drawn) errs.push(`${k}-lose: the built layer drew ${before.drawn} before the loss, ${after.drawn} after`);
    errs.push(...p._mine.splice(0));
  } catch (e) {
    errs.push(`${k}-lose: ${e.message}`);
  } finally {
    await p?.close().catch(() => {});
  }
}

console.log(errs.join('\n') || 'no browser errors');
await b.close();
if (errs.length) process.exit(1);
