// The dragon's pose (#377): a shell in task 9, the rest pose whatever the input; tasks 10 to 12 fill it.
import type { BuiltIn } from '../built';

export interface DragonPose {
  /** Builder units the body hangs above its foot. */
  lift: number;
}
/** What one dragon keeps between frames: its facing (world rad), its clock (s) and the pose `dragonPose` fills in place. */
export interface DragonMem { face: number; t: number; pose: DragonPose }

export const restPose = (): DragonPose => ({ lift: 0 });
export const newDragonMem = (): DragonMem => ({ face: 0, t: 0, pose: restPose() });

/** The pose of this frame, written into the memory's own pose. shortcut: the facing is the server's aim, not eased, until task 10. */
export function dragonPose(s: BuiltIn, dt: number, m: DragonMem): DragonPose {
  m.face = s.aim;
  m.t += dt;
  m.pose.lift = 0;
  return m.pose;
}
