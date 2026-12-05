// The Paladin as a built figure (#493): glues the stance, the human skeleton and the gear into `BuiltFigure.draw`. The body is a static
// skin loaded from a file (skinFile.ts) and the gear another (gear/skinFile.ts); a frame only places the bones (`standStance`, `placeHuman`,
// `placeGear`) and hands the matrices to the layer, which skins on the GPU. One memory per Paladin, so a frame allocates nothing.
// `built.ts` imports this file, and so do `view.ts` and the dev page's stage (for `PALADIN_DEV`, `PALADIN`). Its import of `../built` is a cycle
// that is safe only because it is used lazily: every importer must load `./built` first (`view.ts` and the stage do).
import { ANIM, CONST, EFFECT } from '../../generated/defs';
import { newBuiltBuf, type BuiltBuf, type BuiltDrawn, type BuiltFigure, type BuiltIn, type V3 } from '../built';
import { gearSkin } from '../gear/skinFile';
import { SWORD } from '../gear/shapes';
import { GEAR_SLOT } from '../gear/slots';
import { bladeGear, shieldGear, type BladeKey } from '../gear/table';
import { placeHuman, type HumanPose } from '../human/skeleton';
import { onBone } from '../skin/bones';
import { CLOTH, stepCloth, type ClothFrame } from '../skin/cloth';
import { CLOTH_DEV } from '../skin/clothDev';
import { restBuf } from '../skin/rest';
import { B, BONES, FACE, GEAR_BASE, HELM_BIT, PALADIN_TOP, PALADIN_UNIT, RIG } from './body';
import { PALADIN_COLLIDERS, PALADIN_ON, PALADIN_PIECES } from './cloth';
import { PAINT_OF } from './paint';
import { newPaladinMotion, paladinPose, placeGear, standStance, type PaladinMotion } from './pose';
import { paladinSkin } from './skinFile';

/** `unit`: game px per builder unit (the crown is 18 px); `top`, `hem`: game px; `outline`: game px the dev page's hull stands out. */
export const PALADIN = { unit: PALADIN_UNIT, top: PALADIN_TOP, hem: 6, outline: 0.5 } as const;
/**
 * What the dev page forces over what `BuiltIn` carries: the hull (`&outline=1`), the helmet (undefined: the snapshot's, else worn), the
 * rune lines, the shield (null: none; undefined: the snapshot's off-hand) and the sword. `castLen`: the Channel's length (stage 2). `helmetBelow`:
 * the page's `&two=1`: a Paladin standing west of this x (tiles) wears its helmet, one east of it is bare-headed (over `helmet`).
 */
export const PALADIN_DEV: { outline: boolean; helmet: boolean | undefined; runes: boolean; shield: 'kiteShield' | null | undefined; melee: BladeKey | undefined; castLen: number | undefined; helmetBelow: number | undefined } =
  { outline: false, helmet: undefined, runes: true, shield: undefined, melee: undefined, castLen: undefined, helmetBelow: undefined };

const v3 = (): V3 => [0, 0, 0];
const at = (name: string): V3 => { const a = RIG.bs.at, i = B[name] * 3; return [a[i], a[i + 1], a[i + 2]]; };
// bind points the anchors ride on (builder frame): the right hand (the sword's), the chest, the middle of the bare head's eyes
const HAND = at('handR'), CHEST = at('chest'), EYES: V3 = [0, FACE.eyeL[1], FACE.eyeL[2]];
const HELD = (1 << EFFECT.Frozen) | (1 << EFFECT.Petrified), STONE = 1 << EFFECT.Petrified;

/** What one Paladin keeps between frames: its pose, bone matrices and what `draw` hands back (`paint`: `PAINT_OF`). */
interface PaladinMem { pose: HumanPose; motion: PaladinMotion; bones: Float32Array; drawn: BuiltDrawn; t: number; gear: Parameters<typeof placeGear>[2]; frame: ClothFrame; wind: [number, number] }

function newMem(): PaladinMem {
  const bones = new Float32Array(BONES * 16);
  const drawn: BuiltDrawn = {
    body: newBuiltBuf(0, 0), glow: null, levels: [0, 0, 0, 0], yaw: 0, bones, paint: Float32Array.of(0, 1, 0, 0), show: 0,
    anchors: { hand: v3(), eyes: v3(), chest: v3(), muzzle: v3() }, halos: [], magic: { gem: 0, flare: 0 },
  };
  const motion = newPaladinMotion();
  const frame: ClothFrame = { bones, x: 0, z: 0, yaw: 0, k: CONST.TILE / PALADIN_UNIT, dt: 0, held: false, hips: B.hips, ground: true, surface: null, wind: null, up: 0, on: PALADIN_ON };
  return { pose: motion.pose, motion, bones, drawn, t: 0, gear: { blade: 'knightSword', shield: 'kiteShield', onBack: false }, frame, wind: [0, 0] };
}

function draw(s: BuiltIn, dt: number, memory: unknown): BuiltDrawn {
  const m = memory as PaladinMem, d = m.drawn, a = d.anchors, b = m.bones, g = m.gear;
  // a hammer or an unknown frame is the Knight Sword (the Paladin's default), the off-hand a kite shield unless it is told to be none
  g.blade = PALADIN_DEV.melee ?? bladeGear(s.meleeWeapon ?? s.weapon, 'knightSword');
  g.shield = PALADIN_DEV.shield === undefined ? shieldGear(s.offHand) : PALADIN_DEV.shield;
  // the dev page's Channel length (the run's comes with the entity: figures.ts)
  if (PALADIN_DEV.castLen !== undefined && s.anim === ANIM.Channel) s.castLen = PALADIN_DEV.castLen;
  const mv = paladinPose(s, dt, m.motion, g.shield !== null, b);
  d.show = placeGear(RIG, b, g, m.motion.act) | ((PALADIN_DEV.helmetBelow !== undefined ? s.x < PALADIN_DEV.helmetBelow : PALADIN_DEV.helmet ?? s.helmet ?? true) ? HELM_BIT : 0);
  // the tabard and the rear panels, last: the solver writes their bones from the placed pose and gear (#524)
  const f = m.frame;
  f.x = s.x; f.z = s.z; f.yaw = mv.face; f.dt = dt; f.held = mv.held; f.ground = mv.fall < 0.5 && mv.afloat < 0.5;
  f.surface = s.depth ? s.depth * f.k : null; f.up = CLOTH.fallAir * mv.fall;
  f.wind = null;
  if (s.wind) { m.wind[0] = s.wind[0] * f.k; m.wind[1] = s.wind[1] * f.k; f.wind = m.wind; }
  for (let i = 0; i < PALADIN_PIECES.length; i++) {
    stepCloth(PALADIN_PIECES[i], m.motion.cloth[i], PALADIN_COLLIDERS, f);
    if (CLOTH_DEV.dbg) CLOTH_DEV.seen.push({ piece: PALADIN_PIECES[i], state: m.motion.cloth[i], cs: PALADIN_COLLIDERS, f });
  }
  onBone(b, B.handR, HAND, a.hand); onBone(b, B.chest, CHEST, a.chest!); onBone(b, B.head, EYES, a.eyes!);
  onBone(b, GEAR_BASE + GEAR_SLOT.blade, SWORD.tip, a.muzzle!);
  // frozen or stone: the paint's clock holds
  if (!(s.effects & HELD) && dt > 0) m.t += dt;
  d.paint![PAINT_OF.clock] = m.t;
  d.paint![PAINT_OF.cast] = m.motion.act.glow;
  d.paint![PAINT_OF.runes] = PALADIN_DEV.runes && !(s.effects & STONE) ? 1 : 0;
  d.yaw = s.aim;
  return d;
}

let rested: BuiltBuf | null = null;
/**
 * The body, mail, plates and helmet skinned by the standing stance, once: the lamp outline's shape. It is read at build time (the atlas
 * script sets the skin from the exported Blender file first, scripts/model-frames.ts; the game's bundle holds no JSON); empty without a skin.
 */
function rest(): BuiltBuf {
  if (rested) return rested;
  const skin = paladinSkin();
  if (!skin) return newBuiltBuf(0, 0);
  const mem = newMem();
  standStance(mem.pose, true);
  placeHuman(RIG, mem.pose, mem.bones);
  return (rested = restBuf([skin.mail, skin.plate, skin.helm], mem.bones));
}

export const PALADIN_FIGURE: BuiltFigure = {
  key: 'paladin', picture: null, unit: PALADIN.unit, top: PALADIN.top, hem: PALADIN.hem, images: true, fallenRow: true,
  newMem, draw, rest,
  // starts loading both skin files (once each) and says when both are there
  ready: () => { const body = paladinSkin(), gear = gearSkin(); return body !== null && gear !== null; },
};
