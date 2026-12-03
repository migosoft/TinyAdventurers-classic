// Cloth on a human figure (#486): capes, hair and skirt panels as chains of lagging links on `chainStep` (../skin/chain.ts).
// Pure, allocates nothing per call.
import { chainStep } from '../skin/chain';

const cap = (x: number, most: number): number => (x > most ? most : x < -most ? -most : x);

/**
 * One chain's step. `links` holds [yaw, pitch] per link (rad off its hanging rest: yaw + to the figure's left, pitch + back), `vel`
 * their speeds. The root's target is (`rootYaw`, `rootPitch`): what the figure's pose asks, plus what the air does, `o.drag` times the
 * body's speed (`o.ahead`, `o.aside`: units/s forward and to its right; cloth trails) and `o.wind` (rad, the caller's idle sway).
 * No link swings further forward than `o.floor` (rad of pitch; the body is there). `dt` 0 changes nothing, a long frame snaps (`chainStep`).
 */
export function clothStep(links: Float32Array, vel: Float32Array, rootYaw: number, rootPitch: number, rates: readonly number[], dt: number,
  o: { wind: number; drag: number; ahead: number; aside: number; damping?: number; floor?: number; most?: number }): void {
  const most = o.most ?? 1.2;
  // (sideways the cloth trails half as far: it lies against the body's side)
  chainStep(links, vel, cap(rootYaw + 0.5 * o.drag * o.aside + o.wind, most), cap(rootPitch + o.drag * o.ahead, most), rates, dt, o.damping);
  if (o.floor === undefined) return;
  for (let i = 1; i < links.length; i += 2) if (links[i] < o.floor) { links[i] = o.floor; if (vel[i] < 0) vel[i] = 0; }
}
