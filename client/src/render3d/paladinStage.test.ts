// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { EFFECT, LIGHT_KIND } from '../generated/defs';
import { isR3dDemo, r3dPage } from '../r3dFlag';
import { parseParams, type R3dParams } from './params';
import { renderPlan } from './quality';
import type { PageButton } from './panel';
import type { Stage, StageCtx } from './host';
import { createKit, directRunner } from './models/kit';
import { createPaladinStage, paladinMap, parsePaladin } from './paladinStage';
import { PALADIN_DEV } from './paladin/figure';
import { CLOTH_DEV } from './skin/clothDev';
import { PALADIN_CLOTH } from './paladin/cloth';
import { setPaladinSkin } from './paladin/skinFile';
import { testGearSkin, testPaladinSkin } from './paladin/skins.testutil';
import { setGearSkin } from './gear/skinFile';
import { BUILT_ACTS, PALADIN_PLACES } from './paladinScript';
import { HALL_CENTRE } from './lichStage';
import { TERRAIN } from '../game/terrain-layers';
import type { FrameInput } from './view';
import { BONES, HELM_BIT } from './paladin/body';
import { GEAR_BIT } from './gear/table';

// The stage's kit builds on the calling thread (no worker).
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

// the skin files are not fetched here: the real skins built from the exported files stand in
beforeAll(() => { setPaladinSkin(testPaladinSkin()); setGearSkin(testGearSkin()); });
afterAll(() => { setPaladinSkin(null); setGearSkin(null); });

const made: Stage[] = [];
const reset = (): void => { Object.assign(PALADIN_DEV, { outline: false, helmet: undefined, runes: true, shield: undefined, melee: undefined, castLen: undefined, helmetBelow: undefined }); };
const rear1 = { ...PALADIN_CLOTH.rear1.look };
afterEach(() => { for (const s of made.splice(0)) s.dispose(); delete (window as { __r3d?: unknown }).__r3d; reset(); Object.assign(PALADIN_CLOTH.rear1.look, rear1); CLOTH_DEV.dbg = false; CLOTH_DEV.wind = null; });

/** The hall's knight (owner 2) is a built Paladin too: the page under test is what the tests look at, so it is taken out of the frame. */
const withoutKnight = (i: FrameInput): FrameInput => (i.models?.built ? { ...i, models: { ...i.models, built: i.models.built.filter((b) => b.owner !== 2) } } : i);
function make(search: string): { stage: Stage; buttons: PageButton[]; step: (n: number, dt?: number) => FrameInput[]; wait: (until: () => boolean) => Promise<void> } {
  (window as unknown as { __r3d: object }).__r3d = {};
  const params = parseParams(search);
  const buttons: PageButton[] = [];
  const host = { params, setParams: (): void => {}, setPageButtons: (l: PageButton[]) => { buttons.splice(0, buttons.length, ...l); }, syncPageButtons(): void {} };
  const stage = createPaladinStage(assets, params, search, host as never);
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
  const wait = async (until: () => boolean): Promise<void> => { for (let i = 0; i < 400 && !until(); i++) { await new Promise((r) => setTimeout(r, 5)); step(1); } };
  return { stage, buttons, step, wait };
}

/** The page's own Paladins: every built figure (the hall's knight, a Paladin too, is left out by `make`). */
const mine = (f: FrameInput) => [...(f.models?.built ?? [])];

describe('the ?r3d=paladin stage', () => {
  it('is a dev page of its own', () => {
    expect(r3dPage('?r3d=paladin')).toBe('paladin');
    expect(isR3dDemo('?r3d=paladin')).toBe(true);
  });

  it('reads the query', () => {
    expect(parsePaladin('?r3d=paladin')).toMatchObject({ act: 'stand', at: null, pinned: null, face: null, slow: 1, shield: undefined, melee: undefined, helmet: true, runes: true, two: false, four: false, outline: false, none: false });
    expect(parsePaladin('?act=stand&at=1.3&t=2&px=5&pz=6&face=90&slow=4&helmet=0&shield=none&melee=golden&runes=0&two=1&outline=1')).toMatchObject({ at: 1.3, pinned: 2, px: 5, pz: 6, slow: 4, helmet: false, shield: null, melee: 'goldenSword', runes: false, two: true, outline: true });
    expect(parsePaladin('?shield=kite&melee=rusty')).toMatchObject({ shield: 'kiteShield', melee: 'rustySword' });
    expect(parsePaladin('?melee=knight').melee).toBe('knightSword');
    expect(parsePaladin('?fx=Burning,accelerated,bogus').fx).toBe((1 << EFFECT.Burning) | (1 << EFFECT.Accelerated));
    expect(parsePaladin('?four=1&none=1')).toMatchObject({ four: true, none: true });
    expect(parsePaladin('?face=90').face).toBeCloseTo(Math.PI / 2, 9);
    expect(parsePaladin('?act=bogus&slow=0&shield=round&melee=axe')).toMatchObject({ act: 'stand', slow: 1, shield: undefined, melee: undefined });
    expect(parsePaladin('?act=strike').act).toBe('strike');
  });

  it('is the hall with four torches, a deep pool, a chasm and shallows where the acts off its feet are played', () => {
    const m = paladinMap();
    expect([m.w, m.h]).toEqual([36, 30]);
    const count = (t: number): number => m.tiles.filter((x) => x === t).length;
    expect([count(TERRAIN.Deep), count(TERRAIN.Chasm), count(TERRAIN.Shallow)]).toEqual([16, 16, 18]);
    const tileAt = (p: { x: number; z: number }): number => m.get(Math.floor(HALL_CENTRE.x + p.x), Math.floor(HALL_CENTRE.z + p.z));
    expect([tileAt(PALADIN_PLACES.pool), tileAt(PALADIN_PLACES.chasm), tileAt(PALADIN_PLACES.wade)]).toEqual([TERRAIN.Deep, TERRAIN.Chasm, TERRAIN.Shallow]);
    expect(make('?r3d=paladin').stage.world.taken!.lights.filter((l) => l.kind === LIGHT_KIND.Torch)).toHaveLength(4);
  });

  it('draws one built Paladin of KIND.Paladin with its bones and show mask once both skins are loaded, and not before', async () => {
    setPaladinSkin(null);
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    const r = make('?r3d=paladin');
    expect(mine(r.step(1)[0]).length).toBe(0); // the skin is not loaded yet
    vi.unstubAllGlobals();
    setPaladinSkin(testPaladinSkin());
    let last: FrameInput | undefined;
    await r.wait(() => { last = r.step(1)[0]; return mine(last).length === 1; });
    const b = mine(last!)[0];
    expect(b).toMatchObject({ key: 'paladin', owner: 1, stone: false });
    expect(b.bones!.length).toBe(BONES * 16);
    expect(b.show! & HELM_BIT).toBe(HELM_BIT);
    expect(b.show! & GEAR_BIT.knightSword).not.toBe(0);
    // the knight of the hall is built too
    expect((window as unknown as { __r3d: { built: number; paladinMs: number } }).__r3d.built).toBe(2);
    expect((window as unknown as { __r3d: { paladinMs: number } }).__r3d.paladinMs).toBeGreaterThanOrEqual(0);
  });

  it('&four=1 draws four Paladins a quarter turn apart', async () => {
    const r = make('?r3d=paladin&four=1&face=0');
    let last: FrameInput | undefined;
    await r.wait(() => { last = r.step(1)[0]; return mine(last).length === 4; });
    const b = mine(last!);
    expect(new Set(b.map((x) => x.owner)).size).toBe(4);
    expect(b.map((x) => (x.yaw + 2 * Math.PI) % (2 * Math.PI)).sort((p, q) => p - q).map((y) => +(y / (Math.PI / 2)).toFixed(6))).toEqual([0, 1, 2, 3]);
    expect(new Set(b.map((x) => x.x)).size).toBe(4);
  });

  it('&two=1 draws a helmeted and a bare-headed Paladin side by side', async () => {
    const r = make('?r3d=paladin&two=1&face=0');
    let last: FrameInput | undefined;
    await r.wait(() => { last = r.step(1)[0]; return mine(last).length === 2; });
    const b = mine(last!).sort((p, q) => p.x - q.x);
    expect(b.map((x) => (x.show! & HELM_BIT) !== 0)).toEqual([true, false]);
  });

  it('faces the knight unless &face= fixes the aim', async () => {
    const yaw = async (search: string): Promise<number> => {
      const r = make(search);
      let last: FrameInput | undefined;
      await r.wait(() => { last = r.step(1)[0]; return mine(last).length === 1; });
      return mine(last!)[0].yaw;
    };
    expect(await yaw('?r3d=paladin')).toBeCloseTo(Math.atan2(2.4, 1.6), 6);
    expect(await yaw('?r3d=paladin&face=180')).toBeCloseTo(Math.PI, 6);
  });

  it('the query and the buttons decide the gear, the head and the runes drawn', async () => {
    const r = make('?r3d=paladin&helmet=0&shield=none&melee=rusty&runes=0&outline=1');
    expect(PALADIN_DEV).toMatchObject({ helmet: false, shield: null, melee: 'rustySword', runes: false, outline: true });
    let last: FrameInput | undefined;
    await r.wait(() => { last = r.step(1)[0]; return mine(last).length === 1; });
    const show = (): number => mine(r.step(1)[0])[0].show!;
    expect(show() & (HELM_BIT | GEAR_BIT.kiteShield)).toBe(0);
    expect(show() & GEAR_BIT.rustySword).not.toBe(0);
    expect(mine(r.step(1)[0])[0].paint![1]).toBe(0);
    for (const n of ['Helmet', 'Shield', 'Runes']) r.buttons.find((b) => b.name === n)!.press();
    r.buttons.find((b) => b.name === 'Golden sword')!.press();
    expect(show() & (HELM_BIT | GEAR_BIT.kiteShield | GEAR_BIT.goldenSword)).toBe(HELM_BIT | GEAR_BIT.kiteShield | GEAR_BIT.goldenSword);
    expect(mine(r.step(1)[0])[0].paint![1]).toBe(1);
    expect(r.buttons.find((b) => b.name === 'Golden sword')!.pressed!()).toBe(true);
    expect(r.buttons.find((b) => b.name === 'Rusty sword')!.pressed!()).toBe(false);
  });

  it('takes the cloth dev params and has the debug buttons', () => {
    const r = make('?r3d=paladin&cloth=dbg&wind=1,0&cloth.rear1.sway=0.9');
    expect(CLOTH_DEV.dbg).toBe(true);
    expect(CLOTH_DEV.wind![0]).toBeCloseTo(1);
    expect(PALADIN_CLOTH.rear1.look.sway).toBe(0.9);
    r.buttons.find((b) => b.name === 'Cloth dbg')!.press();
    expect(CLOTH_DEV.dbg).toBe(false);
  });

  it('shows a button for each built act, the head, the shield, the swords, the runes and the work light', () => {
    const r = make('?r3d=paladin');
    expect(r.buttons.map((b) => b.name)).toEqual([...BUILT_ACTS, 'Helmet', 'Shield', 'Knight sword', 'Golden sword', 'Rusty sword', 'Runes', 'Cloth dbg', 'Print cloth', 'Work light']);
    expect(r.buttons.find((b) => b.name === 'stand')!.pressed!()).toBe(true);
    // with nothing forced: the helmet, the shield and the Knight Sword are what is drawn
    expect(r.buttons.filter((b) => ['Helmet', 'Shield', 'Knight sword', 'Runes'].includes(b.name)).every((b) => b.pressed!())).toBe(true);
  });

  it('a pinned page holds still: the same paint clock on every later frame', async () => {
    const r = make('?r3d=paladin&t=3');
    let last: FrameInput | undefined;
    await r.wait(() => { last = r.step(1)[0]; return mine(last).length === 1; });
    const clock = mine(last!)[0].paint![0];
    expect(mine(r.step(5).at(-1)!)[0].paint![0]).toBe(clock);
  }, 20000);

  it('&none=1 draws the hall alone', async () => {
    const r = make('?r3d=paladin&none=1');
    await new Promise((res) => setTimeout(res, 50));
    expect(r.step(3).every((f) => mine(f).length === 0)).toBe(true);
  });
});
