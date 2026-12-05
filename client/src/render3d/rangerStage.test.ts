// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { EFFECT, LIGHT_KIND } from '../generated/defs';
import { isR3dDemo, r3dPage } from '../r3dFlag';
import { parseParams, type R3dParams } from './params';
import { renderPlan } from './quality';
import type { PageButton } from './panel';
import type { Stage, StageCtx } from './host';
import { createKit, directRunner } from './models/kit';
import { createRangerStage, rangerMap, parseRanger } from './rangerStage';
import { RANGER_DEV } from './ranger/figure';
import { CLOTH_DEV } from './skin/clothDev';
import { RANGER_CLOTH } from './ranger/cloth';
import { PALADIN_CLOTH } from './paladin/cloth';
import { setRangerSkin } from './ranger/skinFile';
import { setGearSkin } from './gear/skinFile';
import { setPaladinSkin } from './paladin/skinFile';
import { testPaladinSkin } from './paladin/skins.testutil';
import { BUILT_ACTS, RANGER_PLACES } from './rangerScript';
import { HALL_CENTRE } from './lichStage';
import { TERRAIN } from '../game/terrain-layers';
import type { FrameInput } from './view';
import { B, BONES } from './ranger/body';
import { GEAR_BIT } from './gear/table';
import { testGearSkin } from './paladin/skins.testutil';
import { testRangerSkin } from './ranger/skins.testutil';

// The stage's kit builds on the calling thread (no worker): the Ranger's picture is ready a few ticks after the first frame.
vi.mock('./stageKit', async (orig) => ({
  ...(await orig<typeof import('./stageKit')>()),
  createStageKit: () => createKit(() => ({ w: 16, h: 16, data: new Uint8ClampedArray(16 * 16 * 4).fill(255) }), directRunner),
}));

// jsdom has no canvas: the atlas bounds fall back to whole frames, without a "not implemented" message
vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);

const frames: Record<string, { x: number; y: number; w: number; h: number }> = {};
for (const n of ['lich', 'big_demon', 'knight_m', 'elf_m', 'necromancer', 'imp', 'chort', 'wizzard_m']) for (const a of ['idle', 'run']) for (let i = 0; i < 4; i++) frames[`${n}_${a}_anim_f${i}`] = { x: 0, y: 0, w: 16, h: 28 };
for (let i = 0; i < 4; i++) { frames[`necromancer_anim_f${i}`] = { x: 0, y: 0, w: 16, h: 28 }; }
const assets = { image: {} as HTMLImageElement, frames };

// the skin files are not fetched here: coarse skins stand in, so the Ranger is built from its first frames
beforeAll(() => { setRangerSkin(testRangerSkin()); setGearSkin(testGearSkin()); setPaladinSkin(testPaladinSkin()); });
afterAll(() => { setRangerSkin(null); setGearSkin(null); setPaladinSkin(null); });

const looks = [RANGER_CLOTH.cape, PALADIN_CLOTH.tabard].map((p) => ({ p, look: { ...p.look } }));
const restoreCloth = (): void => { for (const l of looks) Object.assign(l.p.look, l.look); CLOTH_DEV.dbg = false; CLOTH_DEV.wind = null; };
const made: Stage[] = [];
afterEach(() => { for (const s of made.splice(0)) s.dispose(); delete (window as { __r3d?: unknown }).__r3d; Object.assign(RANGER_DEV, { ranged: undefined, melee: undefined, outline: false, hood: false }); restoreCloth(); });

/** The hall's knight (owner 2) is a built Paladin too: the page under test is what the tests look at, so it is taken out of the frame. */
const withoutKnight = (i: FrameInput): FrameInput => (i.models?.built ? { ...i, models: { ...i.models, built: i.models.built.filter((b) => b.owner !== 2) } } : i);
function make(search: string): { stage: Stage; buttons: PageButton[]; step: (n: number, dt?: number) => FrameInput[]; wait: (until: () => boolean) => Promise<void> } {
  (window as unknown as { __r3d: object }).__r3d = {};
  const params = parseParams(search);
  const buttons: PageButton[] = [];
  const host = { params, setParams: (): void => {}, setPageButtons: (l: PageButton[]) => { buttons.splice(0, buttons.length, ...l); }, syncPageButtons(): void {} };
  const stage = createRangerStage(assets, params, search, host as never);
  made.push(stage);
  let now = 0;
  const out: FrameInput[] = [];
  const view = { draw: (i: FrameInput) => (out.push(withoutKnight(i)), 0), tileChanged(): void {}, figuresDrawn: { figures: 0, draws: 0 } };
  const step = (n: number, dt = 1 / 30): FrameInput[] => {
    const mine: FrameInput[] = [];
    for (let k = 0; k < n; k++) {
      now += dt;
      const before = out.length;
      stage.frame({ now, dt, params: params as R3dParams, held: new Set<string>(), canvas: { w: 1280, h: 720 }, zoom: 2, plan: { ...renderPlan('balanced', 2, 1280, 720), halfW: 40, halfH: 40 }, canvasEl: null, view, timer: { lap() {}, renderStart() {} } } as unknown as StageCtx);
      mine.push(...out.slice(before));
    }
    return mine;
  };
  // frames until the picture has been painted (a few ticks of the event loop)
  const wait = async (until: () => boolean): Promise<void> => { for (let i = 0; i < 400 && !until(); i++) { await new Promise((r) => setTimeout(r, 5)); step(1); } };
  return { stage, buttons, step, wait };
}

const built = (f: FrameInput): number => f.models?.built?.length ?? 0;

describe('the ?r3d=ranger stage', () => {
  it('is a dev page of its own', () => {
    expect(r3dPage('?r3d=ranger')).toBe('ranger');
    expect(isR3dDemo('?r3d=ranger')).toBe(true);
  });

  it('reads the query', () => {
    expect(parseRanger('?r3d=ranger')).toMatchObject({ act: 'stand', at: null, pinned: null, face: null, slow: 1, ranged: undefined, melee: undefined, four: false, outline: false, hood: true });
    expect(parseRanger('?act=stand&at=1.3&t=2&px=5&pz=6&face=90&slow=4&ranged=longbow&melee=knife&four=1&outline=1&hood=0')).toMatchObject({ at: 1.3, pinned: 2, px: 5, pz: 6, slow: 4, ranged: 'longbow', melee: 'knife', four: true, outline: true, hood: false });
    expect(parseRanger('?ranged=none').ranged).toBeNull();
    expect(parseRanger('?r3d=ranger').look).toBeNull();
    expect(parseRanger('?look=-60').look).toBeCloseTo(-Math.PI / 3, 9);
    expect(parseRanger('?none=1').none).toBe(true);
    expect(parseRanger('?r3d=ranger').none).toBe(false);
    expect(parseRanger('?fx=accelerated,Burning,bogus').fx).toBe((1 << EFFECT.Accelerated) | (1 << EFFECT.Burning));
    expect(parseRanger('?r3d=ranger').fx).toBe(0);
    expect(parseRanger('?face=90').face).toBeCloseTo(Math.PI / 2, 9);
    expect(parseRanger('?act=bogus&slow=0&ranged=sling&melee=axe')).toMatchObject({ act: 'stand', slow: 1, ranged: undefined, melee: undefined });
    expect(parseRanger('?act=walk').act).toBe('walk');
  });

  it('takes the cloth dev params (dbg, wind, a look number of either figure) and has the debug buttons', () => {
    const r = make('?r3d=ranger&cloth=dbg&wind=2,90&cloth.cape.drag=7.5&cloth.tabard.drag=6.5');
    expect(CLOTH_DEV.dbg).toBe(true);
    expect(CLOTH_DEV.wind![1]).toBeCloseTo(2);
    expect(RANGER_CLOTH.cape.look.drag).toBe(7.5);
    expect(PALADIN_CLOTH.tabard.look.drag).toBe(6.5);
    const dbg = r.buttons.find((b) => b.name === 'Cloth dbg')!;
    expect(dbg.pressed!()).toBe(true);
    dbg.press();
    expect(CLOTH_DEV.dbg).toBe(false);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    r.buttons.find((b) => b.name === 'Print cloth')!.press();
    expect(log.mock.calls[0][0]).toContain('cape: {');
    expect(log.mock.calls[0][0]).toContain('tabard: {');
    log.mockRestore();
  });

  it('is the hall with a deep pool and a chasm and four torches', () => {
    const m = rangerMap();
    expect([m.w, m.h]).toEqual([36, 30]);
    const count = (t: number): number => m.tiles.filter((x) => x === t).length;
    expect(count(TERRAIN.Deep)).toBe(16);
    expect(count(TERRAIN.Chasm)).toBe(16);
    expect(count(TERRAIN.Shallow)).toBe(18);
    // the acts off its feet are played on those tiles (`RANGER_PLACES`, off the hall's middle)
    const tileAt = (p: { x: number; z: number }): number => m.get(Math.floor(HALL_CENTRE.x + p.x), Math.floor(HALL_CENTRE.z + p.z));
    expect([tileAt(RANGER_PLACES.pool), tileAt(RANGER_PLACES.chasm), tileAt(RANGER_PLACES.wade)]).toEqual([TERRAIN.Deep, TERRAIN.Chasm, TERRAIN.Shallow]);
    for (const dx of [-4, 4]) expect(tileAt({ x: RANGER_PLACES.wade.x + dx - 0.01, z: RANGER_PLACES.wade.z })).toBe(TERRAIN.Shallow);
    expect(make('?r3d=ranger').stage.world.taken!.lights.filter((l) => l.kind === LIGHT_KIND.Torch)).toHaveLength(4);
  });

  it('draws one built Ranger of KIND.ElvenRanger with its bones and show mask once both skins are loaded, and not before', async () => {
    const ranger = testRangerSkin();
    setRangerSkin(null);
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    const r = make('?r3d=ranger');
    expect(built(r.step(1)[0])).toBe(0); // the skin is not loaded yet
    vi.unstubAllGlobals();
    setRangerSkin(ranger);
    let last: FrameInput | undefined;
    await r.wait(() => { last = r.step(1)[0]; return built(last) === 1; });
    const b = last!.models!.built![0];
    expect(b).toMatchObject({ key: 'ranger', owner: 1, stone: false });
    expect(b.bones!.length).toBe(BONES * 16);
    expect(b.show).toBeGreaterThan(0);
    expect((window as unknown as { __r3d: { built: number; rangerMs: number } }).__r3d.built).toBe(2); // the page's figure and the hall's knight
    expect((window as unknown as { __r3d: { rangerMs: number } }).__r3d.rangerMs).toBeGreaterThanOrEqual(0);
  });

  it('&four=1 draws four Rangers a quarter turn apart', async () => {
    const r = make('?r3d=ranger&four=1&face=0');
    let last: FrameInput | undefined;
    await r.wait(() => { last = r.step(1)[0]; return built(last) === 4; });
    const b = last!.models!.built!;
    expect(new Set(b.map((x) => x.owner)).size).toBe(4);
    // (a figure's yaw is wrapped to -pi..pi: three quarter turns are minus one)
    expect(b.map((x) => (x.yaw + 2 * Math.PI) % (2 * Math.PI)).sort((p, q) => p - q).map((y) => +(y / (Math.PI / 2)).toFixed(6))).toEqual([0, 1, 2, 3]);
    expect(new Set(b.map((x) => x.x)).size).toBe(4);
  });

  it('faces the knight unless &face= fixes the aim', async () => {
    const yaw = async (search: string): Promise<number> => {
      const r = make(search);
      let last: FrameInput | undefined;
      await r.wait(() => { last = r.step(1)[0]; return built(last) === 1; });
      return last!.models!.built![0].yaw;
    };
    expect(await yaw('?r3d=ranger')).toBeCloseTo(Math.atan2(2.4, 1.6), 6);
    expect(await yaw('?r3d=ranger&face=180')).toBeCloseTo(Math.PI, 6);
  });

  it('&look=<deg> turns the head bone by that angle off the body, either way', async () => {
    const headYaw = async (search: string): Promise<number> => {
      const r = make(`?r3d=ranger&act=stand&face=90&t=3${search}`);
      let last: FrameInput | undefined;
      await r.wait(() => { last = r.step(1)[0]; return built(last) === 1; });
      for (let i = 0; i < 60; i++) last = r.step(1)[0];
      const m = last!.models!.built![0].bones!, o = B.head * 16;
      return Math.atan2(m[o + 8], m[o]);
    };
    const wrapd = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
    const base = await headYaw('');
    expect(Math.abs(wrapd(await headYaw('&look=60') - base))).toBeCloseTo(Math.PI / 3, 1);
    expect(Math.abs(wrapd(await headYaw('&look=-60') - base))).toBeCloseTo(Math.PI / 3, 1);
    expect(wrapd(await headYaw('&look=60') - base) * wrapd(await headYaw('&look=-60') - base)).toBeLessThan(0);
  });

  it('the weapons of the query and of the buttons decide the gear drawn', async () => {
    const r = make('?r3d=ranger&ranged=longbow&melee=knife&outline=1');
    expect(RANGER_DEV).toMatchObject({ ranged: 'longbow', melee: 'knife', outline: true });
    let last: FrameInput | undefined;
    await r.wait(() => { last = r.step(1)[0]; return built(last) === 1; });
    const show = (): number => r.step(1)[0].models!.built![0].show!;
    const longbow = show();
    r.buttons.find((b) => b.name === 'Bow')!.press();
    expect(RANGER_DEV.ranged).toBe('bow');
    expect(show()).not.toBe(longbow);
    r.buttons.find((b) => b.name === 'No bow')!.press();
    expect(RANGER_DEV.ranged).toBeNull();
    r.buttons.find((b) => b.name === 'Rapier')!.press();
    expect(RANGER_DEV.melee).toBe('rapier');
    expect(r.buttons.find((b) => b.name === 'No bow')!.pressed!()).toBe(true);
  });

  it('shows a button for each act, the weapons and the work light', () => {
    const r = make('?r3d=ranger&act=swim');
    expect(r.buttons.map((b) => b.name)).toEqual([...BUILT_ACTS, 'Bow', 'Longbow', 'No bow', 'Rapier', 'Knife', 'Hood', 'Cloth dbg', 'Print cloth', 'Work light']);
    expect(r.buttons.find((b) => b.name === 'swim')!.pressed!()).toBe(true);
  });

  it('with nothing forced the buttons show the default loadout (bow, Rapier) as pressed, and a forced weapon moves the mark', () => {
    const r = make('?r3d=ranger');
    const on = (): string[] => r.buttons.filter((b) => ['Bow', 'Longbow', 'No bow', 'Rapier', 'Knife'].includes(b.name) && b.pressed!()).map((b) => b.name);
    expect(on()).toEqual(['Bow', 'Rapier']);
    r.buttons.find((b) => b.name === 'Longbow')!.press();
    r.buttons.find((b) => b.name === 'Knife')!.press();
    expect(on()).toEqual(['Longbow', 'Knife']);
    r.buttons.find((b) => b.name === 'No bow')!.press();
    expect(on()).toEqual(['No bow', 'Knife']);
  });

  it('an act button restarts the act\'s clock at the page time it is pressed', () => {
    const r = make('?r3d=ranger');
    const clock = (): number => Number(/act (\d+\.\d+) of/.exec([...document.body.querySelectorAll('div')].map((d) => d.textContent).find((t) => t?.startsWith('ranger (#486)')) ?? '')![1]);
    r.step(90);
    expect(clock()).toBeGreaterThan(2.9);
    r.buttons.find((b) => b.name === 'stand')!.press();
    r.step(1);
    expect(clock()).toBeLessThan(0.1);
  });

  it('&ranged=none gives a Ranger without a bow', async () => {
    const r = make('?r3d=ranger&ranged=none');
    let last: FrameInput | undefined;
    await r.wait(() => { last = r.step(1)[0]; return built(last) === 1; });
    expect(GEAR_BIT.string & last!.models!.built![0].show!).toBe(0);
  });

  it('a pinned page holds still: the same paint clock on every later frame', async () => {
    const r = make('?r3d=ranger&t=3');
    let last: FrameInput | undefined;
    await r.wait(() => { last = r.step(1)[0]; return built(last) === 1; });
    const clock = last!.models!.built![0].paint![0];
    expect(r.step(5).at(-1)!.models!.built![0].paint![0]).toBe(clock);
  }, 20000);
});
