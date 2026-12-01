// The life in a river's shallows and the fish of its channel (#361), on the demo levels 4 to 6.
import { describe, expect, it } from 'vitest';
import { TILE_ID } from '../../generated/defs';
import { currentAt, halfAt, lineAt } from '../../sim/water';
import { Water3d } from '../water/water';
import { FISH, FISH_AWAY, FISH_CAP, FISH_STRIDE, Fish, POND_FISH, RIVER_FISH, RiverFish } from './fish';
import { LIFE, RIVER_LIFE, riverLife } from './pondLife';
import { riverLevel } from './riverLevel.testutil';

const LEVELS = [4, 5, 6];
const NONE: ReadonlySet<number> = new Set();
/** Tiles from (x, z) to the stone deck's rect. */
const fromDeck = (rect: number[], x: number, z: number): number => Math.hypot(Math.max(rect[0] - x, 0, x - rect[0] - rect[2]), Math.max(rect[1] - z, 0, z - rect[1] - rect[3]));

describe("the river's life (#361)", () => {
  it('a level without a river has none', () => {
    expect(riverLife(undefined)).toBeNull();
    expect(riverLife(riverLevel(4).own)).toBeNull();
  });

  it('keeps to the calm shallows: nothing near the bridge, on a deck, in the ford, in the current, beyond the end rows or at the pond', () => {
    for (const i of LEVELS) {
      const { river, waters } = riverLevel(i), life = riverLife(waters)!, ford = river.ford;
      const clear = (x: number, z: number, what: string): void => {
        expect(fromDeck(river.bridge.rect, x, z), `${what} near the bridge, level ${i}`).toBeGreaterThanOrEqual(RIVER_LIFE.bridge);
        expect(waters.deckAt(x, z)).toBeNull();
        expect(waters.flowAt(x, z).s).toBeLessThanOrEqual(LIFE.calm);
        expect(z).toBeGreaterThan(river.ends[0] + 1);
        expect(z).toBeLessThan(river.ends[1]);
        expect(Math.abs(x - lineAt(river, z))).toBeLessThan(halfAt(river, z) + RIVER_LIFE.beside);
        if (ford) expect(z <= ford[0] - RIVER_LIFE.ford || z >= ford[0] + ford[1] + RIVER_LIFE.ford, `${what} in the ford`).toBe(true);
      };
      for (const p of life.pads) clear(p.x, p.z, 'pad');
      for (const c of life.clumps) for (const s of c.stalks) clear(c.x + s.dx, c.z + s.dz, 'reed');
      for (const g of life.frogs) { clear(g.hx, g.hz, 'frog'); clear(g.wx, g.wz, 'landing'); }
      for (let k = 0; k < 200; k++) {
        life.step(0.1, []);
        for (const d of life.flies) clear(d.tx, d.tz, 'dragonfly');
      }
      // the zones are the pond's
      for (const p of life.pads) { expect(waters.shoreAt(p.x, p.z)).toBeGreaterThanOrEqual(LIFE.padShore[0]); expect(waters.shoreAt(p.x, p.z)).toBeLessThanOrEqual(LIFE.padShore[1]); }
      for (const c of life.clumps) for (const s of c.stalks) expect(waters.shoreAt(c.x + s.dx, c.z + s.dz)).toBeLessThanOrEqual(LIFE.reedShore);
    }
  }, 30_000);

  it('mostly reeds, few pads: the counts follow the river\'s length', () => {
    for (const i of LEVELS) {
      const { river, waters } = riverLevel(i), life = riverLife(waters)!, rows = river.ends[1] - river.ends[0] - 1;
      expect(life.pads.length).toBeLessThanOrEqual(RIVER_LIFE.pads[1]);
      expect(life.clumps.length).toBeLessThanOrEqual(Math.round(rows * RIVER_LIFE.clumps[1]));
      expect(life.clumps.length, `level ${i}`).toBeGreaterThanOrEqual(Math.round(rows * RIVER_LIFE.clumps[0] * 0.6)); // a few find no free place
      expect(life.clumps.length).toBeGreaterThan(life.pads.length * 3);
      expect(life.frogs.length).toBeGreaterThanOrEqual(1);
      expect(life.frogs.length).toBeLessThanOrEqual(RIVER_LIFE.frogs[1]);
      expect(life.flies.length).toBeLessThanOrEqual(RIVER_LIFE.flies[1]);
      // reeds on both banks
      expect(life.clumps.some((c) => c.x < lineAt(river, c.z))).toBe(true);
      expect(life.clumps.some((c) => c.x > lineAt(river, c.z))).toBe(true);
    }
  });

  it('the same river has the same life', () => {
    const a = riverLife(riverLevel(5).waters)!, b = riverLife(riverLevel(5).waters)!;
    for (let k = 0; k < 120; k++) { a.step(1 / 30, [{ x: a.frogs[0].hx + 0.5, z: a.frogs[0].hz }]); b.step(1 / 30, [{ x: a.frogs[0].hx + 0.5, z: a.frogs[0].hz }]); }
    expect(JSON.stringify([b.pads, b.clumps, b.frogs, b.flies])).toBe(JSON.stringify([a.pads, a.clumps, a.frogs, a.flies]));
    expect(a.frogs[0].state).not.toBe('sit');
  });
});

describe("the river's fish (#361)", () => {
  const upstream = (river: Parameters<typeof currentAt>[0], z: number): number => { const [cx, cz] = currentAt(river, TILE_ID.DeepWater, lineAt(river, z), z); return Math.atan2(-cz, -cx); };

  it('stand in the channel\'s deep water, in the current, away from the bridge and the ford', () => {
    for (const i of LEVELS) {
      const { river, waters, rules } = riverLevel(i), fish = new RiverFish(waters, river), ford = river.ford;
      expect(fish.count, `level ${i}`).toBeGreaterThanOrEqual(6);
      for (const h of fish.all) {
        expect(rules.get(Math.floor(h.x), Math.floor(h.z))).toBe(TILE_ID.DeepWater);
        expect(waters.depthAt(h.x, h.z)).toBeGreaterThanOrEqual(FISH.deep);
        expect(waters.flowAt(h.x, h.z).s).toBeGreaterThanOrEqual(RIVER_FISH.flow);
        expect(h.row <= river.bridge.rect[1] - RIVER_FISH.bridge || h.row >= river.bridge.rect[1] + river.bridge.rect[3] + RIVER_FISH.bridge).toBe(true);
        if (ford) expect(h.row <= ford[0] - RIVER_FISH.ford || h.row >= ford[0] + ford[1] + RIVER_FISH.ford).toBe(true);
      }
    }
  });

  it('hold their place nose upstream: they drift back a little and dart forward, and never leave the deep water', () => {
    for (const i of LEVELS) {
      const { river, waters } = riverLevel(i), fish = new RiverFish(waters, river);
      const drifted = fish.all.map(() => 0), darted = fish.all.map(() => false), last = fish.all.map((h) => h.z);
      for (let k = 0; k < 60 * 30; k++) {
        fish.step(1 / 60, []);
        fish.all.forEach((h, n) => {
          // never far from its place, always in deep water, always facing upstream
          expect(Math.abs(h.z - h.row)).toBeLessThan(RIVER_FISH.drift[1] * RIVER_FISH.hold[1] + 0.2);
          expect(Math.abs(h.x - lineAt(river, h.z) - h.lat)).toBeLessThanOrEqual(RIVER_FISH.spread[0] + 1e-9);
          expect(waters.depthAt(h.x, h.z)).toBeGreaterThanOrEqual(FISH.deep);
          expect(Math.cos(h.a - upstream(river, h.z))).toBeGreaterThan(Math.cos(RIVER_FISH.yaw + 0.01));
          const dz = (h.z - last[n]) * river.flow; // + downstream
          if (dz > 0) drifted[n] += dz;
          if (dz < -RIVER_FISH.dart / 60 * 0.9) darted[n] = true;
          last[n] = h.z;
        });
      }
      // every fish drifted back and darted forward, more than once in half a minute
      drifted.forEach((d) => expect(d).toBeGreaterThan(0.5));
      expect(darted.every(Boolean)).toBe(true);
    }
  });

  it('flee a figure in the water along the river and come back', () => {
    const { river, waters } = riverLevel(4), fish = new RiverFish(waters, river), h = fish.all[0];
    for (let k = 0; k < 60; k++) fish.step(1 / 60, []);
    // a swimmer just downstream of the fish: it shoots upstream
    const swimmer = { x: h.x, z: h.z + river.flow * 1 }, z0 = h.z;
    for (let k = 0; k < 60; k++) fish.step(1 / 60, [swimmer]);
    expect((z0 - h.z) * river.flow).toBeGreaterThan(1.5);
    for (let k = 0; k < 60 * 20; k++) fish.step(1 / 60, []);
    expect(Math.abs(h.z - h.row)).toBeLessThan(1.2);
  });

  it('write lays the fish the screen shows into the slots after the pond\'s and clears the rest', () => {
    const { river, waters } = riverLevel(4), fish = new RiverFish(waters, river);
    const out = new Float32Array(FISH_CAP * FISH_STRIDE).fill(7);
    expect(POND_FISH + RIVER_FISH.shown).toBeLessThanOrEqual(FISH_CAP);
    const from = 3, n = fish.write(out, from);
    expect(n).toBe(Math.min(RIVER_FISH.shown, fish.count));
    expect(out[0]).toBe(7); // the pond's slots are not touched
    expect([out[from * FISH_STRIDE], out[from * FISH_STRIDE + 1]]).toEqual([Math.fround(fish.all[0].x), Math.fround(fish.all[0].z)]);
    expect(from + n).toBeLessThan(FISH_CAP);
    for (let k = from + n; k < FISH_CAP; k++) expect([out[k * FISH_STRIDE], out[k * FISH_STRIDE + 1]]).toEqual([FISH_AWAY, FISH_AWAY]);
    // only those in view: a screen round the last fish does not show the first
    const far = fish.all[fish.count - 1];
    const m = fish.write(out, 0, { x0: far.x - 3, z0: far.z - 3, x1: far.x + 3, z1: far.z + 3 });
    expect(m).toBeGreaterThanOrEqual(1);
    for (let k = 0; k < m; k++) expect(Math.abs(out[k * FISH_STRIDE + 1] - far.z)).toBeLessThanOrEqual(4);
    expect(fish.write(out, 0, { x0: -50, z0: -50, x1: -40, z1: -40 })).toBe(0);
  });

  it('the same river has the same fish', () => {
    const { river, waters } = riverLevel(6), a = new RiverFish(waters, river), b = new RiverFish(waters, river);
    for (let k = 0; k < 300; k++) { a.step(1 / 60, [{ x: a.all[1].x, z: a.all[1].z + 1 }]); b.step(1 / 60, [{ x: a.all[1].x, z: a.all[1].z + 1 }]); }
    expect(JSON.stringify(b.all)).toBe(JSON.stringify(a.all));
  });

  it('the water hands on the pond\'s fish and, after them, the river\'s', () => {
    const { view, river, waters, own } = riverLevel(4);
    const pondFish = new Fish(own, own.seed).count, shown = Math.min(RIVER_FISH.shown, new RiverFish(waters, river).count);
    const out = new Water3d(view, () => 0.5, waters).step({ dt: 1 / 60, now: 1, figs: [], sinks: [], landed: null, hidden: NONE }).fish!;
    expect(out.length).toBe(FISH_CAP * FISH_STRIDE);
    const inRiver = (k: number): boolean => Math.abs(out[k * FISH_STRIDE] - lineAt(river, out[k * FISH_STRIDE + 1])) < halfAt(river, out[k * FISH_STRIDE + 1]);
    expect(pondFish).toBeGreaterThan(0);
    for (let k = 0; k < pondFish; k++) expect(inRiver(k)).toBe(false);
    for (let k = pondFish; k < pondFish + shown; k++) expect(inRiver(k), `slot ${k}`).toBe(true);
    for (let k = pondFish + shown; k < FISH_CAP; k++) expect(out[k * FISH_STRIDE]).toBe(FISH_AWAY);
  });
});
