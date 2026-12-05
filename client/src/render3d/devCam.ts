// The dev pages' free camera (#526): wheel zoom, middle-button turn, WASD move, Home back. Input only: the host puts `DevCam.apply`
// between a page's camera and the view, so a page nobody touches draws exactly what its URL says.
import { keysToWorld, type Cam } from './camera';
import { wheelFactor } from './zoom';

/** The zoom range of `&zoom` and the panel's slider. */
export const ZOOM_MIN = 1, ZOOM_MAX = 48;
/** Pitch limits while turning by hand, degrees. */
export const PITCH_MIN = 15, PITCH_MAX = 89;
/** Degrees per CSS px of a middle-button drag. */
export const YAW_PER_PX = 0.4, PITCH_PER_PX = 0.3;
/** Fraction of the screen's width crossed per second by a held key. */
export const PAN_SCREENS_PER_S = 0.6;
/** The camera keys. */
export const PAN_KEYS: Record<string, [number, number]> = { KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0] };
export const RESET_KEY = 'Home';

export const clampZoom = (z: number): number => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));

/** A move of the target by the held keys over `dt` s, in tiles on the ground, relative to the camera's yaw (rad); `tilesAcross` is what the screen shows. */
export function panBy(yaw: number, keys: Iterable<string>, dt: number, tilesAcross: number): { x: number; z: number } {
  let ix = 0, iz = 0;
  for (const k of keys) { const m = PAN_KEYS[k]; if (m) { ix += m[0]; iz += m[1]; } }
  if (!ix && !iz) return { x: 0, z: 0 };
  const d = keysToWorld(yaw, ix, iz);
  const n = Math.hypot(d.x, d.z) || 1;
  const step = PAN_SCREENS_PER_S * tilesAcross * dt;
  return { x: (d.x / n) * step, z: (d.z / n) * step };
}

export class DevCam {
  /** The zoom the user turned the wheel to, null: the page's own. */
  zoom: number | null = null;
  /** Yaw and pitch added by dragging, rad. */
  dyaw = 0;
  dpitch = 0;
  /** The target once it stopped following the figure, null: following. */
  free: { x: number; z: number } | null = null;

  /** Whether the user has changed anything (no: `apply` and `zoomOf` hand the page's values back). */
  get touched(): boolean {
    return this.zoom !== null || this.dyaw !== 0 || this.dpitch !== 0 || this.free !== null;
  }

  zoomOf(page: number): number {
    return this.zoom === null ? page : this.zoom;
  }

  wheel(page: number, deltaY: number, deltaMode: number): void {
    this.zoom = clampZoom(this.zoomOf(page) * wheelFactor(deltaY, deltaMode));
  }

  drag(dxPx: number, dyPx: number, pitch: number): void {
    this.dyaw += (dxPx * YAW_PER_PX * Math.PI) / 180;
    const lo = (PITCH_MIN * Math.PI) / 180, hi = (PITCH_MAX * Math.PI) / 180;
    this.dpitch = Math.min(hi, Math.max(lo, pitch + this.dpitch - (dyPx * PITCH_PER_PX * Math.PI) / 180)) - pitch;
  }

  reset(): void {
    this.zoom = null;
    this.dyaw = this.dpitch = 0;
    this.free = null;
  }

  /** The page's camera with the user's change; `held` are the held key codes, `dt` s the frame, `tilesAcross` what the screen shows. */
  apply(cam: Cam, held: Iterable<string>, dt: number, tilesAcross: number): Cam {
    const yaw = cam.yaw + this.dyaw;
    const move = panBy(yaw, held, dt, tilesAcross);
    if (move.x || move.z) this.free ??= { x: cam.x, z: cam.z };
    if (this.free) { this.free.x += move.x; this.free.z += move.z; }
    return { ...cam, x: this.free?.x ?? cam.x, z: this.free?.z ?? cam.z, yaw, pitch: cam.pitch + this.dpitch };
  }
}
