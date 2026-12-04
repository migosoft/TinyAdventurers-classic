// Check shots of the built Paladin (#493) in the ?r3d=paladin page: `stand` from four sides at zoom 6, 16 and 48 and at game size (zoom 4),
// the work light, the bare head (`&helmet=0`), the helmeted and the bare head side by side (`&two=1`), no shield, each sword, no rune lines,
// the four three-quarter views (zoom 16, QZOOM), the hull (`&outline=1`), four Paladins side by side, and a lost device (the built layer's drawn count before and after equal). Every page is
// pinned (`&t=3`), so a shot is the same picture every time. Fails on a console error, a "3D model <key>: ..." / "built figure <key>: ..."
// warning, a device-lost warning (but in the `lose` run) and a page whose `window.__r3d.built` is not the expected count (only the page's own
// Paladins plus the hall's knight, itself a built Paladin, are built figures).
// Usage: node paladin-shot.mjs [baseUrl] [outDir] [mode]     mode: webgl (default) or webgpu
// Env: BROWSER (the executable), GPU=1 (a visible window on the real GPU with the notebook's start line, gpu.mjs), HEADED=1,
//      READBACK=1 (also saves <name>-readback.png: the frame re-drawn off-screen and read back; a WebGPU canvas capture may be black),
//      R3D_W / R3D_H (1280x768), ONLY=<regex> (only shots whose name matches), HIDE=0 (keep the panel on), ZOOM (default 4: game size),
//      Q (a query added to every page, e.g. Q='&quality=high').
import { mkdirSync } from 'node:fs';
import { launch, gpuOn, printGpu } from './gpu.mjs';
import { VIEWPORT, saveReadback, watchPage } from './r3d-page.mjs';

const base = process.argv[2] ?? 'http://localhost:5173/';
const out = process.argv[3] ?? 'shots-paladin';
const mode = process.argv[4] || 'webgl';
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const zoom = process.env.ZOOM ?? '4';
mkdirSync(out, { recursive: true });

const T = '&t=3';
const shots = [];
// `&face=<deg>` fixes the aim: the four sides, near and far.
for (const z of [6, 16, 48]) for (const deg of [0, 90, 180, 270]) shots.push({ name: `side-${deg}-z${z}`, q: `&face=${deg}${T}`, zoom: String(z) });
for (const deg of [0, 90, 180, 270]) shots.push({ name: `game-${deg}`, q: `&face=${deg}${T}` });
// the three-quarter views (the stance is judged by them, #493)
for (const deg of [45, 135, 225, 315]) shots.push({ name: `quarter-${deg}`, q: `&face=${deg}${T}`, zoom: process.env.QZOOM ?? '16' });
shots.push({ name: 'work-light', q: `&face=90&light=work${T}`, zoom: '16' });
shots.push({ name: 'work-light-side', q: `&face=0&light=work${T}`, zoom: '16' });
shots.push({ name: 'outline', q: `&face=90&outline=1${T}`, zoom: '16' });
shots.push({ name: 'outline-game', q: `&face=90&outline=1${T}` });
// the bare head: the four sides close, and at game size
for (const deg of [0, 90, 180, 270]) shots.push({ name: `bare-${deg}`, q: `&face=${deg}&helmet=0${T}`, zoom: '48' });
shots.push({ name: 'bare-game', q: `&face=90&helmet=0${T}` });
// a helmeted and a bare-headed Paladin side by side, from the front and the back
shots.push({ name: 'two-front', q: `&two=1&face=90${T}`, zoom: '16', built: 3 });
shots.push({ name: 'two-back', q: `&two=1&face=270${T}`, zoom: '16', built: 3 });
shots.push({ name: 'two-game', q: `&two=1&face=90${T}`, built: 3 });
// without the shield (the left hand free), each sword, without the rune lines
for (const deg of [90, 270]) shots.push({ name: `noshield-${deg}`, q: `&face=${deg}&shield=none${T}`, zoom: '16' });
for (const s of ['knight', 'golden', 'rusty']) {
  shots.push({ name: `sword-${s}-front`, q: `&face=90&melee=${s}${T}`, zoom: '16' });
  shots.push({ name: `sword-${s}-side`, q: `&face=0&melee=${s}${T}`, zoom: '16' });
}
shots.push({ name: 'sword-golden-game', q: `&face=90&melee=golden${T}` });
shots.push({ name: 'sword-rusty-game', q: `&face=90&melee=rusty${T}` });
shots.push({ name: 'runes-off', q: `&face=90&runes=0${T}`, zoom: '16' });
shots.push({ name: 'runes-off-game', q: `&face=90&runes=0${T}` });
// the shared motion's acts, each a strip of six pinned instants of its loop (`&at=<s>` pins the act's clock; the page replays up to it): `ONLY='^act-'`
const STRIPS = {
  walk: [2.4, 2.48, 2.56, 2.64, 2.72, 2.8], hurt: [0.05, 0.12, 0.25, 0.97, 1.87, 2.77],
  frozen: [1.1, 1.3, 2.9, 3.02, 3.1, 3.3], stone: [1.1, 1.3, 2.9, 3.02, 3.1, 3.3], entangled: [0.45, 0.8, 1.3, 1.8, 2.3, 3.7], sleep: [0.45, 0.9, 1.5, 3, 4.9, 5.4],
  // stage 3's acts (#493): three blows 0.6 s apart (the strokes 0, 1, 2); the thrust at its release; the cast; the ritual's kneel, hold and rise
  strike: [0.03, 0.1, 0.2, 0.4, 0.65, 1.3], judgement: [0, 0.05, 0.12, 0.25, 0.5, 1.2], cast: [0.3, 0.4, 0.6, 0.9, 1.2, 1.6],
  ritual: [0.1, 0.3, 0.45, 1.2, 3.85, 4.2],
};
// the acts of stage 4, off its feet (the shared rows; the look is a later task): wading the shallow lane, the stroke's cycle and treading water, the dive,
// a drowning, the fall into the chasm (the last ones after its entity has left: the kept faller), lying (it goes down, lies, fades, stands up)
Object.assign(STRIPS, {
  wade: [1.0, 1.1, 1.2, 1.3, 2.5, 4.5], swim: [0.6, 0.85, 1.05, 1.25, 1.45, 4.5], 'swim-side': [0.6, 0.85, 1.05, 1.25, 1.45, 4.5], dive: [0.8, 0.95, 1.1, 4.5], 'dive-side': [0.8, 0.95, 1.1, 4.5],
  drown: [0.4, 0.7, 1.0, 1.6, 2.4, 3.5], fall: [0.5, 0.7, 0.85, 1.0, 1.15, 1.25], lying: [0.7, 0.9, 1.1, 2, 4.9, 5.7], 'lying-back': [2],
});
const STRIP_Q = { side: '&face=0', back: '&face=270' };
// the ritual's Channel ended early (`&cut=1.5`): the kneel rises from where it is
const CUTS = { 'ritualcut': { act: 'ritual', extra: '&cut=1.5', at: [1.4, 1.6, 1.8, 2.0, 2.3, 2.7] } };
for (const [name, at] of Object.entries(STRIPS)) at.forEach((s, i) => shots.push({ name: `act-${name}-${i}`, q: `&act=${name.split('-')[0]}&at=${s}${STRIP_Q[name.split('-')[1]] ?? '&face=90'}&light=work`, zoom: '16' }));
for (const [name, c] of Object.entries(CUTS)) c.at.forEach((s, i) => shots.push({ name: `act-${name}-${i}`, q: `&act=${c.act}&at=${s}${c.extra}&face=90&light=work`, zoom: '16' }));
shots.push({ name: 'act-walk-game', q: `&act=walk&at=1.2` });
shots.push({ name: 'four', q: `&four=1&face=0${T}`, zoom: '12', built: 5 });
shots.push({ name: 'four-game', q: `&four=1&face=0${T}`, built: 5 });

const b = await launch(mode);
// GPU=1 launches one start line for both modes: the page's own `backend` parameter then picks WebGL2 (webgl) or WebGPU (auto).
const backend = mode === 'webgl' ? '&backend=webgl' : '';
const errs = [];

/** A new page on the Paladin page with `q`; its console problems go to `errs` tagged with `tag` (the loss run expects device-lost noise). */
async function open(q, tag, zoomOf = zoom, lose = false) {
  const p = await b.newPage({ viewport: VIEWPORT });
  const mine = [];
  watchPage(p, tag, mine, () => lose);
  p.on('console', (m) => m.type() === 'warning' && /shader|uniform|validation|WGSL/i.test(m.text()) && mine.push(`${tag}: ${m.text()}`));
  p._mine = mine;
  await p.goto(`${base}?r3d=paladin&zoom=${zoomOf}${backend}${q}${process.env.Q ?? ''}`);
  await p.waitForFunction(() => window.__r3d?.frames > 10, null, { timeout: 40000 });
  await p.waitForFunction(() => window.__r3d?.built >= 1, null, { timeout: 60000 });
  return p;
}

async function snap(p, name) {
  if (process.env.HIDE !== '0') await p.evaluate(() => { const t = document.querySelector('.r3d-toggle'); if (t && t.textContent === 'Hide') t.click(); });
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${out}/${name}.png` });
  if (!(await saveReadback(p, `${out}/${name}-readback.png`))) errs.push(`${name}: readback returned nothing`);
}

const first = await open(shots[0].q, 'start');
console.log(`backend: ${await first.evaluate(() => window.__r3d.backend)}`);
if (gpuOn) await printGpu(first);
errs.push(...first._mine);
await first.close();

for (const s of shots) {
  if (only && !only.test(s.name)) continue;
  const t0 = Date.now();
  let p = null;
  try {
    p = await open(s.q, s.name, s.zoom ?? zoom);
    await p.waitForTimeout(800);
    await snap(p, s.name);
    const r = await p.evaluate(() => ({ built: window.__r3d.built, paladinMs: window.__r3d.paladinMs, draws: window.__r3d.models?.draws, fx: window.__r3d.fx }));
    console.log(`${s.name}: ${((Date.now() - t0) / 1000).toFixed(1)} s, built ${r.built}, paladinMs ${r.paladinMs?.toFixed(2)}, draws ${r.draws}, fx tris ${r.fx?.tris} dropped ${r.fx?.dropped}`);
    if (r.built !== (s.built ?? 2)) errs.push(`${s.name}: ${r.built} built Paladins, ${s.built ?? 2} expected`);
    errs.push(...p._mine.splice(0));
  } catch (e) {
    errs.push(`${s.name}: ${e.message}`);
    if (p) errs.push(...p._mine.splice(0));
  } finally {
    await p?.close().catch(() => {});
  }
}

// A lost device: the stage's kit lives on, so the new view makes its own layer from it; the built layers' drawn count before and after are equal.
if (!only || only.test('lose')) {
  let p = null;
  try {
    p = await open(`&face=90&t=3`, 'lose', zoom, true);
    await p.waitForTimeout(800);
    await snap(p, 'lose-before');
    const before = await p.evaluate(() => ({ built: window.__r3d.built, drawn: window.__r3d.builtDrawn }));
    console.log(`lose: forceLoss() returned ${await p.evaluate(() => window.__r3d.forceLoss())}`);
    const f0 = await p.evaluate(() => window.__r3d.frames);
    await p.waitForFunction((n) => window.__r3d.frames >= n + 10, f0, { timeout: 30000 });
    await p.waitForTimeout(1500);
    const after = await p.evaluate(() => ({ built: window.__r3d.built, drawn: window.__r3d.builtDrawn }));
    await snap(p, 'lose-after');
    console.log(`lose: built ${before.built} before, ${after.built} after; built layers drew ${before.drawn} before, ${after.drawn} after`);
    if (!(after.built >= 1)) errs.push('lose: no built Paladin after the loss');
    if (!(before.drawn >= 1) || after.drawn !== before.drawn) errs.push(`lose: the built layer drew ${before.drawn} before the loss, ${after.drawn} after`);
    errs.push(...p._mine.splice(0));
  } catch (e) {
    errs.push(`lose: ${e.message}`);
  } finally {
    await p?.close().catch(() => {});
  }
}

console.log(errs.join('\n') || 'no browser errors');
await b.close();
if (errs.length) process.exit(1);
