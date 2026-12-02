// A chain of lagging links (a tail, hanging legs, a ponytail): pure, nothing here allocates per frame. Moved from the demon's wings (#486).

/** `maxDt`: a longer frame snaps; `step`: the longest step the springs take; `damping`: the default damping ratio of the links. */
export const CHAIN = { maxDt: 0.1, step: 1 / 120, damping: 0.8 };

/**
 * `links` holds [yaw, pitch] per link, `vel` their speeds. The first link follows the root, each other the one before, at `rates[i]`
 * 1/s (the last rate for the links beyond). `dt` 0 changes nothing; `dt` over `CHAIN.maxDt` snaps every link to the root.
 */
export function chainStep(links: Float32Array, vel: Float32Array, rootYaw: number, rootPitch: number, rates: readonly number[], dt: number, damping = CHAIN.damping): void {
  if (!(dt > 0)) return;
  const count = links.length;
  if (dt > CHAIN.maxDt) { for (let i = 0; i < count; i += 2) { links[i] = rootYaw; links[i + 1] = rootPitch; } vel.fill(0); return; }
  const n = Math.ceil(dt / CHAIN.step - 1e-6), h = dt / n, damp = 2 * damping;
  for (let s = 0; s < n; s++) for (let i = 0; i < count; i++) {
    const r = rates[Math.min(i >> 1, rates.length - 1)], to = i < 2 ? (i === 0 ? rootYaw : rootPitch) : links[i - 2];
    vel[i] += (r * r * (to - links[i]) - damp * r * vel[i]) * h;
    links[i] += vel[i] * h;
  }
}
