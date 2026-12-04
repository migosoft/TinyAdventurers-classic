// What a built hero costs (#486, #493), on the real card. Per scenario of `?r3d=ranger` (or `PAGE=paladin`: `?r3d=paladin`) (none, one,
// four; at game zoom 4 and at zoom 24), SECS seconds of frame times (mean, median, p99 ms) and the figure pass's CPU time (`__r3d.rangerMs`
// or `paladinMs`, the running mean of `Figures3d.frame`). The aim: four under 1 ms in the figure pass. The hall's knight is a built
// Paladin on both pages, so every scene has one built figure more than it names.
// Usage: GPU=uncapped BROWSER=/usr/bin/brave-browser node ranger-cost.mjs <baseUrl of a production build (vite preview)> [webgpu|webgl|both]
// Env: PAGE (ranger|paladin), EXTRA (a query added to every page, e.g. `&runes=0`), SECS (5), R3D_W / R3D_H (1280x768). Note the machine's
// load beside the numbers: other work on the CPU moves them.
import { chromium } from 'playwright-core';
import { gpuLaunch, printGpu, sampleFrames, SOFTWARE } from './gpu.mjs';

const base = process.argv[2] ?? 'http://localhost:4173/';
const which = process.argv[3] ?? 'both';
const PAGE = process.env.PAGE ?? 'ranger', EXTRA = process.env.EXTRA ?? '';
const SECS = Number(process.env.SECS) || 5;
const W = Number(process.env.R3D_W) || 1280, H = Number(process.env.R3D_H) || 768;
if (!process.env.GPU) { console.log('FAILED: set GPU=uncapped (the numbers mean nothing on a software renderer)'); process.exit(1); }
const SCENES = [];
for (const zoom of [4, 24]) for (const [name, q, built] of [['none', '&none=1', 0], ['one', '', 1], ['four', '&four=1', 4]]) SCENES.push([`${name}, zoom ${zoom}`, `&zoom=${zoom}${q}`, built]);
const b = await chromium.launch({ executablePath: process.env.BROWSER, ...gpuLaunch() });
const failures = [];
let first = true;
for (const backend of which === 'both' ? ['webgpu', 'webgl'] : [which]) {
  console.log(`backend ${backend}, ${W}x${H}, ${SECS} s each`);
  console.log(`scene\tmean ms\tmedian ms\tp99 ms\t${PAGE}Ms`);
  for (const [name, q, count] of SCENES) {
    const p = await b.newPage({ viewport: { width: W, height: H } });
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
    p.on('console', (m) => { if (m.type() === 'error' || /device lost/i.test(m.text())) errs.push(m.text().slice(0, 200)); });
    await p.goto(`${base}?r3d=${PAGE}&act=stand${q}${EXTRA}&backend=${backend}`);
    await p.waitForFunction(() => window.__r3d?.frames > 10, null, { timeout: 120000 });
    await p.waitForFunction((n) => window.__r3d?.built >= n, count, { timeout: 120000 });
    if (first) { await printGpu(p); first = false; }
    const adapter = await p.evaluate(async () => { const a = await navigator.gpu?.requestAdapter().catch(() => null); return a ? [a.info?.vendor, a.info?.architecture, a.info?.device, a.info?.description].join(' ') : 'software: no adapter'; });
    if (backend === 'webgpu' && SOFTWARE.test(adapter)) failures.push(`${backend} ${name}: ${adapter}`);
    await p.waitForTimeout(4000);
    const r = { ...(await sampleFrames(p, SECS)), ms: await p.evaluate((k) => window.__r3d[k] ?? NaN, `${PAGE}Ms`) };
    console.log(`${name}\t${r.mean.toFixed(3)}\t${r.med.toFixed(3)}\t${r.p99.toFixed(3)}\t${r.ms.toFixed(3)}${errs.length ? `\tERR ${errs[0]}` : ''}`);
    if (errs.length) failures.push(`${backend} ${name}: ${errs[0]}`);
    await p.close();
  }
}
await b.close();
if (failures.length) { console.log(`FAILED:\n${failures.join('\n')}`); process.exit(1); }
