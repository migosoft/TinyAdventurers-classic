// Check shots of the pond page (#360): every demo pond at=pond (zoom 2 and 6), mouth and bridge, at hours 9.5 and 18.5, t=3.
// The river's levels 4 and 5 (#361): at=river and the stone bridge (its middle at zoom 2 and 6, both ends, one turned 45°), the brook's mouth,
// a bank with reeds and a frog, the fish in the channel; on level 4 also the river half a second later (t=3.5) and the knight adrift in the channel.
// node pond-shots.mjs [base] [outDir]; ONLY=<regexp> picks shots by name; GPU=1 for the real card (gpu.mjs). Fails on a browser error. EXTRA=&cover=0 adds to every URL (EXTRA='&dry=1': the beds without the water's surface).
import { launch } from './gpu.mjs';

const base = process.argv[2] ?? 'http://localhost:5173/';
const out = process.argv[3] ?? 'shots';
const b = await launch('webgl');
const p = await b.newPage({ viewport: { width: 1280, height: 768 } });
const errs = [];
p.on('pageerror', (e) => errs.push(String(e)));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });

const shots = [];
for (let pond = 0; pond < 4; pond++) {
  for (const hour of [9.5, 18.5]) {
    shots.push({ name: `p${pond}-pond-z2-h${hour}`, q: `&pond=${pond}&at=pond&zoom=2&hour=${hour}` });
    shots.push({ name: `p${pond}-pond-z6-h${hour}`, q: `&pond=${pond}&at=pond&zoom=6&hour=${hour}` });
    shots.push({ name: `p${pond}-mouth-h${hour}`, q: `&pond=${pond}&at=mouth&zoom=6&hour=${hour}` });
    shots.push({ name: `p${pond}-bridge-h${hour}`, q: `&pond=${pond}&at=bridge&zoom=6&hour=${hour}` });
  }
}
// The river (#361): 4 a river, 5 a pond whose outflow ends in the river.
for (const pond of [4, 5]) {
  for (const hour of [9.5, 18.5]) {
    shots.push({ name: `p${pond}-river-z2-h${hour}`, q: `&pond=${pond}&at=river&zoom=2&hour=${hour}` });
    shots.push({ name: `p${pond}-river-z6-h${hour}`, q: `&pond=${pond}&at=river&zoom=6&hour=${hour}` });
    shots.push({ name: `p${pond}-stonebridge-z2-h${hour}`, q: `&pond=${pond}&at=stonebridge&zoom=2&hour=${hour}` });
    for (const end of ['', ':w', ':e']) shots.push({ name: `p${pond}-stonebridge${end.replace(':', '-')}-z6-h${hour}`, q: `&pond=${pond}&at=stonebridge${end}&zoom=6&hour=${hour}` });
    if (pond === 5) for (const zoom of [4, 6]) shots.push({ name: `p${pond}-rivermouth-z${zoom}-h${hour}`, q: `&pond=${pond}&at=rivermouth&zoom=${zoom}&hour=${hour}` });
    // The river's life and fish (#361): a bank with reeds and a frog, a shoal holding in the channel.
    shots.push({ name: `p${pond}-riverfrog-h${hour}`, q: `&pond=${pond}&see=rfrog:0&zoom=6&hour=${hour}` });
    shots.push({ name: `p${pond}-riverfish-h${hour}`, q: `&pond=${pond}&see=rfish:4&zoom=6&hour=${hour}` });
    if (pond === 4) {
      // The running water moves, which one picture hides: the same views half a second later (a streak travels a tile), and the
      // knight dropped into the channel, about a second on his way to the bridge (the clock runs for that one).
      shots.push({ name: `p${pond}-river-z2-h${hour}-t3.5`, q: `&pond=${pond}&at=river&zoom=2&hour=${hour}`, t: 3.5 });
      shots.push({ name: `p${pond}-river-z6-h${hour}-t3.5`, q: `&pond=${pond}&at=river&zoom=6&hour=${hour}`, t: 3.5 });
      shots.push({ name: `p${pond}-stonebridge-z2-h${hour}-drift`, q: `&pond=${pond}&at=stonebridge&zoom=2&hour=${hour}`, drift: 700 });
    }
  }
  shots.push({ name: `p${pond}-stonebridge-yaw45`, q: `&pond=${pond}&at=stonebridge&zoom=4&hour=9.5&yaw=45` });
}
// The jetty (#474): level 0 (north-south, a pond with nothing else) and level 6 (east-west): from the bank at zoom 2 and 6, the knight
// on it, at its tip and in the water beside it, and one turned 45°.
for (const pond of [0, 6]) {
  for (const hour of [9.5, 18.5]) for (const zoom of [2, 6]) shots.push({ name: `p${pond}-jetty-z${zoom}-h${hour}`, q: `&pond=${pond}&at=jetty&zoom=${zoom}&hour=${hour}` });
  for (const on of ['on', 'tip', 'swim']) shots.push({ name: `p${pond}-jetty-${on}`, q: `&pond=${pond}&at=jetty:${on}&zoom=6&hour=9.5` });
  shots.push({ name: `p${pond}-jetty-tip-z2`, q: `&pond=${pond}&at=jetty:tip&zoom=2&hour=9.5` });
  shots.push({ name: `p${pond}-jetty-yaw45`, q: `&pond=${pond}&at=jetty:on&zoom=4&hour=9.5&yaw=45` });
}
// ONLY=<regexp>: only the shots whose name matches (ONLY='^p4-stonebridge').
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
if (only) shots.splice(0, shots.length, ...shots.filter((s) => only.test(s.name)));
const fail = async () => { console.log(errs.join('\n')); await b.close(); process.exit(1); };
for (const s of shots) {
  const t0 = Date.now();
  console.log(`shot ${s.name}`);
  try {
    await p.goto(`${base}?r3d=pond${s.q}${s.drift ? '' : `&t=${s.t ?? 3}`}&hourRate=0${process.env.EXTRA ?? ''}`);
    await p.waitForFunction(() => window.__r3d?.frames > 10, null, { timeout: 120000 });
    // The trees are grown a few per frame, nearest to the knight first: give them a few seconds.
    await p.waitForTimeout(Number(process.env.WAIT_MS) || 6000);
    if (s.drift) { await p.keyboard.press('Digit1'); await p.waitForTimeout(s.drift); }
    await p.evaluate(() => { const t = document.querySelector('.r3d-toggle'); if (t && t.textContent === 'Hide') t.click(); });
    await p.waitForTimeout(300);
    await p.screenshot({ path: `${out}/${s.name}.png` });
  } catch (e) {
    errs.push(`${s.name}: ${e.message}`);
    await fail();
  }
  if (errs.length) await fail();
  console.log(`  ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
console.log('no browser errors');
await b.close();
