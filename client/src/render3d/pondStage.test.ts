// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { CONST, TILE_ID } from '../generated/defs';
import { FIGURES } from '../game/anim/defs';
import { r3dPage } from '../r3dFlag';
import demo from '../generated/pond-demo.json';
import { TileMap } from '../sim/map';
import { parseParams } from './params';
import { renderPlan } from './quality';
import type { StageCtx } from './host';
import type { FrameInput } from './view';
import { FISH_CAP, FISH_STRIDE } from './pond/fish';
import { createPondStage } from './pondStage';
import { MOUTH_RING } from './water/ripples';
import { sky, waterSky } from './sun';

const frames: Record<string, { x: number; y: number; w: number; h: number }> = {};
for (const a of ['idle', 'run']) for (let i = 0; i < 4; i++) frames[`npc_knight_${a}_anim_f${i}`] = { x: 0, y: 0, w: 16, h: 28 };
for (const d of Object.values(FIGURES)) {
  for (let i = 0; i < 4; i++) for (const q of [d.idle, d.run]) frames[`${q}${i}`] = { x: 0, y: 0, w: 16, h: 28 };
  for (const q of [d.hit, d.weapon, d.meleeWeapon]) if (q) frames[q] = { x: 0, y: 0, w: 8, h: 20 };
}
const assets = { image: {} as HTMLImageElement, frames };

function setup(search: string) {
  const p = parseParams(search);
  const host = { setDaylight: vi.fn(), setSky: vi.fn(), setPageButtons: vi.fn() };
  const stage = createPondStage(assets, p, search, host);
  let f: FrameInput | null = null;
  const view = { draw: (i: FrameInput) => ((f = i), 0), maxTexture: 512, setGround: vi.fn(), setCover: vi.fn() };
  let now = 0;
  const run = (n: number, dt: number, held: string[] = []): FrameInput => {
    for (let i = 0; i < n; i++) {
      now += dt;
      stage.frame({
        now, dt, params: p, held: new Set(held), canvas: { w: 1280, h: 720 }, zoom: 2,
        plan: { ...renderPlan('balanced', 2, 1280, 720), halfW: 40, halfH: 40 },
        canvasEl: null, view, timer: { lap() {}, renderStart() {} },
      } as unknown as StageCtx);
    }
    return f!;
  };
  return { stage, host, run };
}

const isWater = (t: number) => t === TILE_ID.ShallowWater || t === TILE_ID.DeepWater;
const rulesOf = (i: number) => new TileMap(demo[i].w, demo[i].h, Uint8Array.from(demo[i].tiles));

describe('the ?r3d=pond stage (#360)', () => {
  it('is a dev page', () => {
    expect(r3dPage('?r3d=pond')).toBe('pond');
  });

  it('the pond page builds each demo level', () => {
    for (let i = 0; i < demo.length; i++) {
      const rules = rulesOf(i);
      for (const at of ['pond', 'mouth', 'bridge', 'stream']) {
        const { stage, host, run } = setup(`?r3d=pond&pond=${i}&at=${at}`);
        const tx = Math.floor(stage.knight.x), tz = Math.floor(stage.knight.z);
        expect(rules.blocks(tx, tz, 'hero')).toBe(false);
        if (at === 'pond') {
          // dry, no water beside it, and a tile of the pond's own body within 2 tiles
          expect(isWater(rules.get(tx, tz))).toBe(false);
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) expect(isWater(stage.world.map.get(tx + dx, tz + dz))).toBe(false);
          let near = false;
          for (let j = -2; j <= 2; j++) for (let x = -2; x <= 2; x++) near ||= stage.body.has((tz + j) * rules.w + tx + x);
          expect(near).toBe(true);
        }
        const f = run(2, 0.016);
        expect(f.water).toBeDefined();
        expect(f.trees!.chunks.size).toBeGreaterThan(0);
        expect(host.setSky).toHaveBeenCalledWith(true);
        expect(stage.scene.field.decks.length).toBe(demo[i].woodland!.pond.bridges.length);
      }
    }
  }, 60_000);

  it('the river\'s starts stand where they say (#361)', () => {
    for (const i of [4, 5]) {
      const rules = rulesOf(i), river = demo[i].woodland!.river!, [bx, bz, bw, bh] = river.bridge.rect;
      const start = (at: string) => setup(`?r3d=pond&pond=${i}&at=${at}`).stage.knight;
      const dry = (k: { x: number; z: number }): void => {
        expect(rules.blocks(Math.floor(k.x), Math.floor(k.z), 'hero')).toBe(false);
        expect(isWater(rules.get(Math.floor(k.x), Math.floor(k.z)))).toBe(false);
      };
      // the bridge: its middle and its two ends, on the deck's Road tiles
      for (const [at, x] of [['stonebridge', bx + bw / 2], ['stonebridge:w', bx + 0.5], ['stonebridge:e', bx + bw - 0.5]] as const) {
        expect(start(at)).toMatchObject({ x, z: bz + bh / 2 });
        expect(rules.get(Math.floor(x), Math.floor(bz + bh / 2))).toBe(TILE_ID.Road);
      }
      // the bank: dry ground within 5 tiles of the river's water, off the bridge
      const bank = start('river');
      dry(bank);
      expect(Math.abs(bank.z - (bz + bh / 2))).toBeGreaterThan(4);
      expect(Math.abs(bank.x - river.line[Math.floor(bank.z)]) - river.half[Math.floor(bank.z)]).toBeLessThan(5);
      // the brook's mouth in the river (a river without a brook: the bank)
      const mouth = start('rivermouth');
      dry(mouth);
      const brook = demo[i].woodland!.pond.streams.find((s) => s.river);
      if (brook) { const [ex, ez] = brook.points[brook.points.length - 1]; expect(Math.hypot(mouth.x - ex / 16, mouth.z - ez / 16)).toBeLessThan(5); }
      else expect(mouth).toMatchObject({ x: bank.x, z: bank.z });
    }
    expect(demo[5].woodland!.pond.streams.some((s) => s.river)).toBe(true);
  }, 120_000);

  it('the knight dropped into the channel drifts with the current to the bridge and rests there (#361)', () => {
    const { stage, host, run } = setup('?r3d=pond&pond=4&at=stonebridge');
    const river = demo[4].woodland!.river!, [, bz, , bh] = river.bridge.rect, rules = rulesOf(4);
    expect(host.setPageButtons).toHaveBeenCalled();
    expect(stage.key!({ code: 'Digit1' } as KeyboardEvent)).toBe(true);
    const z0 = stage.knight.z;
    expect(rules.get(Math.floor(stage.knight.x), Math.floor(z0))).toBe(TILE_ID.DeepWater);
    run(20, 0.05); // one second: 2 tiles downstream
    expect((stage.knight.z - z0) * river.flow).toBeCloseTo(CONST.CURRENT_SPEED / 16, 1);
    run(400, 0.05);
    // held at the parapet's row (or, at a gap, carried to the deck's edge): never past the bridge
    const edge = river.flow > 0 ? bz : bz + bh;
    expect((edge - stage.knight.z) * river.flow).toBeGreaterThan(-0.2);
    expect((edge - stage.knight.z) * river.flow).toBeLessThan(1.1);
    // a pond without a river has no such key
    expect(setup('?r3d=pond&pond=0').stage.key!({ code: 'Digit1' } as KeyboardEvent)).toBe(false);
  }, 60_000);

  it('a river has its own life and fish beside the pond\'s; `see=rfrog`, `rreed` and `rfish` hold the camera on them (#361)', () => {
    expect(setup('?r3d=pond&pond=0').stage.scene.riverLife).toBeNull();
    const { stage, run } = setup('?r3d=pond&pond=4&at=river');
    const banks = stage.scene.riverLife!, river = demo[4].woodland!.river!;
    expect(banks.clumps.length).toBeGreaterThan(stage.scene.life.clumps.length);
    // the frame carries both lives' cards and both waters' fish
    const f = run(2, 0.016), fish = f.water!.fish!;
    const inRiver = (x: number, z: number): boolean => Math.abs(x - river.line[Math.floor(z)]) < river.half[Math.floor(z)];
    let pond = 0, channel = 0;
    for (let k = 0; k < fish.length; k += 4) if (fish[k] > 0) { if (inRiver(fish[k], fish[k + 1])) channel++; else pond++; }
    expect(pond).toBeGreaterThan(0);
    expect(channel).toBeGreaterThan(0);
    for (const [see, at] of [['rfrog:0', { x: banks.frogs[0].hx, z: banks.frogs[0].hz }], ['rreed:1', banks.clumps[1]]] as const) {
      const cam = setup(`?r3d=pond&pond=4&see=${see}`).run(1, 0.016).cam;
      expect(cam.x).toBeCloseTo(at.x, 5);
      expect(cam.z).toBeCloseTo(at.z, 5);
    }
    const cam = setup('?r3d=pond&pond=4&see=rfish:2').run(1, 0.016).cam;
    expect(inRiver(cam.x, cam.z)).toBe(true);
  }, 60_000);

  it('gives the water the hour\'s sky, and `&dry=1` leaves the surface out', () => {
    const wet = setup('?r3d=pond&pond=0&hour=13');
    expect(wet.stage.world.dry).toBe(false);
    expect(wet.run(1, 0.016).water!.sky).toEqual(waterSky(sky(13)));
    expect(setup('?r3d=pond&pond=0&dry=1').stage.world.dry).toBe(true);
  });

  it('hands the water its fish and the mouth\'s rings; a pinned clock shows them as they are after that time', () => {
    // the mouth's live rings (a frog's rings have another strength)
    const live = (f: FrameInput): number => Array.from({ length: 16 }, (_, i) => i * 4).filter((k) => f.water!.ripples![k + 2] >= 0 && f.water!.ripples![k + 3] === Math.fround(MOUTH_RING.strength)).length;
    // running: the fish swim from frame to frame
    const { run } = setup('?r3d=pond&pond=1');
    const a = Array.from(run(1, 0.016).water!.fish!);
    expect(a.length).toBe(FISH_CAP * FISH_STRIDE);
    expect(Array.from(run(5, 0.016).water!.fish!)).not.toEqual(a);
    // pinned: the same picture every time, and not the first moment's; the mouth has rung
    const at = (t: number): FrameInput => setup(`?r3d=pond&pond=1&t=${t}`).run(3, 0.016);
    const p3 = at(3);
    expect(Array.from(p3.water!.fish!)).toEqual(Array.from(at(3).water!.fish!));
    expect(Array.from(p3.water!.fish!)).not.toEqual(Array.from(at(3.5).water!.fish!));
    expect(Array.from(p3.water!.fish!)).not.toEqual(a);
    expect(live(p3)).toBe(MOUTH_RING.slots);
    expect(Array.from(p3.water!.ripples!)).toEqual(Array.from(at(3).water!.ripples!));
    // a pond without a brook has no rings
    expect(live(setup('?r3d=pond&pond=0&t=3').run(3, 0.016))).toBe(0);
  }, 60_000);

  // Deep water has not blocked a hero since #448 (`TileMap.blocks`); the old "never into deep water" only held while level 0's start lay
  // north of its pond. Since #474 the start is south of it and W walks him through the pond.
  it('walks the knight on the rules map: it moves, and never onto a tile that blocks a hero', () => {
    const { stage, run } = setup('?r3d=pond&pond=0');
    const rules = rulesOf(0);
    const z0 = stage.knight.z;
    for (let i = 0; i < 200; i++) { run(1, 0.1, ['KeyW']); expect(rules.blocks(Math.floor(stage.knight.x), Math.floor(stage.knight.z), 'hero')).toBe(false); }
    expect(stage.knight.z).not.toBeCloseTo(z0, 1);
  });

  it('the jetty\'s starts stand where they say, and he walks off its tip into the water (#474)', () => {
    for (const [i, key] of [[0, 'KeyW'], [6, 'KeyD']] as const) { // level 0's jetty runs north, level 6's east
      const rules = rulesOf(i), start = (at: string) => setup(`?r3d=pond&pond=${i}&at=${at}`);
      const tile = (k: { x: number; z: number }): number => rules.get(Math.floor(k.x), Math.floor(k.z));
      const deck = start('jetty').stage.scene.field.decks.find((d) => d.wet)!;
      const on = (k: { x: number; z: number }): boolean => k.x >= deck.x0 && k.x <= deck.x1 && k.z >= deck.z0 && k.z <= deck.z1;
      // on the bank beside the shore end: dry, off the jetty, within 2 tiles of it
      const bank = start('jetty').stage.knight;
      expect(isWater(tile(bank)) || on(bank)).toBe(false);
      expect(Math.hypot(Math.max(deck.x0 - bank.x, 0, bank.x - deck.x1), Math.max(deck.z0 - bank.z, 0, bank.z - deck.z1))).toBeLessThan(2);
      for (const at of ['jetty:on', 'jetty:tip']) { const k = start(at).stage.knight; expect(on(k), at).toBe(true); expect(tile(k), at).toBe(TILE_ID.Floor); }
      expect(isWater(tile(start('jetty:swim').stage.knight))).toBe(true);
      // from the tip's tile straight on: over the edge into the water, with the planks under his feet until then
      const { stage, run } = start('jetty:tip');
      expect(stage.scene.field.deckAt(stage.knight.x, stage.knight.z)).not.toBeNull();
      run(10, 0.05, [key]);
      expect(on(stage.knight)).toBe(false);
      expect(isWater(tile(stage.knight))).toBe(true);
      expect(stage.scene.field.deckAt(stage.knight.x, stage.knight.z)).toBeNull();
    }
  });

  it('a step in shallow water is WADE_SPEED times a step on dry ground', () => {
    const rules = rulesOf(1);
    let shallow: string | null = null, dry: string | null = null;
    for (let z = 0; z < rules.h && !(shallow && dry); z++) for (let x = 0; x < rules.w - 1; x++) {
      if (rules.blocks(x + 1, z, 'hero') || rules.blocks(x, z, 'hero')) continue;
      if (!shallow && rules.get(x, z) === TILE_ID.ShallowWater) shallow = `${x},${z}`;
      if (!dry && rules.get(x, z) === TILE_ID.Floor) dry = `${x},${z}`;
    }
    const step = (at: string): number => {
      const { stage, run } = setup(`?r3d=pond&pond=1&at=${at}`);
      const x0 = stage.knight.x;
      run(1, 0.05, ['KeyD']);
      return stage.knight.x - x0;
    };
    expect(shallow && dry).toBeTruthy();
    expect(step(dry!)).toBeGreaterThan(0);
    expect(step(shallow!) / step(dry!)).toBeCloseTo(CONST.WADE_SPEED, 5);
  });
});
