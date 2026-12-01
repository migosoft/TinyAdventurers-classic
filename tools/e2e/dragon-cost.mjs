// What the built dragons cost (#377), on the real card. Per scenario of `?r3d=dragon` (one red dragon standing, one hovering with its breath,
// the three), SECS seconds of frame times (mean, median, p99 ms) and the figure pass's CPU time (`__r3d.dragonMs`, the running mean of `Figures3d.frame`).
// Usage: GPU=uncapped BROWSER=/usr/bin/brave-browser node dragon-cost.mjs <baseUrl of a production build (vite preview)> [webgpu|webgl]
// Env: SECS (5), R3D_W / R3D_H (1280x768). Note the machine's load beside the numbers: other work on the CPU moves them.
import { chromium } from 'playwright-core';
import { gpuLaunch, printGpu, sampleFrames, SOFTWARE } from './gpu.mjs';

const base = process.argv[2] ?? 'http://localhost:4173/';
const backend = process.argv[3] ?? 'webgpu';
const SECS = Number(process.env.SECS) || 5;
const W = Number(process.env.R3D_W) || 1280, H = Number(process.env.R3D_H) || 768;
if (!process.env.GPU) { console.log('FAILED: set GPU=uncapped (the numbers mean nothing on a software renderer)'); process.exit(1); }
const SCENES = [['red standing', '&kind=red&act=stand'], ['red hovering, breath', '&kind=red&act=hoverbreath'], ['three', '&three=1']];
const b = await chromium.launch({ executablePath: process.env.BROWSER, ...gpuLaunch() });
const failures = [];
let first = true;
console.log(`backend ${backend}, ${W}x${H}, ${SECS} s each`);
console.log('scene\tmean ms\tmedian ms\tp99 ms\tdragonMs');
for (const [name, q] of SCENES) {
  const p = await b.newPage({ viewport: { width: W, height: H } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  p.on('console', (m) => { if (m.type() === 'error' || /device lost/i.test(m.text())) errs.push(m.text().slice(0, 200)); });
  await p.goto(`${base}?r3d=dragon&zoom=3${q}&backend=${backend}`);
  await p.waitForFunction(() => window.__r3d?.frames > 10, null, { timeout: 120000 });
  await p.waitForFunction(() => window.__r3d?.built >= 1, null, { timeout: 120000 });
  if (first) { await printGpu(p); first = false; }
  const adapter = await p.evaluate(async () => { const a = await navigator.gpu?.requestAdapter().catch(() => null); return a ? [a.info?.vendor, a.info?.architecture, a.info?.device, a.info?.description].join(' ') : 'software: no adapter'; });
  if (backend === 'webgpu' && SOFTWARE.test(adapter)) failures.push(`${name}: ${adapter}`);
  await p.waitForTimeout(4000);
  const r = { ...(await sampleFrames(p, SECS)), ms: await p.evaluate(() => window.__r3d.dragonMs ?? NaN) };
  console.log(`${name}\t${r.mean.toFixed(3)}\t${r.med.toFixed(3)}\t${r.p99.toFixed(3)}\t${r.ms.toFixed(3)}${errs.length ? `\tERR ${errs[0]}` : ''}`);
  if (errs.length) failures.push(`${name}: ${errs[0]}`);
  await p.close();
}
await b.close();
if (failures.length) { console.log(`FAILED:\n${failures.join('\n')}`); process.exit(1); }
