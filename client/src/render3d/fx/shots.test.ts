import { newSmokeBuf } from './smoke';
import { beforeEach, describe, expect, it } from 'vitest';
import { KIND, MOVE_MODE } from '../../generated/defs';
import { TileMap } from '../../sim/map';
import { newFxBuf } from '../models/fx';
import { Effects3d, clearFxRegistry, type FxFrame } from './effects3d';
import { PROJECTILES } from '../../game/anim/defs';
import { launched, launchOf, registerShots, shotLook, shotTris } from './shots';
import { SHOT_LIFT } from '../camera';
import { FxTris } from './tris';
import type { DrawnFig, FxCtx, FxOut } from './types';

const cam = { x: 0, z: 0, pitch: 0.9, yaw: 0.3 };
const ctx: FxCtx = { cam, ax: { right: [Math.cos(0.3), 0, Math.sin(0.3)], up: [0, 1, 0] }, now: 1, detail: 1, ballDetail: 2, smokeTone: null };
const newOut = (): FxOut => ({ tris: new FxTris(5000), lit: new FxTris(100), glows: { position: [], uv: [], color: [], foot: [], n: 0 }, lights: [], smoke: newSmokeBuf() });
const dump = (T: FxTris): number[] => { const o = newFxBuf(); T.flush(o, cam, false); return o.position; };
const map = new TileMap(4, 4, new Uint8Array(16));
const frame = (now: number, o: Partial<FxFrame> = {}): FxFrame => ({
  ctx: { ...ctx, now }, figs: [], ents: new Map(), shots: [], hiddenShots: new Set(), snap: undefined, hidden: new Set(), you: 0, ownCast: null, ...o,
});

beforeEach(() => { clearFxRegistry(); registerShots(); });

describe('shots', () => {
  it('fire shot draws a ball at the shot', () => {
    const out = newOut();
    shotTris(out, ctx, KIND.FireBolt, 5, 0.5, 6, 0.4, 1, 3);
    const p = dump(out.tris);
    expect(p.length).toBeGreaterThan(0);
    let near = 0;
    for (let i = 0; i < p.length; i += 3) {
      const d = Math.hypot(p[i] - 5, p[i + 1] - 0.5, p[i + 2] - 6);
      expect(d).toBeLessThan(0.45);
      if (d < 0.3) near++;
    }
    // the ball (and most of the trail) lies within 0.3 tiles
    expect(near / (p.length / 3)).toBeGreaterThan(0.9);
    expect(out.glows.n).toBe(1);
  });

  it('frost shot points along its flight', () => {
    const out = newOut();
    const dir = 0.7;
    shotTris(out, ctx, KIND.FrostBolt, 5, 0.5, 6, dir, 1, 3);
    const p = dump(out.tris);
    const tx = 5 + Math.cos(dir) * 0.25, tz = 6 + Math.sin(dir) * 0.25;
    let best = 1e9;
    for (let i = 0; i < p.length; i += 3) best = Math.min(best, Math.hypot(p[i] - tx, p[i + 1] - 0.5, p[i + 2] - tz));
    expect(best).toBeLessThan(1e-4);
  });

  it('the frost orb and the frost ball are cold shots, the ball 1.6 times the orb', () => {
    expect(shotLook(KIND.FrostOrb)).toBe('cold');
    expect(shotLook(KIND.FrostBall)).toBe('cold');
    expect(shotLook(KIND.FireOrb)).toBe('fire');
    expect(PROJECTILES[KIND.FrostOrb].glow).toBe(PROJECTILES[KIND.FrostBolt].glow);
    expect(PROJECTILES[KIND.FrostBall].glow).toBe(PROJECTILES[KIND.FrostBolt].glow);
    // the crystal's tip is the farthest point ahead of the shot
    const tip = (kind: number): number => {
      const out = newOut();
      shotTris(out, ctx, kind, 5, 0.5, 6, 0, 1, 3);
      const p = dump(out.tris);
      let far = 0;
      for (let i = 0; i < p.length; i += 3) far = Math.max(far, p[i] - 5);
      return far;
    };
    expect(tip(KIND.FrostOrb)).toBeCloseTo(tip(KIND.FrostBolt), 6);
    expect(tip(KIND.FrostBall)).toBeCloseTo(1.6 * tip(KIND.FrostOrb), 6);
  });

  it('other glowing shots and gloom shots draw; frame shots do not', () => {
    for (const k of [KIND.Missile, KIND.ShadowBolt, KIND.GloomBolt, KIND.Judgement]) {
      const out = newOut();
      shotTris(out, ctx, k, 5, 0.5, 6, 0, 1, 3);
      expect(out.tris.n).toBeGreaterThan(0);
      expect(out.glows.n).toBe(1);
    }
    const out = newOut();
    shotTris(out, ctx, KIND.Arrow, 5, 0.5, 6, 0, 1, 3);
    expect(out.tris.n).toBe(0);
  });

  it('hidden shots draw nothing and visible ones come from the frame', () => {
    const fx = new Effects3d(map);
    const e = { id: 20, kind: KIND.Fireball, x: 40, y: 40, hp: 1, anim: 0, aim: 0, animMs: 0, flags: 0, extra: 0, effects: 0, side: 0, entangled: 0, mode: MOVE_MODE.Ground };
    const ents = new Map([[20, e]]);
    const a = newOut(); fx.frame(frame(1, { ents }), a);
    expect(a.tris.n).toBeGreaterThan(0);
    const b = newOut(); fx.frame(frame(1, { ents, hiddenShots: new Set([20]) }), b);
    expect(b.tris.n).toBe(0);
  });

  it('wall hit sparks end', () => {
    const fx = new Effects3d(map);
    fx.shotEnded({ shot: 1, kind: KIND.FireBolt, x: 40, y: 40, vx: 1, vy: 0, z: 8 }, 'wall', 1);
    const a = newOut(); fx.frame(frame(1.1), a);
    expect(a.tris.n).toBeGreaterThan(0);
    const b = newOut(); fx.frame(frame(1.5), b);
    expect(b.tris.n).toBe(0);
    expect(fx.records).toBe(0);
  });

  it('a card shot hitting a wall leaves nothing', () => {
    const fx = new Effects3d(map);
    fx.shotEnded({ shot: 1, kind: KIND.Arrow, x: 40, y: 40, vx: 1, vy: 0, z: 8 }, 'wall', 1);
    const a = newOut(); fx.frame(frame(1.1), a);
    expect(a.tris.n).toBe(0);
    expect(fx.records).toBe(0);
  });

  describe('a shot of a figure with a muzzle (the dragon\'s ball, #377)', () => {
    const muzzle: [number, number, number] = [9, 3, 5.5], owner = { x: 5, z: 5, muzzle };
    const AHEAD = 6 / 16;   // the server's spawn point: 6 px ahead of the body's middle (abilities.rs `spawn_shot`)
    const at = (d: number): number[] => [...launched(5 + AHEAD + d, 5, launchOf(0, owner), [0, 0, 0])];
    const reach = 2 * Math.hypot(muzzle[0] - 5 - AHEAD, muzzle[1] - SHOT_LIFT, muzzle[2] - 5);

    it('is born in the muzzle and is on its own path after twice the muzzle\'s distance', () => {
      const born = at(0);
      for (let i = 0; i < 3; i++) expect(born[i]).toBeCloseTo(muzzle[i], 9);
      expect(at(reach)).toEqual([5 + AHEAD + reach, SHOT_LIFT, 5]);
      expect(at(reach + 3)).toEqual([5 + AHEAD + reach + 3, SHOT_LIFT, 5]);
    });

    it('flies forward and down all the way: never back, never up', () => {
      let last = at(0);
      for (let d = 0.1; d <= reach + 0.2; d += 0.1) {
        const p = at(d);
        expect(p[0]).toBeGreaterThanOrEqual(last[0] - 1e-9);
        expect(p[1]).toBeLessThanOrEqual(last[1] + 1e-9);
        last = p;
      }
    });

    it('a shot without an owner in the frame, or of an owner without a muzzle, is drawn where it is', () => {
      expect(launchOf(0.3, undefined)).toBeNull();
      expect(launchOf(0.3, { x: 5, z: 5 })).toBeNull();
      expect([...launched(7, 6, null, [0, 0, 0])]).toEqual([7, SHOT_LIFT, 6]);
    });

    describe('keeps the offset it was fired with', () => {
      const shot = (d: number) => ({ id: 20, kind: KIND.DragonFireball, x: (5 + AHEAD + d) * 16, y: 80, hp: 1, anim: 0, aim: 0, animMs: 0, flags: 0, extra: (7 << 16) | 3, effects: 0, side: 0, entangled: 0, mode: MOVE_MODE.Ground });
      const still = { id: 7, x: 5, z: 5, muzzle } as unknown as DrawnFig;
      /** The drawn ball at each frame of a flight (8.75 tiles/s, 30 frames a second) from an owner that is `after(frame)` from the second frame on. */
      const flight = (after: (i: number) => DrawnFig | null, fx = new Effects3d(map)): number[][] => {
        const path: number[][] = [];
        for (let i = 0; i < 40; i++) {
          const out = newOut(), o = i === 0 ? still : after(i);
          fx.frame(frame(1 + i / 30, { ents: new Map([[20, shot((i * 8.75) / 30)]]), figs: o ? [o] : [] }), out);
          path.push(dump(out.tris));
        }
        return path;
      };
      const plain = flight(() => still);

      it('an owner that turns 90 degrees right after firing does not swing the ball', () => {
        // its mouth is now south of it instead of east
        const turned = { ...still, muzzle: [5.5, 3, 9] } as unknown as DrawnFig;
        expect(flight(() => turned)).toEqual(plain);
      });

      it('an owner whose head swings, or that walks, does not move the ball', () => {
        expect(flight((i) => ({ ...still, muzzle: [9 - 0.05 * i, 3 - 0.02 * i, 5.5 + 0.1 * i] } as unknown as DrawnFig))).toEqual(plain);
        expect(flight((i) => ({ ...still, x: 5 - 0.03 * i, z: 5 + 0.03 * i, muzzle: [9 - 0.03 * i, 3, 5.5 + 0.03 * i] } as unknown as DrawnFig))).toEqual(plain);
      });

      it('an owner that takes off, or is gone, right after firing does not lift or drop the ball', () => {
        expect(flight((i) => ({ ...still, muzzle: [9, 3 + 0.15 * i, 5.5] } as unknown as DrawnFig))).toEqual(plain);
        expect(flight(() => null)).toEqual(plain);
      });

      it('the still owner\'s ball does start in the muzzle and come down (the comparison is not of two shots on the ground line)', () => {
        const y = (p: number[]): number => { let s = 0; for (let i = 1; i < p.length; i += 3) s += p[i]; return s / (p.length / 3); };
        expect(y(plain[0])).toBeGreaterThan(2.5);
        expect(y(plain[39])).toBeLessThan(y(plain[0]) - 1.5);
      });

      it('a shot first seen without its owner stays on its own line when the owner comes into the frame', () => {
        const late = flight((i) => (i < 5 ? null : still), (() => { const fx = new Effects3d(map); fx.frame(frame(0.9, { ents: new Map([[20, shot(0)]]) }), newOut()); return fx; })());
        let top = 0;
        for (const p of late) for (let i = 1; i < p.length; i += 3) top = Math.max(top, p[i]);
        expect(top).toBeLessThan(1);
      });

      it('the launches are forgotten when the shot is gone: nothing is kept over a run', () => {
        const fx = new Effects3d(map);
        flight(() => still, fx);
        expect(fx.launches.size).toBe(1);
        fx.frame(frame(3, { figs: [still] }), newOut());
        expect(fx.launches.size).toBe(0);
        // a hundred shots, each gone again: still nothing
        for (let k = 0; k < 100; k++) {
          fx.frame(frame(4 + k, { ents: new Map([[100 + k, { ...shot(0), id: 100 + k }]]), figs: [still] }), newOut());
          expect(fx.launches.size).toBe(1);
        }
        fx.frame(frame(200), newOut());
        expect(fx.launches.size).toBe(0);
      });
    });

    it('the frame finds the owner by the shot\'s `extra` (owner id in its high half)', () => {
      const e = { id: 20, kind: KIND.DragonFireball, x: (5 + AHEAD) * 16, y: 80, hp: 1, anim: 0, aim: 0, animMs: 0, flags: 0, extra: (7 << 16) | 3, effects: 0, side: 0, entangled: 0, mode: MOVE_MODE.Ground };
      const figs = [{ id: 7, x: 5, z: 5, muzzle } as unknown as DrawnFig];
      const height = (o: Partial<FxFrame>): number => {
        const out = newOut();
        new Effects3d(map).frame(frame(1, { ents: new Map([[20, e]]), ...o }), out);
        const p = dump(out.tris);
        let y = 0;
        for (let i = 1; i < p.length; i += 3) y += p[i];
        return y / (p.length / 3);
      };
      expect(height({ figs })).toBeGreaterThan(2.5);
      expect(height({})).toBeLessThan(1);
      expect(height({ figs: [{ ...figs[0], id: 8 }] })).toBeLessThan(1);
    });
  });
});
