// The wheel zoom: limits, notch size, the glide and the label scale.

import type { BossId } from '../generated/BossId';
import { pickZoom } from './quality';

/** Tiles across x down of the view at the farthest zoom. */
export const FAR_TILES: readonly [number, number] = [28, 17.7];
/** Tiles across x down at the closest zoom. */
export const NEAR_TILES: readonly [number, number] = [6, 3.8];
/** Zoom factor per wheel notch. */
export const NOTCH = 1.12;
/** deltaMode 0: px per notch; deltaMode 1: 3 lines per notch; deltaMode 2: 1 page per notch. */
export const NOTCH_PX = 100;
/** Time constant of the glide, in s. */
export const GLIDE_TAU = 0.05;
export const LABEL_MIN = 0.75, LABEL_MAX = 1.3;

/** The zoom range for a w x h canvas, widened to hold the start zoom. */
export function zoomLimits(w: number, h: number, start: number): { min: number; max: number } {
  const min = Math.max(w / (16 * FAR_TILES[0]), h / (16 * FAR_TILES[1]));
  const max = Math.min(w / (16 * NEAR_TILES[0]), h / (16 * NEAR_TILES[1]));
  return { min: Math.min(min, start), max: Math.max(max, start) };
}

/** The zoom factor of one wheel event; above 1 for deltaY < 0 (closer). */
export function wheelFactor(deltaY: number, deltaMode: number): number {
  const unit = deltaMode === 1 ? 3 : deltaMode === 2 ? 1 : NOTCH_PX;
  return NOTCH ** (-deltaY / unit);
}

/** The zoom the overlay labels are sized for: they follow the square root of the zoom change, within limits. */
export function labelZoom(zoom: number, start: number): number {
  const r = Math.min(LABEL_MAX, Math.max(LABEL_MIN, Math.sqrt(zoom / start)));
  return start * r;
}

/** A camera cue (#377): an ease of the zoom out, once. */
export interface ZoomCue {
  /** The view shows at least this many tiles across. */
  tiles: number;
  /** Seconds of the ease. */
  secs: number;
}

/** The cue of each boss when it wakes; a boss not listed has none. */
export const BOSS_CUE: Partial<Record<BossId, ZoomCue>> = {
  RedDragon: { tiles: 24, secs: 1.5 },
  WhiteDragon: { tiles: 24, secs: 1.5 },
};

/** The cue for a snapshot's boss bar: `seen` is whether the snapshot before had one (null: this is the first one, so a run joined mid-fight gets none). */
export function wakeCue(seen: boolean | null, kind: BossId | undefined): ZoomCue | undefined {
  return seen === false && kind ? BOSS_CUE[kind] : undefined;
}

export class WheelZoom {
  // Both are ratios to the start zoom.
  private target = 1;
  private shown = 1;
  /** A cue asked for, taken up at the next frame (it needs the canvas size). */
  private pending: ZoomCue | null = null;
  /** The ease that runs: from (log ratio), seconds so far and in all; the end is `target`. */
  private ease: { from: number; t: number; secs: number } | null = null;

  /** Eases the zoom out to show `c.tiles` across; never in. A wheel turn ends it. */
  cue(c: ZoomCue): void {
    this.pending = c;
  }

  wheel(deltaY: number, deltaMode: number): void {
    if (this.ease || this.pending) {
      this.ease = this.pending = null;
      this.target = this.shown;
    }
    this.target *= wheelFactor(deltaY, deltaMode);
    // Notches in and out multiply to 1 only up to rounding: snap, so the start zoom (a whole one) comes back exactly.
    if (Math.abs(Math.log(this.target)) < 1e-9) this.target = 1;
  }

  /** Advances the glide by dt (s) and returns this frame's zoom for a w x h canvas. */
  frame(dt: number, w: number, h: number): number {
    const start = pickZoom(w, h);
    const l = zoomLimits(w, h, start);
    this.target = Math.min(l.max / start, Math.max(l.min / start, this.target));
    if (this.pending) {
      const end = Math.max(l.min / start, w / (16 * this.pending.tiles) / start);
      this.target = Math.min(this.target, end);
      this.ease = { from: Math.log(this.shown), t: 0, secs: this.pending.secs };
      this.pending = null;
    }
    if (this.ease) {
      const e = this.ease;
      e.t += dt;
      const k = e.secs > 0 ? Math.min(1, e.t / e.secs) : 1;
      if (k >= 1) {
        this.shown = this.target;
        this.ease = null;
      } else this.shown = Math.exp(e.from + (Math.log(this.target) - e.from) * k * k * (3 - 2 * k));
      return this.shown * start;
    }
    const d = Math.log(this.target) - Math.log(this.shown);
    if (Math.abs(d) < 1e-4) this.shown = this.target;
    else this.shown = Math.exp(Math.log(this.shown) + d * (1 - Math.exp(-dt / GLIDE_TAU)));
    return this.shown * start;
  }
}
