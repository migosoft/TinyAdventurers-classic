// Spike #518: what the Blender wall kit costs against today's code-built walls, on the real card. `?r3d=stone` per scene, frame times
// (mean, median, p99 ms) uncapped. Usage: GPU=uncapped BROWSER=/usr/bin/brave-browser node stone-cost.mjs <preview url> [webgpu|webgl|both]
import { chromium } from 'playwright-core';
import { gpuLaunch, printGpu, sampleFrames } from './gpu.mjs';

const base = process.argv[2] ?? 'http://localhost:4173/';
const which = process.argv[3] ?? 'both';
const SECS = Number(process.env.SECS) || 6;
if (!process.env.GPU) { console.log('FAILED: set GPU=uncapped'); process.exit(1); }
const SCENES = [];
for (const [place, q] of [['hall, zoom 4', '&at=hall&zoom=4'], ['caves, zoom 4', '&at=cave&zoom=4'], ['hall 12-tile walls, zoom 2', '&at=hall&zoom=2&hallh=12']])
  for (const [walls, k] of [['code', ''], ['kit v3', '&kit=3']]) SCENES.push([`${place}, ${walls}`, q + k]);
const b = await chromium.launch({ executablePath: process.env.BROWSER, ...gpuLaunch() });
let first = true;
const failures = [];
for (const backend of which === 'both' ? ['webgpu', 'webgl'] : [which]) {
  console.log(`backend ${backend}, ${SECS} s each\nscene\tmean ms\tmedian ms\tp99 ms\tdraw calls`);
  for (const [name, q] of SCENES) {
    const p = await b.newPage({ viewport: { width: 1280, height: 768 } });
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
    p.on('console', (m) => { if (m.type() === 'error' || /device lost/i.test(m.text())) errs.push(m.text().slice(0, 200)); });
    await p.goto(`${base}?r3d=stone&t=2${q}&backend=${backend}`);
    await p.waitForFunction(() => window.__r3d?.frames > 10, null, { timeout: 180000 });
    if (first) { await printGpu(p); first = false; }
    await p.waitForTimeout(4000);
    const r = await sampleFrames(p, SECS), dc = await p.evaluate(() => window.__r3d?.drawCalls ?? NaN);
    console.log(`${name}\t${r.mean.toFixed(2)}\t${r.med.toFixed(2)}\t${r.p99.toFixed(2)}\t${dc}${errs.length ? `\tERR ${errs[0]}` : ''}`);
    if (errs.length) failures.push(`${backend} ${name}: ${errs[0]}`);
    await p.close();
  }
}
await b.close();
if (failures.length) { console.log(`FAILED:\n${failures.join('\n')}`); process.exit(1); }
