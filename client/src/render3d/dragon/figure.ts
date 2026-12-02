// The dragons as built figures (#377): the pose and the skeleton glued into `BuiltFigure.draw`. The body is a static skin loaded from a file
// (skinFile.ts), one per kind; a frame only places its bones and hands the matrices to the layer, which skins on the GPU. One memory per
// dragon: its own pose memory, bone set and matrices, so two dragons never share a buffer and a frame allocates nothing.
// Only `built.ts` imports this file. Its imports of `../built` are type-only (the registry there imports this file).
import { newBuiltBuf, type BuiltBuf, type BuiltDrawn, type BuiltFigure, type BuiltIn, type V3 } from '../built';
import { ANIM, CONST, EFFECT, HITBOX, KIND } from '../../generated/defs';
import { has } from '../../game/effectBits';
import type { BoneSet } from '../skin/bones';
import { onBone } from '../skin/bones';
import { restBuf } from '../skin/rest';
import { BONES, B, buildDragonSkin } from './body';
import { LOOKS, type DragonKind } from './look';
import { PALETTE } from './paintSkin';
import { dragonPose, newDragonMem, restPose, type DragonMem } from './pose';
import { dragonBones, placeDragon, placeOf, restPoints } from './skeleton';
import { dragonSkin } from './skinFile';

/** The gold dragon is this much bigger than the red one (it has no server kind: the page and the design give it its size). */
export const GOLD_SIZE = LOOKS.gold.size;
const KEYS: Record<DragonKind, string> = { red: 'dragon', white: 'whiteDragon', gold: 'goldDragon' };
/** The cell of the coarse skin that makes the lamp's outline (units). */
const REST_CELL = 0.06;

/** The exported size of the kind against the model's (the model is built at the red size: one unit is one tile of the red dragon). */
const sizeOf = (k: DragonKind): number => (k === 'red' ? CONST.RED_DRAGON_SIZE : k === 'white' ? CONST.WHITE_DRAGON_SIZE : GOLD_SIZE * CONST.RED_DRAGON_SIZE);
/** The server's hit cylinder of the kind (game px); gold's is the red one's, scaled. */
const hitOf = (k: DragonKind): { r: number; h: number } => {
  const red = HITBOX[KIND.RedDragon];
  if (k === 'red') return red;
  return k === 'white' ? HITBOX[KIND.WhiteDragon] : { r: red.r * GOLD_SIZE, h: red.h * GOLD_SIZE };
};
/** Game px per builder unit: 16 px at the red size, in step with the server's size. */
export const unitOf = (k: DragonKind): number => (CONST.TILE * sizeOf(k)) / CONST.RED_DRAGON_SIZE;

/** Where `BuiltDrawn.paint` holds what the paint reads (three uniforms of four floats: paintSkin.ts `PoseUniforms`). Slot `life.y` (the breath, written every frame) is read by no shader: a spare. */
export const PAINT_OF = { clock: 0, breathe: 1, billow: 2, alive: 3, belly: 4, throat: 5, mouth: 6, eyes: 7, gazeX: 8, gazeY: 9, foldL: 10, foldR: 11 } as const;

/** The reach in tiles of the chest's and the mouth's light per unit of the kind's size (`sizeOf`: 7.5 red, 6 white, 8.625 gold). */
const LIGHT_REACH = 3;

const v3 = (): V3 => [0, 0, 0];

interface DragonFigMem { mem: DragonMem; set: BoneSet; bones: Float32Array; drawn: BuiltDrawn; built: boolean }

function newMem(kind: DragonKind): () => DragonFigMem {
  return () => {
    const bones = new Float32Array(BONES * 16);
    const mouth = v3();
    const drawn: BuiltDrawn = {
      // (its head bears the smoke or the fog of fx/dragonFx.ts)
      air: 'dragon',
      body: newBuiltBuf(0, 0), glow: null, levels: [0, 1, 1, 0], yaw: 0, lift: 0, bones, temper: kind === 'white' ? -1 : 1, paint: new Float32Array(12),
      // the figure's size: its wind-up smoke and air effects (fx/dragonFx.ts) scale by it
      breath: sizeOf(kind),
      // (its ball leaves the mouth)
      anchors: { hand: v3(), mouth, muzzle: mouth, chest: v3(), eyes: v3(), eyeL: v3(), eyeR: v3(), vents: [v3(), v3(), v3(), v3()] },
      // its lights have the colour of its fire and reach as far as its size asks (LIGHT_REACH tiles per unit of size)
      halos: [], magic: { gem: 0, flare: 0, chest: 0, mouth: 0, r: LIGHT_REACH * sizeOf(kind), rgb: PALETTE[kind].fire },
    };
    return { mem: newDragonMem(kind, CONST.TILE / unitOf(kind)), set: dragonBones(kind), bones, drawn, built: false };
  };
}

function drawOf(kind: DragonKind): BuiltFigure['draw'] {
  const p = restPoints(LOOKS[kind]), eyeR: V3 = [-p.eye[0], p.eye[1], p.eye[2]], eyes: V3 = [0, p.eye[1], p.eye[2]], hand = placeOf(kind, 'toesFR'), handL = placeOf(kind, 'toesFL');
  // where the smoke leaves: the nostrils, and the corners of the mouth (3.4 px of the head behind the mouth's point, 1.6 px out; one px as paintSkin.ts takes it)
  const px = p.eye[0] / 2.02, corner = (sg: number): V3 => [sg * 1.6 * px, p.mouth[1] + 0.15 * px, p.mouth[2] - 3.4 * px];
  const vents: V3[] = [p.nostril, [-p.nostril[0], p.nostril[1], p.nostril[2]], corner(1), corner(-1)];
  return (s: BuiltIn, dt: number, memory: unknown): BuiltDrawn => {
    const m = memory as DragonFigMem, d = m.drawn, a = d.anchors;
    const held = has(s.effects, EFFECT.Petrified) || has(s.effects, EFFECT.Frozen);
    const pose = dragonPose(s, dt, m.mem);
    // a held pose is the one the matrices already show
    if (!(held && m.built)) {
      placeDragon(m.set, pose, m.bones);
      m.built = true;
      const b = m.bones;
      // the hand is the forefoot that rakes (the claws alternate)
      if (m.mem.side > 0) onBone(b, B.toesFL, handL, a.hand); else onBone(b, B.toesFR, hand, a.hand);
      onBone(b, B.jaw, p.mouth, a.mouth!); onBone(b, B.trunk2, p.chest, a.chest!);
      onBone(b, B.skull, p.eye, a.eyeL!); onBone(b, B.skull, eyeR, a.eyeR!); onBone(b, B.skull, eyes, a.eyes!);
      for (let k = 0; k < 4; k++) onBone(b, k < 2 ? B.skull : B.jaw, vents[k], a.vents![k]);
      // what the paint reads; a held dragon keeps what it showed (its clock stands: `dragonPose`)
      const w = d.paint!, O = PAINT_OF, g = pose.glow;
      w[O.clock] = m.mem.t; w[O.breathe] = pose.breathe; w[O.billow] = pose.billow; w[O.alive] = pose.alive;
      w[O.belly] = g[0]; w[O.throat] = g[1]; w[O.mouth] = g[2]; w[O.eyes] = g[3];
      // the room is lit by what glows on the body: the belly's fire and the mouth's
      d.magic.chest = w[O.belly]; d.magic.mouth = w[O.mouth];
      w[O.gazeX] = pose.gaze[0]; w[O.gazeY] = pose.gaze[1];
      w[O.foldL] = pose.wings[0].hand.fold; w[O.foldR] = pose.wings[1].hand.fold;
    }
    d.yaw = m.mem.face;
    d.lift = pose.lift;
    return d;
  };
}

/** How far the skin stands above the skull's joint and above the shoulders' (builder units: the shapes' half heights there). */
const OVER = { skull: 0.3, withers: 0.62 } as const;
/** The standing dragon's heights in builder units: the top of its head and of its back at the withers (horns and spines not counted). */
export function standing(kind: DragonKind): { head: number; back: number } {
  const set = dragonBones(kind), mem = newDragonMem(kind, CONST.TILE / unitOf(kind));
  placeDragon(set, dragonPose({ anim: ANIM.Idle, animT: 0, effects: 0, flags: 0, aim: 0, look: null, x: 0, z: 0 }, 0, mem), new Float32Array(BONES * 16));
  return { head: set.wp[B.skull * 3 + 1] + OVER.skull, back: set.wp[B.shoulders * 3 + 1] + OVER.withers };
}

const rested = new Map<DragonKind, BuiltBuf>();
/** The coarse skin at rest, skinned on the CPU once: the lamp outline's shape (called by the atlas script, never at load). */
function restOf(kind: DragonKind): () => BuiltBuf {
  return () => {
    let r = rested.get(kind);
    if (!r) {
      const skin = buildDragonSkin(LOOKS[kind], REST_CELL), bones = new Float32Array(BONES * 16);
      placeDragon(dragonBones(kind), restPose(kind), bones);
      rested.set(kind, (r = restBuf([skin.body, skin.wing, skin.hard], bones)));
    }
    return r;
  };
}

/** The figure of a dragon kind: keys `dragon`, `whiteDragon`, `goldDragon`. White and gold share the red one's outline frame, drawn at their own size (`outlineScale`). */
export function dragonFigure(kind: DragonKind): BuiltFigure {
  const hit = hitOf(kind), unit = unitOf(kind), top = standing(kind).head * unit;
  return {
    key: KEYS[kind], picture: null,
    ...(kind === 'red' ? {} : { outline: 'dragon', outlineScale: unit / unitOf('red') }),
    // the model's own standing head height, not the server's hit height (the bar, the status marks and the muzzle hang on it)
    unit, top, hem: hit.r, lies: true,
    // its paw and its tail sweep the floor: the swoosh lies there, under the body, where the blow lands
    floorSwing: true,
    newMem: newMem(kind), draw: drawOf(kind), rest: restOf(kind),
    // starts loading this kind's skin (once) and says when it is there
    ready: () => dragonSkin(kind) !== null,
  };
}
export const DRAGON_FIGURES: Record<DragonKind, BuiltFigure> = { red: dragonFigure('red'), white: dragonFigure('white'), gold: dragonFigure('gold') };
