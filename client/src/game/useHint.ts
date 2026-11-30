// What E would do from the hero's spot, for the key cap: wake a sleeping teammate, talk to a neutral
// creature, or use a barrel, torch or closed chest. The server's `act` takes them in this order.
import { CONST, EFFECT, FLAG, KIND, SIDE } from '../generated/defs';
import { FIGURES, isPlayerKind } from './anim/defs';
import { inUseReach } from '../sim/water';
import { has } from './effectBits';
import type { EntState } from './world';

export interface UseHint {
  ent: EntState;
  /** The words next to the key: null for the bare cap (barrels and torches). */
  label: 'Wake' | 'Talk' | null;
}

/** The height of the hero and of anything else for the use reach: 0 or `UNDER_DEPTH`. */
export interface UseHeights {
  me: number;
  of: (e: EntState) => number;
}

/** A neutral creature that is not wild or dead (before the `unwilling` check). */
export const talkable = (e: EntState): boolean => !!FIGURES[e.kind] && !isPlayerKind(e.kind) && e.side === SIDE.Neutral && !(e.flags & (FLAG.DEAD | FLAG.WILD));

/** The nearest thing in the first group that has one within `CONST.USE_REACH`, or null. `unwilling`: creatures that refuse to talk (#161). `heights`: how deep each stands (`UNDER_DEPTH` when under water), the reach is 3D (#459). */
export function pickUseHint(ents: Iterable<EntState>, me: number, px: number, py: number, unwilling: ReadonlySet<number>, heights: UseHeights): UseHint | null {
  const list = [...ents];
  const nearest = (label: UseHint['label'], pick: (e: EntState) => number | null): UseHint | null => {
    let best: UseHint | null = null;
    let bestGap = Infinity;
    for (const e of list) {
      const r = pick(e);
      if (r === null) continue;
      const gap = Math.hypot(e.x - px, e.y - py) - CONST.PLAYER_RADIUS - r;
      if (gap < bestGap && inUseReach(gap, heights.of(e) - heights.me)) (bestGap = gap), (best = { ent: e, label });
    }
    return best;
  };
  return (
    // A sleeping teammate in reach is woken first (like the server).
    nearest('Wake', (e) => (e.id !== me && isPlayerKind(e.kind) && !(e.flags & FLAG.DEAD) && has(e.effects, EFFECT.Sleep) ? CONST.PLAYER_RADIUS : null)) ??
    // Then a neutral creature is talked to (objects are sent with side 0 too, but have no figure).
    nearest('Talk', (e) => (talkable(e) && !unwilling.has(e.id) ? (FIGURES[e.kind]?.baseR ?? 6) : null)) ??
    nearest(null, (e) => (e.kind === KIND.Barrel && e.anim < 2 ? CONST.BARREL_RADIUS : e.kind === KIND.Torch ? CONST.TORCH_RADIUS : e.kind === KIND.Chest && e.anim === 0 ? CONST.CHEST_RADIUS : null))
  );
}
