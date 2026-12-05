// The Elven Ranger as a built figure (#486): glues the stance, the human skeleton and the gear into `BuiltFigure.draw`. The body is a static
// skin loaded from a file (skinFile.ts) and the gear another (gear/skinFile.ts); a frame only places the bones (`standStance`, `placeHuman`,
// `placeGear`) and hands the matrices to the layer, which skins on the GPU. One memory per Ranger, so a frame allocates nothing.
// `built.ts` imports this file, and so do `view.ts` and the dev page's stage (for `RANGER_DEV`, `RANGER`). Its import of `../built` is a cycle that is safe only
// because it is used lazily: every importer must load `./built` first (`view.ts` and the stage do).
import { CONST } from '../../generated/defs';
import { newBuiltBuf, type BuiltBuf, type BuiltDrawn, type BuiltFigure, type BuiltIn, type V3 } from '../built';
import { gearSkin } from '../gear/skinFile';
import { BOW } from '../gear/shapes';
import { bladeGear, rangedGear, type BladeKey } from '../gear/table';
import { placeHuman, type HumanPose } from '../human/skeleton';
import { onBone } from '../skin/bones';
import { CLOTH, stepCloth, type ClothFrame } from '../skin/cloth';
import { CLOTH_DEV } from '../skin/clothDev';
import { restBuf } from '../skin/rest';
import { B, BONES, FACE, GEAR_BASE, HOOD_BIT, RANGER_TOP, RANGER_UNIT, RIG } from './body';
import { RANGER_COLLIDERS, RANGER_PIECES, rangerOn } from './cloth';
import { PAINT_OF } from './paint';
import { PALM_L, newRangerMotion, placeGear, rangerPose, standStance, styleOf, type RangerMotion } from './pose';
import { rangerSkin } from './skinFile';

/** `unit`: game px per builder unit (the crown is 18 px); `top`, `hem`: game px; `outline`: game px the dev page's hull stands out. */
export const RANGER = { unit: RANGER_UNIT, top: RANGER_TOP, hem: 6, outline: 0.5 } as const;
/** What the dev page forces over the weapons `BuiltIn` carries: the ranged weapon (null: none), the blade, the hull (`&outline=1`) and the hood, worn up unless `&hood=0`. Undefined: the default loadout (bow and Rapier). */
export const RANGER_DEV: { outline: boolean; hood: boolean; ranged: 'bow' | 'longbow' | null | undefined; melee: 'rapier' | 'knife' | undefined } = { outline: false, hood: true, ranged: undefined, melee: undefined };
const DRAWN: { ranged: 'bow' | 'longbow' | null; blade: BladeKey } = { ranged: 'bow', blade: 'rapier' };
/** The weapons a Ranger is drawn with: what the dev page forces, else what its weapon frames say (`BuiltIn.weapon`, `.meleeWeapon`; the defaults are the class's own loadout, bow and Rapier). The object is reused. */
export function weaponsDrawn(weapon: string | undefined = 'weapon_bow', melee: string | undefined = 'weapon_duel_sword'): typeof DRAWN {
  DRAWN.ranged = RANGER_DEV.ranged === undefined ? rangedGear(weapon, melee) : RANGER_DEV.ranged;
  DRAWN.blade = RANGER_DEV.melee ?? bladeGear(melee);
  return DRAWN;
}

const at = (name: string): V3 => { const a = RIG.bs.at, i = B[name] * 3; return [a[i], a[i + 1], a[i + 2]]; };
const v3 = (): V3 => [0, 0, 0];
// bind points the anchors ride on (builder frame): the right hand (the blade's), the chest, the middle of the eyes
const HAND = at('handR'), CHEST = at('chest'), EYES: V3 = [0, FACE.eyeL[1], FACE.eyeL[2]];

/** What one Ranger keeps between frames: its pose, bone matrices and what `draw` hands back (`paint`: `PAINT_OF`). */
interface RangerMem { motion: RangerMotion; pose: HumanPose; bones: Float32Array; drawn: BuiltDrawn; t: number; gear: Parameters<typeof placeGear>[2]; frame: ClothFrame; wind: [number, number] }

function newMem(): RangerMem {
  const bones = new Float32Array(BONES * 16);
  const drawn: BuiltDrawn = {
    body: newBuiltBuf(0, 0), glow: null, levels: [0, 0, 0, 0], yaw: 0, bones, paint: Float32Array.of(0, 1, 0, 0), show: 0,
    anchors: { hand: v3(), eyes: v3(), chest: v3(), muzzle: v3() }, halos: [], magic: { gem: 0, flare: 0 },
  };
  const motion = newRangerMotion();
  const frame: ClothFrame = { bones, x: 0, z: 0, yaw: 0, k: CONST.TILE / RANGER_UNIT, dt: 0, held: false, hips: B.hips, ground: true, surface: null, wind: null, up: 0, on: 0 };
  return { motion, pose: motion.pose, bones, drawn, t: 0, gear: { ranged: null, blade: 'rapier', draw: 0, inHand: false, arrow: false }, frame, wind: [0, 0] };
}

function draw(s: BuiltIn, dt: number, memory: unknown): BuiltDrawn {
  const m = memory as RangerMem, d = m.drawn, a = d.anchors, b = m.bones;
  const { ranged, blade } = weaponsDrawn(s.weapon, s.meleeWeapon);
  const mv = rangerPose(s, dt, m.motion, ranged, styleOf(blade), b), act = m.motion.act;
  m.gear.ranged = ranged; m.gear.blade = blade; m.gear.draw = act.draw; m.gear.arrow = act.arrow; m.gear.inHand = act.inHand; m.gear.back = act.back; m.gear.ground = act.ground; m.gear.rest = act.rest;
  d.paint![PAINT_OF.cast] = act.glow;
  d.show = placeGear(RIG, b, m.gear) | (RANGER_DEV.hood ? HOOD_BIT : 0);
  // the cloak and the skirt panels, last: the solver writes their bones from the placed pose and gear (#524)
  const f = m.frame;
  f.x = s.x; f.z = s.z; f.yaw = mv.face; f.dt = dt > 0 ? dt : 0; f.held = mv.held; f.ground = mv.fall < 0.5 && mv.afloat < 0.5;
  f.surface = s.depth ? s.depth * f.k : null; f.up = CLOTH.fallAir * mv.fall; f.on = rangerOn(blade, ranged !== null && act.back > 0.5);
  f.wind = s.wind ? (m.wind[0] = s.wind[0] * f.k, m.wind[1] = s.wind[1] * f.k, m.wind) : null;
  for (let i = 0; i < RANGER_PIECES.length; i++) {
    stepCloth(RANGER_PIECES[i], m.motion.cloth[i], RANGER_COLLIDERS, f);
    if (CLOTH_DEV.dbg) CLOTH_DEV.seen.push({ piece: RANGER_PIECES[i], state: m.motion.cloth[i], cs: RANGER_COLLIDERS, f });
  }
  onBone(b, B.handR, HAND, a.hand); onBone(b, B.chest, CHEST, a.chest!); onBone(b, B.head, EYES, a.eyes!);
  // the muzzle is the bow's arrow rest; with no ranged weapon the bow's slots are not placed, so it is the left palm point on the hand (the shoot task decides what it is then)
  if (ranged) onBone(b, GEAR_BASE, BOW[ranged].rest, a.muzzle!); else onBone(b, B.handL, PALM_L, a.muzzle!);
  // frozen or stone: the paint's clock holds with the pose
  if (!mv.held) m.t += dt;
  d.paint![PAINT_OF.clock] = m.t;
  // the figure's yaw is its legs' heading; the trunk turns from it to the aim
  d.yaw = mv.face;
  return d;
}

let rested: BuiltBuf | null = null;
/**
 * The body, head, hair, clothes, leather and mantle (no cloak, no hood) skinned on the CPU by the standing stance, once: the lamp outline's
 * shape. It is read at build time (the atlas script sets the skin from the exported Blender files first, scripts/model-frames.ts; the
 * game's bundle holds no JSON); empty without a skin.
 */
function rest(): BuiltBuf {
  if (rested) return rested;
  const skin = rangerSkin();
  if (!skin) return newBuiltBuf(0, 0);
  const mem = newMem();
  standStance(mem.pose, true);
  placeHuman(RIG, mem.pose, mem.bones);
  return (rested = restBuf([skin.body, skin.head, skin.hair, skin.cloth, skin.leather, skin.mantle], mem.bones));
}

export const RANGER_FIGURE: BuiltFigure = {
  key: 'ranger', picture: null, unit: RANGER.unit, top: RANGER.top, hem: RANGER.hem, fallenRow: true, images: true,
  newMem, draw, rest,
  // starts loading both skin files (once each) and says when both are there
  ready: () => { const body = rangerSkin(), gear = gearSkin(); return body !== null && gear !== null; },
};
