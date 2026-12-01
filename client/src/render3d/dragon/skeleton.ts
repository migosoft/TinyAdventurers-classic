// The dragon's skeleton in the view (#377): each kind's bone set (names and parents are shared, places are the kind's own: `boneDefs(look)`)
// and the placing of its bones. In task 9 only the rest pose: every bone stays at its bind place.
import { boneSet, placeChain, type BoneSet } from '../skin/bones';
import type { V } from '../skin/sdf';
import { B, boneDefs, restPoints } from './body';
import { LOOKS, type DragonKind } from './look';
import type { DragonPose } from './pose';

const defsOf = new Map<DragonKind, ReturnType<typeof boneDefs>>();
/** The kind's bones with their bind places (made once, shared: never changed). */
export function defsFor(kind: DragonKind): ReturnType<typeof boneDefs> {
  let d = defsOf.get(kind);
  if (!d) defsOf.set(kind, (d = boneDefs(LOOKS[kind])));
  return d;
}
/** The bind place of a named bone of the kind. */
export const placeOf = (kind: DragonKind, bone: string): V => defsFor(kind)[B[bone]][2];
export { restPoints };

/** A bone set of the kind of its own (its scratch tables are written by every placing). */
export const dragonBones = (kind: DragonKind): BoneSet => boneSet(defsFor(kind));

/** Builder units to the withers (the shoulders) of the red dragon at rest. */
export const DRAGON = { withers: placeOf('red', 'shoulders')[1] };

/** Places every bone: `out` (BONES x 16) holds the matrices. In this task the rest pose, whatever the pose. */
export function placeDragon(bones: BoneSet, _pose: DragonPose, out: Float32Array): void {
  placeChain(bones, (_b, o) => { o.fill(0); o[0] = o[4] = o[8] = 1; }, out);
}
