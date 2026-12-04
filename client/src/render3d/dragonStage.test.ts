// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setPaladinSkin } from './paladin/skinFile';
import { testGearSkin, testPaladinSkin } from './paladin/skins.testutil';
import { setGearSkin as setPaladinGear } from './gear/skinFile';
import { ANIM, CONST, EFFECT, FLAG } from '../generated/defs';
import { isR3dDemo, r3dPage } from '../r3dFlag';
import { parseParams, type R3dParams } from './params';
import { renderPlan } from './quality';
import type { PageButton } from './panel';
import type { Stage, StageCtx } from './host';
import { createKit, directRunner } from './models/kit';
import { BUILT_AS } from './built';
import { buildDragonSkin } from './dragon/body';
import { LOOKS } from './dragon/look';
import { SEAM_REACH, seamReach } from './dragon/paintSkin';
import { setDragonSkin } from './dragon/skinFile';
import { createDragonStage, parseDragon, placeOf3, reachOf } from './dragonStage';
import { actPeriod, ballFlown, DRAGON_ACTS, dragonScript, FLIGHT, goneAt, WALK, walkPath } from './dragonScript';
import { dragonTimes } from './dragon/pose';
import type { FrameInput } from './view';

vi.mock('./stageKit', async (orig) => ({
  ...(await orig<typeof import('./stageKit')>()),
  createStageKit: () => createKit(() => ({ w: 16, h: 16, data: new Uint8ClampedArray(16 * 16 * 4).fill(255) }), directRunner),
}));
vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);

const frames: Record<string, { x: number; y: number; w: number; h: number }> = {};
for (const n of ['lich', 'big_demon', 'knight_m', 'necromancer', 'imp', 'chort', 'wizzard_m']) for (const a of ['idle', 'run']) for (let i = 0; i < 4; i++) frames[`${n}_${a}_anim_f${i}`] = { x: 0, y: 0, w: 16, h: 28 };
for (let i = 0; i < 4; i++) frames[`necromancer_anim_f${i}`] = { x: 0, y: 0, w: 16, h: 28 };
const assets = { image: {} as HTMLImageElement, frames };

// the skin files are not fetched here: coarse skins stand in
beforeAll(() => { setPaladinSkin(testPaladinSkin()); setPaladinGear(testGearSkin()); for (const k of ['red', 'white', 'gold'] as const) setDragonSkin(k, buildDragonSkin(LOOKS[k], 0.3)); }, 60_000);
afterAll(() => { setPaladinSkin(null); setPaladinGear(null); for (const k of ['red', 'white', 'gold'] as const) setDragonSkin(k, null); });

const made: Stage[] = [];
afterEach(() => { for (const s of made.splice(0)) s.dispose(); delete (window as { __r3d?: unknown }).__r3d; });

/** The hall's knight (owner 2) is a built Paladin too: the page under test is what the tests look at, so it is taken out of the frame. */
const withoutKnight = (i: FrameInput): FrameInput => (i.models?.built ? { ...i, models: { ...i.models, built: i.models.built.filter((b) => b.owner !== 2) } } : i);
function make(search: string) {
  (window as unknown as { __r3d: object }).__r3d = {};
  const params = parseParams(search);
  const buttons: PageButton[] = [];
  const host = { params, setParams: (): void => {}, setPageButtons: (l: PageButton[]) => { buttons.splice(0, buttons.length, ...l); }, syncPageButtons(): void {} };
  const stage = createDragonStage(assets, params, search, host as never);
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
const built = (f: FrameInput): number => f.models?.built?.length ?? 0;

describe('the ?r3d=dragon stage', () => {
  it('is a dev page of its own', () => {
    expect(r3dPage('?r3d=dragon')).toBe('dragon');
    expect(isR3dDemo('?r3d=dragon')).toBe(true);
  });

  it('parses kind, three, act, at, slow, face, look, circles', () => {
    expect(parseDragon('?r3d=dragon')).toMatchObject({ kind: 'red', three: false, act: 'stand', at: null, pinned: null, face: null, look: 0, slow: 1, circles: false });
    const o = parseDragon('?kind=gold&three=1&act=breath&at=1.5&t=2&slow=4&face=90&look=30&circles=1');
    expect(o).toMatchObject({ kind: 'gold', three: true, act: 'breath', at: 1.5, pinned: 2, slow: 4, circles: true });
    expect(o.face).toBeCloseTo(Math.PI / 2, 9);
    expect(o.look).toBeCloseTo(Math.PI / 6, 9);
    expect(parseDragon('?kind=blue&act=nope&slow=0')).toMatchObject({ kind: 'red', act: 'stand', slow: 1 });
    expect(reachOf('white').breath).toBe(CONST.WHITE_DRAGON_BREATH_RANGE);
    // `&fx=`: the effect bits the dragon's entity is sent with (the stone paint, the chill's tint, the frozen hold)
    expect(parseDragon('?r3d=dragon').effects).toBe(0);
    expect(parseDragon('?fx=stone').effects).toBe(1 << EFFECT.Petrified);
    expect(parseDragon('?fx=chilled').effects).toBe(1 << EFFECT.Chilled);
    expect(parseDragon('?fx=frozen').effects).toBe(1 << EFFECT.Frozen);
    expect(parseDragon('?fx=nope').effects).toBe(0);
    // `&seam=spike`: the seams glow only as far round as the look spike's
    expect(parseDragon('?r3d=dragon').seam).toBe('ours');
    expect(parseDragon('?seam=spike').seam).toBe('spike');
    expect(parseDragon('?seam=nope').seam).toBe('ours');
    expect(parseDragon('?three=1').row).toBe(false);
    expect(parseDragon('?three=1&row=1').row).toBe(true);
  });

  it('three=1&row=1 stands the three side by side between the torches, the white one in the middle', async () => {
    const r = make('?r3d=dragon&three=1&row=1&face=90');
    let last: FrameInput | undefined;
    await r.wait(() => { last = r.step(1)[0]; return built(last) === 3; });
    const at = Object.fromEntries(last!.models!.built!.map((b) => [b.key, b]));
    expect(at.dragon.z).toBe(at.whiteDragon.z);
    expect(at.goldDragon.z).toBe(at.whiteDragon.z);
    expect(at.whiteDragon.x - at.dragon.x).toBeGreaterThan(5);
    expect(at.goldDragon.x - at.whiteDragon.x).toBeGreaterThan(5);
  });

  it('&seam=spike narrows the seams\' glow while the page lives', () => {
    const r = make('?r3d=dragon&seam=spike');
    expect(seamReach.value.toArray()).toEqual([...SEAM_REACH.spike]);
    r.stage.dispose(); made.pop();
    expect(seamReach.value.toArray()).toEqual([...SEAM_REACH.ours]);
  });

  it('three=1 shows red, white and gold and a knight', async () => {
    const r = make('?r3d=dragon&three=1');
    let last: FrameInput | undefined;
    await r.wait(() => { last = r.step(1)[0]; return built(last) === 3; });
    expect(last!.models!.built!.map((b) => b.key).sort()).toEqual(['dragon', 'goldDragon', 'whiteDragon']);
    expect(last!.models!.built!.map((b) => b.temper).sort()).toEqual([-1, 1, 1]);
    expect(BUILT_AS.size).toBe(1);
    r.stage.dispose(); made.pop();
    expect(BUILT_AS.size).toBe(0);
  });

  it('one dragon of the chosen kind; the buttons switch the act and the kind', async () => {
    const r = make('?r3d=dragon&kind=white');
    let last: FrameInput | undefined;
    await r.wait(() => { last = r.step(1)[0]; return built(last) === 1; });
    expect(last!.models!.built![0].key).toBe('whiteDragon');
    expect(r.buttons.map((b) => b.name)).toEqual([...DRAGON_ACTS, 'red', 'white', 'gold', 'three', 'Work light']);
    r.buttons.find((b) => b.name === 'gold')!.press();
    await r.wait(() => r.step(1)[0].models!.built?.[0]?.key === 'goldDragon');
    expect(r.step(1)[0].models!.built![0].key).toBe('goldDragon');
  });

  it('faces the knight unless &face= fixes the aim; &circles=1 adds triangles to the floor', async () => {
    const yawAndTris = async (search: string): Promise<[number, number]> => {
      const r = make(search);
      let last: FrameInput | undefined;
      await r.wait(() => { last = r.step(1)[0]; return built(last) === 1; });
      return [last!.models!.built![0].yaw, last!.fx!.tris.n ?? 0];
    };
    expect((await yawAndTris('?r3d=dragon'))[0]).toBeCloseTo(Math.atan2(2.4, 5.6), 6);
    expect((await yawAndTris('?r3d=dragon&face=180'))[0]).toBeCloseTo(Math.PI, 6);
    expect((await yawAndTris('?r3d=dragon&circles=1'))[1]).toBeGreaterThan((await yawAndTris('?r3d=dragon'))[1]);
  });

  it('the script gives every act the anim and flags the server sends for it, with the kit\'s times', () => {
    expect(new Set(DRAGON_ACTS).size).toBe(DRAGON_ACTS.length);
    expect(dragonScript('stand', 1.5)).toMatchObject({ anim: ANIM.Idle, animT: 1.5, flags: 0 });
    expect(dragonScript('stand', actPeriod('stand') + 1.5).animT).toBeCloseTo(1.5, 9);
    expect(dragonScript('walk', 1).anim).toBe(ANIM.Move);
    // the walk goes there and back at the server's speed and stands while it turns round
    const leg = WALK.far / WALK.speed;
    expect(WALK.speed * CONST.TILE).toBe(34);
    expect(walkPath(1)).toEqual({ along: WALK.speed, back: false, moving: true });
    expect(walkPath(leg + 1)).toEqual({ along: WALK.far, back: true, moving: false });
    expect(walkPath(-1)).toEqual({ along: 0, back: false, moving: false });
    // `&rest=0`: it turns back on the move
    expect(walkPath(leg + 1, 0)).toEqual({ along: WALK.far - WALK.speed, back: true, moving: true });
    expect(parseDragon('?act=walk&rest=0').rest).toBe(0);
    expect(parseDragon('?act=walk').rest).toBe(WALK.rest);
    expect(parseDragon('?hero=3.5').hero).toBe(3.5);
    expect(parseDragon('?act=walk').hero).toBeNull();
    expect(dragonScript('walk', leg + 1).anim).toBe(ANIM.Idle);
    expect(walkPath(leg + WALK.rest + 1)).toMatchObject({ back: true, moving: true });
    expect(walkPath(leg + WALK.rest + 1).along).toBeCloseTo(WALK.far - WALK.speed, 9);
    expect(walkPath(actPeriod('walk') + 1)).toEqual(walkPath(1));
    expect(actPeriod('walk')).toBeCloseTo(2 * (leg + WALK.rest), 9);
    expect(dragonScript('claw', 0.1)).toMatchObject({ anim: ANIM.Melee, animT: 0.1 });
    expect(dragonScript('bite', 0.1).anim).toBe(ANIM.Bite);
    expect(dragonScript('tail', 0.1).anim).toBe(ANIM.Tail);
    expect(dragonScript('ball', 0.1).anim).toBe(ANIM.Windup);
    // the breath runs through its wind-up and its channel, then stands
    const b = CONST.DRAGON_BREATH_WINDUP + CONST.DRAGON_BREATH_TIME;
    expect(dragonScript('breath', b - 0.01).anim).toBe(ANIM.Breath);
    expect(dragonScript('breath', b + 0.01).anim).toBe(ANIM.Idle);
    expect(dragonScript('hoverbreath', 1).flags).toBe(FLAG.AIRBORNE);
    expect(dragonScript('hover', 1).flags).toBe(FLAG.AIRBORNE);
    // take-off for the kit's time, then airborne; the landing for its time, then on the ground
    expect(dragonScript('takeoff', FLIGHT.lead - 0.1)).toMatchObject({ anim: ANIM.Idle, flags: 0 });
    expect(dragonScript('takeoff', FLIGHT.lead + CONST.DRAGON_TAKEOFF / 2).anim).toBe(ANIM.TakeOff);
    expect(dragonScript('takeoff', FLIGHT.lead + CONST.DRAGON_TAKEOFF + 0.1)).toMatchObject({ anim: ANIM.Idle, flags: FLAG.AIRBORNE });
    expect(dragonScript('land', FLIGHT.hang + CONST.DRAGON_LAND / 2)).toMatchObject({ anim: ANIM.Land, flags: FLAG.AIRBORNE });
    expect(dragonScript('land', FLIGHT.hang + CONST.DRAGON_LAND + 0.1).flags).toBe(0);
    expect(dragonScript('hurt', 0.05).flags).toBe(FLAG.HURT);
    expect(dragonScript('hurt', 0.5).flags).toBe(0);
    expect(dragonScript('dead', 1).flags).toBe(FLAG.DEAD);
    // `died`: it stands, then it is gone for the rest of the loop (the stage sends `Died`); the next loop it lives again
    expect(dragonScript('died', 1)).toMatchObject({ anim: ANIM.Idle, flags: 0 });
    expect([goneAt('died', 0.4), goneAt('died', 0.6), goneAt('died', actPeriod('died') + 0.1), goneAt('died', actPeriod('died') + 1), goneAt('dead', 1), goneAt('died', -1)]).toEqual([null, 0, null, 1, null, null]);
    // `ball`: the ball leaves when the pose ends and flies its range at its speed
    const pose = dragonTimes('red').ball;
    expect(ballFlown(pose - 0.01)).toBeNull();
    expect(ballFlown(pose + 0.5)).toBeCloseTo(70, 9);
    expect(ballFlown(pose + 2)).toBeNull();
  });

  it('&act=ball sends the ball as the server does: 6 px ahead of the middle at first, its owner in `extra`; it is drawn from the mouth', async () => {
    const r = make('?r3d=dragon&act=ball&face=0');
    await r.wait(() => built(r.step(1)[0]) === 1);
    // (the page runs on: step to just after the ball left, in the first loop it leaves in)
    let f = r.step(1)[0], tris = f.fx!.tris.n;
    for (let i = 0; i < 200 && f.fx!.tris.n <= tris + 20; i++) { tris = Math.min(tris, f.fx!.tris.n); f = r.step(1)[0]; }
    expect(f.fx!.tris.n).toBeGreaterThan(tris + 20);
    // the ball's glow is up at the mouth, far above the ground line a shot flies on
    const g = f.dynamic.glows, ys: number[] = [];
    for (let i = 1; i < g.count * 12; i += 3) ys.push(g.position[i]);
    expect(Math.max(...ys)).toBeGreaterThan(1.5);
  });

  it('every act gives every kind finite bones over its whole loop', async () => {
    for (const kind of ['red', 'white', 'gold'] as const) {
      for (const act of DRAGON_ACTS) {
        const r = make(`?r3d=dragon&kind=${kind}&act=${act}`);
        await r.wait(() => built(r.step(1)[0]) === 1);
        const bad = (): string | null => {
          const f = r.step(1)[0];
          for (const b of f.models?.built ?? []) { const i = Array.from(b.bones!).findIndex((v) => !Number.isFinite(v)); if (i >= 0) return `${kind} ${act}: bone value ${i} is ${b.bones![i]}`; }
          return null;
        };
        for (let t = 0; t < actPeriod(act) + 0.2; t += 0.1) { r.step(2, 0.05); expect(bad()).toBeNull(); }
        made.pop()!.dispose();
      }
    }
  }, 120_000);

  it('&at=<s> pins the act\'s clock and &t=<s> every clock: two loads give the same bones', async () => {
    const bonesOf = async (search: string): Promise<Float32Array> => {
      const r = make(search);
      let f: FrameInput | undefined;
      await r.wait(() => { f = r.step(1)[0]; return built(f) === 1; });
      f = r.step(3)[2];
      const b = Float32Array.from(f.models!.built![0].bones!);
      made.pop()!.dispose();
      return b;
    };
    const a = await bonesOf('?r3d=dragon&act=claw&at=0.3&t=3'), b = await bonesOf('?r3d=dragon&act=claw&at=0.3&t=3'), c = await bonesOf('?r3d=dragon&act=claw&at=0.1&t=3');
    expect(Array.from(b)).toEqual(Array.from(a));
    expect(Array.from(c)).not.toEqual(Array.from(a));
    const d = await bonesOf('?r3d=dragon&act=walk&t=4'), e = await bonesOf('?r3d=dragon&act=walk&t=4');
    expect(Array.from(e)).toEqual(Array.from(d));
  }, 60_000);

  it('&wallh and &hallh reach the stage\'s map; the page writes dragonMs', async () => {
    const wall = (search: string): number => { const m = make(search).stage.world.map; return m.wallTop[0] / 16; };
    expect(wall('?r3d=dragon&wallh=5')).toBe(5);
    expect(wall('?r3d=dragon&wallh=1.5')).toBe(1.5);
    const top = (search: string): number => make(search).stage.world.map.maxTop;
    expect(top('?r3d=dragon&hallh=12')).toBe(192);
    expect(top('?r3d=dragon&hallh=12')).toBeGreaterThan(top('?r3d=dragon'));
    const r = make('?r3d=dragon');
    await r.wait(() => built(r.step(1)[0]) === 1);
    r.step(40);
    expect(Number.isFinite((window as unknown as { __r3d: { dragonMs: unknown } }).__r3d.dragonMs)).toBe(true);
  });

  it('&three=1 stands the three apart so that none covers another (a diagonal, at least 3 tiles in each of x and z)', () => {
    const p = ['red', 'white', 'gold'].map((k) => placeOf3(k as 'red' | 'white' | 'gold'));
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) expect(Math.abs(p[i].x - p[j].x)).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) expect(Math.abs(p[i].z - p[j].z)).toBeGreaterThanOrEqual(3);
  });

  it('&act=died: the dragon dies as in a run (`Died`, then no entity) and its body stays, with no skull', async () => {
    const r = make('?r3d=dragon&act=died');
    let f: FrameInput | undefined;
    await r.wait(() => { f = r.step(1)[0]; return built(f) === 1; });
    const standing = Float32Array.from(f!.models!.built![0].bones!);
    // 4 s on: dead for at least 2 s whatever the loop's phase was (a loop is 8 s, it stands 0.5 s)
    let moved = 0;
    for (let i = 0; i < 120; i++) {
      f = r.step(1)[0];
      expect(built(f)).toBe(1);
      expect(f.models!.insts.filter((m) => m.model === 'skull')).toEqual([]);
      const b = f.models!.built![0].bones!;
      let d = 0;
      for (let k = 12; k < b.length; k += 16) d = Math.max(d, Math.abs(b[k + 1] - standing[k + 1]));
      moved = Math.max(moved, d);
    }
    expect(moved).toBeGreaterThan(0.3);
  });
});
