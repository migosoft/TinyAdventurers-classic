// Revive (#221), client side: what the wire's `extra` of a fallen creature says, who is under the aim, who may be revived.
import { ANIM, CONST, FLAG } from '../generated/defs';
import type { EntSnap } from '../generated/EntSnap';
import type { RunStartInfo } from '../generated/RunStartInfo';
import { hitRadius } from '../sim/hitbox';
import { isPlayerKind } from './anim/defs';
import type { EntState } from './world';

/** The hit circle of a body for the revive pick: a monster's exported one, a hero's (no HITBOX row) like the server's `hit_radius(PLAYER_RADIUS)`. */
export const bodyHitRadius = (kind: number): number | null => hitRadius(kind) ?? (isPlayerKind(kind) ? Math.max(CONST.PLAYER_RADIUS, CONST.SHOT_MIN_RADIUS) : null);

/** Mirror of the server's `REVIVE_PICK_SLACK` (the pointer may miss the body's hit circle by this much). */
export const REVIVE_PICK_SLACK = 4;

/** `extra` of a `DEAD` creature: the ms left of its revive window (0: not revivable) ... */
export const windowMs = (extra: number): number => extra & 0xffff;
/** ... and the ms left of a hero's ritual over it (0: none). */
export const ritualMs = (extra: number): number => extra >>> 16;
export const secondsLeft = (ms: number): number => Math.ceil(ms / 1000);

export const isRevivable = (e: { flags: number; extra: number }): boolean => (e.flags & FLAG.DEAD) !== 0 && windowMs(e.extra) > 0;

/** The revivable fallen of `side` the aim point (x, y) is on (server `revive::target`): 'none' when no body is under it, 'far' when the nearest is beyond `radius` of `from`. */
export function reviveTarget(ents: Iterable<EntState>, x: number, y: number, side: number, radius: number, from: { x: number; y: number }): { ent: EntState } | 'none' | 'far' {
  let best: EntState | null = null;
  let bestD = Infinity;
  for (const e of ents) {
    const r = bodyHitRadius(e.kind);
    if (r === null || e.side !== side || !isRevivable(e)) continue;
    const d = Math.hypot(e.x - x, e.y - y);
    if (d <= r + REVIVE_PICK_SLACK && d < bestD) { best = e; bestD = d; }
  }
  if (!best) return 'none';
  return Math.hypot(best.x - from.x, best.y - from.y) > radius ? 'far' : { ent: best };
}

/** A living other hero of the party who has the ritual. */
function hasReviver(info: RunStartInfo, ents: readonly EntSnap[], you: number): boolean {
  return info.players.some((p) => p.ent !== you && p.revives && ents.some((e) => e[0] === p.ent && !(e[8] & FLAG.DEAD)));
}

/** The own body is revivable now, and a living hero with the ritual is there to do it. */
export function canBeRevived(info: RunStartInfo, ents: readonly EntSnap[], you: number): boolean {
  const own = ents.find((e) => e[0] === you);
  return !!own && isRevivable({ flags: own[8], extra: own[9] }) && hasReviver(info, ents, you);
}

/** Who runs the ritual over the own body: the living party hero in the channel pose nearest it (null: not found). */
export function ritualCaster(info: RunStartInfo, ents: readonly EntSnap[], you: number): string | null {
  const own = ents.find((e) => e[0] === you);
  if (!own) return null;
  let best: string | null = null;
  let bestD = Infinity;
  for (const p of info.players) {
    const e = p.ent === you ? undefined : ents.find((q) => q[0] === p.ent);
    if (!e || e[8] & FLAG.DEAD || e[5] !== ANIM.Channel) continue;
    const d = Math.hypot(e[2] - own[2], e[3] - own[3]);
    if (d < bestD) { best = p.name; bestD = d; }
  }
  return best;
}

/** What the view shows of one revivable body this frame: the window and ritual ms left (ticked down since the snapshot), and whether the pointer is on it. */
export interface FallenView { ms: number; ritual: number; lit: boolean }

/** The body fades out over the window's last second. */
export const fallenAlpha = (ms: number): number => Math.min(1, Math.max(0, ms / 1000));

/** Ticks the snapshot's ms down between snapshots: each body's `extra` is stamped when it changes (a new snapshot) and the time since is taken off. */
export class WindowClock {
  private readonly seen = new Map<number, { extra: number; at: number }>();

  /** Fills `out` with the revivable bodies of `ents` that still have time left; `lit`: the id under the pointer. */
  view(ents: Iterable<EntState>, nowS: number, lit: number | null, out: Map<number, FallenView>): void {
    out.clear();
    const live = new Set<number>();
    for (const e of ents) {
      if (!isRevivable(e)) continue;
      live.add(e.id);
      let s = this.seen.get(e.id);
      if (!s || s.extra !== e.extra) this.seen.set(e.id, (s = { extra: e.extra, at: nowS }));
      const gone = (nowS - s.at) * 1000;
      const ms = windowMs(e.extra) - (ritualMs(e.extra) > 0 ? 0 : gone); // the server freezes the window while a ritual runs
      if (ms > 0) out.set(e.id, { ms, ritual: Math.max(0, ritualMs(e.extra) - gone), lit: e.id === lit });
    }
    for (const id of this.seen.keys()) if (!live.has(id)) this.seen.delete(id);
  }
}

export const FALLEN_NAME = '#9a9a9a';
export const FALLEN_NAME_LIT = '#ffffff';

/** The name over a fallen body: "Mira 32 s", or "Mira being revived 4 s" while a ritual runs; grey, white under the pointer. */
export function fallenLabel(name: string, v: FallenView): { text: string; color: string } {
  const text = v.ritual > 0 ? `${name} being revived ${secondsLeft(v.ritual)} s` : `${name} ${secondsLeft(v.ms)} s`;
  return { text, color: v.lit ? FALLEN_NAME_LIT : FALLEN_NAME };
}
