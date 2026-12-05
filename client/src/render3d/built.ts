// Vertex streams of a figure that is built in code and refilled every frame (the lich, #358): the buffers the builders share, the
// per-frame data of a built figure (`BuiltInst`, `BuiltDrawn`), and the registry of built figures by kind (`BUILT_OF_KIND`).
// The registry imports `lich/figure.ts`, which imports only types from here; `lich/shape.ts` uses `newBuiltBuf`.
import { KIND } from '../generated/defs';
import { DEMON_FIGURE, ICE_DEMON_FIGURE } from './demon/figure';
import type { FigureKit } from './models/kit';
import { LICH_FIGURE } from './lich/figure';
import { DRAGON_FIGURES } from './dragon/figure';
import { RANGER_FIGURE } from './ranger/figure';
import { PALADIN_FIGURE } from './paladin/figure';
import { MODEL_OF_KIND } from './models/table';

export type V3 = [number, number, number];

/** Vertex streams of a fixed size, refilled every frame; only the first `verts` and `indices` count. `look`: 2 floats, [unlit 0|1, shade]. */
export interface BuiltBuf {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  colour: Float32Array;
  look: Float32Array;
  index: Uint32Array;
  verts: number;
  indices: number;
}

export function newBuiltBuf(maxVerts: number, maxIndices: number): BuiltBuf {
  return {
    position: new Float32Array(maxVerts * 3),
    normal: new Float32Array(maxVerts * 3),
    uv: new Float32Array(maxVerts * 2),
    colour: new Float32Array(maxVerts * 3),
    look: new Float32Array(maxVerts * 2),
    index: new Uint32Array(maxIndices),
    verts: 0,
    indices: 0,
  };
}

/** One built figure of a frame: buffers in its own model frame, placed by the view. The per-figure values are a model instance's. */
export interface BuiltInst {
  owner: number; key: string;
  x: number; z: number; lift: number; /** World rad. */ yaw: number; /** Tiles per builder unit. */ scale: number;
  body: BuiltBuf; glow: BuiltBuf | null;
  /** Four levels the builder's own material reads (the lich: rune, staff rune, wave, spare). */
  levels: [number, number, number, number];
  tint: [number, number, number]; stone: boolean; alpha: number; dark: boolean; cut: boolean; groundY: number;
  /** A skinned figure's bone matrices (`BuiltDrawn.bones`), copied by the layer each frame; `body` is then empty. */
  bones?: Float32Array;
  /** `BuiltDrawn.temper`: which material the layer makes (-1 cold). */
  temper?: 1 | -1;
  /** `BuiltDrawn.paint`: what the builder's own paint reads this frame. */
  paint?: Float32Array;
  /** `BuiltDrawn.show`. */
  show?: number;
  sight: { hard: number; soft: number }; reach: number;
}

/** What a built figure reads of its entity this frame. `x`, `z`: the foot, tiles; `aim`, `look`: world rad (`look`: what the head follows, or null). */
export interface BuiltIn { anim: number; animT: number; effects: number; flags: number; aim: number; look: number | null; /** The way the last blow travelled (world rad); null: none (no flinch); undefined: not told (the plain flinch). */ hurtDir?: number | null; /** Foot, tiles. */ x: number; z: number;
  /**
   * What small figures read (#486), all optional (the bosses read none): the movement mode (`MOVE_MODE`), the head under water, in a
   * fall, and the def's weapon frames (`FigureDef.weapon`, `.meleeWeapon`). `swim`: the seconds in the drowning state (the foot's own
   * eased clock; null: not in it). `depth`: tiles of liquid over the drawn foot (0: none), in the figure's own measure: where the surface cuts its body as drawn (the view draws its height stretched by 1 / cos(pitch)). `fallen`: a fallen hero in its revive
   * window (#221), told only to a figure with `BuiltFigure.fallenRow`.
   */
  mode?: number; under?: boolean; falling?: boolean; weapon?: string; meleeWeapon?: string; swim?: number | null; depth?: number; fallen?: boolean;
  /** The off-hand item's frame (#493): undefined: not told, null: none. Nothing fills it in a run until shield items exist. */
  offHand?: string | null;
  /** The helmet worn (#493): undefined: the figure's default. Dev pages only for now (#355). */
  helmet?: boolean;
  /** Seconds, the announced length of the Channel it is in (the ritual's); undefined: unknown. */
  castLen?: number;
  /** The wind on this map in tiles per second, world x and z (the woodland's `WIND`); null or undefined: none (a dungeon). Read by a figure's cloth (#524). */
  wind?: readonly [number, number] | null }

/** What a built figure hands back: its buffers (owned by its memory, valid until its next `draw`), levels, yaw and the points the view lights and tags. */
export interface BuiltDrawn {
  body: BuiltBuf; glow: BuiltBuf | null; levels: [number, number, number, number]; yaw: number;
  /** 16 floats a bone, column-major: rest point -> model frame. The layer draws its own static geometry with them; `body` is then empty. */
  bones?: Float32Array;
  /** 1 hot, -1 cold. */
  temper?: 1 | -1;
  /** What the figure's own paint reads this frame (the demon: `PAINT_OF` in demon/figure.ts); the layer copies it into its uniforms. */
  paint?: Float32Array;
  /** A bit per mesh group of the layer that draws it (the Ranger's gear parts); absent: all. */
  show?: number;
  /** A large breather's size (the dragon's: its body's size): its wind-up smoke and its air effects (`fx/dragonFx.ts`) scale by it. Absent: unscaled. */
  breath?: number;
  /** The air effects its body bears (`fx/demonFx.ts`: the demons' flames, embers and smoke, or mist, fog and snow, by `temper`; `fx/dragonFx.ts`: a dragon's smoke from `anchors.vents`, or the fog falling from its mouth). Absent: none. */
  air?: 'demon' | 'dragon';
  /** Builder units the body hangs above its foot (flight). */
  lift?: number;
  /** Builder units, model frame. */
  anchors: { hand: V3; gem?: V3; eyes?: V3; chest?: V3; mouth?: V3; /** Five points along the blade's edge, grip to tip. */ blade?: V3[]; /** A dragon's nostrils (left, right) and the corners of its mouth (left, right): where its smoke leaves. */ vents?: V3[]; eyeL?: V3; eyeR?: V3; /** Where its shots leave it (the dragon's mouth): a shot of this figure is drawn flying out of this point. */ muzzle?: V3 };
  /**
   * `face`: the way the halo shines (a unit vector, model frame): it fades as that way turns from the camera (the demon's eyes).
   * `tall`: its height as a share of its width (default 1). `lift`: builder units it is moved toward the camera, past what
   * lies over its place (default 0.45, the lich's).
   */
  halos: ReadonlyArray<{ at: V3; r: number; rgb: V3; face?: V3; tall?: number; lift?: number }>;
  /** `chest`, `mouth`: 0..1 levels of a light at that anchor; `r` its reach in tiles (default 3), `rgb` its colour (default: warm or cold by `temper`). */
  magic: { gem: number; flare: number; chest?: number; mouth?: number; r?: number; rgb?: Readonly<V3> };
}

export interface BuiltFigure {
  key: string; /** The painted picture the layer reads; null: the figure draws without one. */ picture: string | null; /** Game px per builder unit. */ unit: number; /** Game px. */ top: number; hem: number;
  /** The key whose outline frame it shares when its own would not fit the atlas (the ice demon's is the fire demon's); else its own. */
  outline?: string;
  /** How much larger than the shared frame this figure's outline is drawn (default 1: the dragons of other sizes share the red one's). */
  outlineScale?: number;
  /**
   * Its pose shows its death (it sinks and lies there): it is drawn while its entity is sent with `FLAG.DEAD`, and when it dies in a
   * run (`Died`, then the entity is sent no more) its body stays, drawn dead from the pose it was in, for the rest of the run, in place
   * of a skull (`Figures3d.event`). Absent: a dead one is not drawn and leaves the skull.
   */
  lies?: boolean;
  /** Its pose has a lying row: a fallen hero in its revive window (#221) is drawn through `draw` with `BuiltIn.fallen`, lying, not standing and dimmed. Its own mechanism beside `lies`. */
  fallenRow?: boolean;
  /** It leaves images as cards and models do (behind a dash, while Accelerated, where it vanished): the small skin figures. The bosses leave none (their approved look), and a figure without `bones` could not: its buffers are rewritten each frame. */
  images?: boolean;
  /** Its blows sweep the floor (a four-legged figure's paw and tail): the melee swoosh lies on the floor, not at the hand's height (#483). */
  floorSwing?: boolean;
  newMem(): unknown;
  draw(s: BuiltIn, dt: number, mem: unknown): BuiltDrawn;
  /** The rest pose's body without loose parts, for the lamp outline. */
  rest(): BuiltBuf;
  /** True once everything the layer needs is loaded; starts the loading. */
  ready(kit: FigureKit): boolean;
}

/**
 * The built figures by entity kind: the lich (#358), the demons (#379, #442), the dragons (#377), the Ranger (#486) and the Paladin (#493); a run draws cards
 * for the heroes (#355).
 */
export const BUILT_OF_KIND: Partial<Record<number, BuiltFigure>> = {
  [KIND.Lich]: LICH_FIGURE, [KIND.FireDemon]: DEMON_FIGURE, [KIND.IceDemon]: ICE_DEMON_FIGURE,
  [KIND.RedDragon]: DRAGON_FIGURES.red, [KIND.WhiteDragon]: DRAGON_FIGURES.white, [KIND.ElvenRanger]: RANGER_FIGURE,
  [KIND.Paladin]: PALADIN_FIGURE,
};
export const builtOf = (kind: number): BuiltFigure | null => BUILT_OF_KIND[kind] ?? null;
/** The kinds a models page draws as a figure of their own, ascending: the ones with a model description and the built Ranger (#486) and Paladin (#493). */
export const MODEL_KINDS: readonly number[] = [...new Set([...Object.keys(MODEL_OF_KIND).map(Number), KIND.ElvenRanger, KIND.Paladin])].sort((a, b) => a - b);
/** The key a models page draws a kind under, as `Figures3d` chooses: its built figure's, else its model's; null: none. */
export const figureKeyOf = (kind: number): string | null => BUILT_OF_KIND[kind]?.key ?? MODEL_OF_KIND[kind] ?? null;
/** Dev pages: entity ids drawn as another built figure than their kind's (the dragon page's gold dragon, which has no kind). Empty in a run. */
export const BUILT_AS = new Map<number, BuiltFigure>();
/** The built figure of a key (`BuiltFigure.key`); the gold dragon has no kind and is found here only. */
export const builtWithKey = (key: string): BuiltFigure | null => [...Object.values(BUILT_OF_KIND), DRAGON_FIGURES.gold].find((f) => f?.key === key) ?? null;

/** How bright a halo with a face is (the demon spike's `eyeGlows`): `toward` is its face against the way to the camera, 1 straight at it. */
export const haloFade = (toward: number): number => Math.max(0, toward + 0.25) ** 0.7;

/**
 * A point of a built figure in the world (tiles): `a` in builder units in the model frame, turned by `yaw` (the model's +x goes to
 * (cos yaw, sin yaw), as `packInstance`'s root does), scaled by `scale`, placed at (`x`, `y`, `z`) with `y` the foot's world height.
 * `stretch` is 1 / cos(pitch) on the height. Writes `out` and returns it.
 */
export function builtPoint(a: V3, x: number, z: number, y: number, yaw: number, scale: number, stretch: number, out: V3): V3 {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  out[0] = x + (c * a[0] - s * a[2]) * scale;
  out[1] = y + a[1] * scale * stretch;
  out[2] = z + (s * a[0] + c * a[2]) * scale;
  return out;
}
