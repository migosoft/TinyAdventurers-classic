// The shared gear's paint in TSL (#486), in the bow's language: very dark wood, black grip leather, worn old gold with a vine carved into
// it, dark horn tips, a twisted string with its serving, steel with a lit ridge and edge, the Rapier's dark guard, dark leather with its
// grain, a sewn seam and a light tooled vine, black feathers with their barbs.
// Painted from each point's `info` and uv (shapes.ts): the parts share one frame's origin, so the place on the resting part says nothing.
//
// Cheap by the figures' rule: one `vnoise`, one `fbm`, the vine once, no branch (masks multiply), no screen derivative: the holder's
// material takes them at its top level and hands in `px`, the width of a pixel in builder units. A pattern finer than a pixel fades to
// its mean, so a thin weapon does not flicker at game size.
//
// Every colour is the one the view shows in full light (sRGB, as hex), as the holders' paint has them, so gear and holder match under
// one light. Neighbouring materials differ in brightness, not only in hue (paint.test.ts).
//
// The swords, the scabbard and the kite shield (#493) have a layer of their own, `paintArms`: forged steel, gilt and rust for a holder's
// metal paint (../skin/metal.ts), the purple-grey scabbard, the worn ivory face, the rim with the holder's rune lines, and the matte
// hammered gold of the sun, a relief on the shield's face (`goldGrain`, `METAL.gold`).
// Only a holder that hands in `arms` gets it (the Paladin); without it those parts show the material their number rounds to (the
// guard's dark metal has its own colour). The layer costs one more `fbm` and two more `vnoise`. The swords' grip and the shield's
// straps keep the brown leather they were made with (`swordGrip`, `shieldStrap`) where the layer is on.
import { float, fract, max, mix, sin, smoothstep, step, vec3 } from 'three/tsl';
import { goldGrain } from '../skin/metal';
import { fbm, one, rgbOf, seen, vineOf, vnoise } from '../skin/nodes';
import { GEAR_BUILD, GEAR_MAT, SHIELD } from './shapes';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
type Mat = keyof typeof GEAR_MAT;

/** Every number of the gear's paint. Lengths in builder units (10 game px). */
export const GEAR_PAINT = {
  /** A material's colour, and the colours laid on it. */
  colour: {
    // (before the Blender gear, #486 Task 5: wood 0x8d5a2b, yew 0xc19a5b, wrap 0x3a2313, string 0xe8dfc4, leather 0x5c3a20, feather 0xe9e3d2, brass 0xa98a48, shaft 0xb48f5c, tool 0xcaa46a, serving 0x77603c, quill 0xa59c88)
    wood: 0x33221a, yew: 0x4a2f1c, wrap: 0x1b1715, band: 0xa9814f, horn: 0x241c18, string: 0xbfae86, steel: 0xc3ccd3, leather: 0x3e2819, feather: 0x232024, brass: 0xa8883f, shaft: 0x3a2a20,
    carve: 0xe6cc94, carveGold: 0x4f3d1c, tool: 0xc8b07a, stitch: 0xdcc898, serving: 0x4f4029, steelShade: 0x8590a0, steelLight: 0xf2f5f7, quill: 0x5c5650, inside: 0x150e09, darkMetal: 0x3a393d,
    // the leather of the swords' grip and the shield's straps where a holder paints them with the layer of #493
    swordGrip: 0x3a2313, shieldStrap: 0x5c3a20,
    // the swords and the shield (#493): steel as a holder's metal paint lights it, so a little darker than `steel`
    blade: 0xbcc2ca, bladeWarm: 0xcdc3a3, edge: 0xdfe3e8, guard: 0x7f848c, gilt: 0xc9a23c, rust: 0x8a8580, stain: 0x6b3f22, pit: 0x2e1d12,
    scabbard: 0x5a4f66, shieldFace: 0xd8cfb4, faceWorn: 0x9a8f72, shieldRim: 0x9ca2aa, shieldBack: 0x3b2a1c,
    // the sun's matte gold on the shield's face (the Paladin's breastplate has the same: `PALADIN_PAINT.colour.gold`)
    gold: 0xd9a431,
  },
  /** The least a carved or tooled vine's relative luminance lies above its wood's or leather's. */
  vineGap: 0.25,
  /** The streaks along a part (grain, drawn steel): their count per unit across and along, and how much each material shows them. */
  streak: [150, 9], streaks: { wood: 0.3, yew: 0.24, wrap: 0.08, band: 0.12, horn: 0.3, string: 0, steel: 0.07, leather: 0.06, feather: 0.06, brass: 0.12, shaft: 0.18 },
  /** Leather (the wrap and the band too): the grain's size per unit, how much it mottles the colour, how far it stands out. */
  grain: 44, mottle: 0.3, grainDepth: 0.0008,
  /** The grip's wrap: a winding's pitch, its slope across, how dark its grooves are, how deep. */
  wrap: { pitch: 0.0085, slope: 0.6, dark: 0.2, depth: 0.0007 },
  /** The string's twist (pitch, slope, how much it shows). */
  twist: [0.009, 2.5, 0.14],
  /** The vine: the stem's half width, a leaf's place in its bend, length, width (shares of the swing), tilt, its midrib, how dark that is, how deep the vine is cut (wood) or stands out (leather). */
  vine: { stem: 0.0015, leafIn: 0.3, leafLen: 0.21, leafWide: 0.6, tilt: 0.5, rib: 0.0006, ribDark: 0.35, depth: 0.0009 },
  /** Its swing and a swing's length: carved into a limb's edge face, tooled on a leather panel. */
  carved: { amp: 0.0042, lam: 0.044 }, tooled: { amp: 0.0085, lam: 0.07 },
  /** The shimmer's pulses per unit along a tooled vine (a holder's `glow`). */
  runPer: 14,
  /** The seam: a stitch's length and the share of it that is thread. */
  stitch: 0.011, thread: 0.6,
  /** Steel across a blade (0 its ridge or spine, 1 its edge): the lit ridge's width, the shaded flat between, where the ground edge begins. */
  steel: { ridge: 0.1, flat: [0.12, 0.5], edge: [0.8, 0.93], ridgeLight: 0.7, shade: 0.75 },
  /** A feather: the barbs' pitch and slope, how much they show, where the quill's shade ends (a share of the vane's height). */
  feather: { barb: 0.0045, slope: 1.4, show: 0.18, quill: 0.3 },
  /** How the paint reads `info.y` and `info.w` (shapes.ts): from where the string is serving, a surface is carved or tooled, the seam's band about a half (in from, in to, out from, out to), the dark inside. */
  marks: { serving: [0.3, 0.7], vine: [0.6, 0.9], seam: [0.36, 0.44, 0.56, 0.64], inside: [0.2, 0.8] },
  /** How much of a wet holder's darkening a material takes: wood, cord, leather and feathers all of it, steel, brass and horn none. */
  wet: { wood: 1, yew: 1, wrap: 1, band: 1, horn: 0, string: 1, steel: 0, leather: 1, feather: 1, brass: 0, shaft: 1 },
  /** The swords' and the shield's layer (`paintArms`). */
  arms: {
    /** The cloud of age, stains and wear: its size on a sword (per unit) and on the shield (per uv); how much it mottles a colour. */
    cloud: [30, 7], mottle: 0.14,
    /** Streaks along a blade (per unit across, along); how far they bend a holder's mirror (0.5 is none), how much they show on the shield's paint and the scabbard. */
    streak: [170, 11], scratch: 0.5, grain: 0.08,
    /** How much of a holder's metal paint a material takes; how much of it a full rust stain takes away. */
    metal: { blade: 1, guard: 1, gilt: 0.85, rust: 1, shieldRim: 1, gold: 1 }, rustDull: 0.85,
    /** Across a blade (0 its ridge, 1 its edge): where the ground edge begins and ends, how light it is. */
    edge: [0.78, 0.95], edgeLight: 0.5,
    /** The Rusty Sword: between which cloud values the brown stain comes in, and its pits; how much of a recess a pit is. */
    stain: [0.38, 0.6], pit: [0.64, 0.76], pitDeep: 0.8,
    /** The shield's face: between which cloud values its paint is worn, and how much of the worn colour shows there. */
    worn: [0.52, 0.8], wornShow: 0.55,
    /** The rune lines round the rim: four between two rivets (shield.py sets 32 rivets). */
    runes: 128,
    /** How much of a wet holder's darkening the scabbard, the face and the back take (steel none). */
    wet: { scabbard: 1, shieldFace: 0.5, shieldBack: 1 },
  },
} as const;
/** The materials of #486 (whole numbers) in the order of their numbers: `by` steps through them. The swords' and the shield's are `paintArms`'. */
type Base = keyof typeof GEAR_PAINT.streaks;
const G = GEAR_PAINT, MK = G.marks, MATS = (Object.keys(G.streaks) as Base[]).sort((a, b) => GEAR_MAT[a] - GEAR_MAT[b]);
const TAU = 2 * Math.PI;

export { rgbOf };
const col = (k: keyof typeof G.colour): N => vec3(...rgbOf(G.colour[k]));

/** What the gear's paint hands to a holder's material: the colour in full light, the relief's height (builder units), how much of a wet holder's darkening the point takes (0 to 1; absent: all of it). */
export interface GearPainted {
  albedo: N; h: N; wet?: N;
  /** With `arms`: how much of the holder's metal paint the point takes (0 to 1), and what that paint asks for: `scratch` (0.5 none), `recess`. */
  metal?: N; scratch?: N; recess?: N;
  /** With `arms`: how much of the point is the sun's matte gold (`METAL.gold` of ../skin/metal.ts). */
  gold?: N;
  /** With `arms.rune` or `arms.glimmer`: the light of the rune lines on the shield's rim and of the sun's gold (linear). */
  emit?: N;
}
/**
 * What a holder hands in whose material paints the swords and the shield (the Paladin's). `rune`: the holder's rune lines on a band
 * (`along` and `across` it, 0 to 1; `count` runes along it; `on` 1 on the band): how much of a groove the point is, and its light.
 * `glimmer`: the holder's light in the gold of the shield's sun (`gold` 1 on it; `q`: the place on the face, builder units), linear.
 */
export interface GearArms { rune?: (along: N, across: N, count: number, on: N, px: N) => { groove: N; emit: N }; glimmer?: (gold: N, q: N) => N }

/** The swords' and the shield's layer over `base` (the paint of #486 at the point): see the file's head. `any`: 1 on their materials. */
function paintArms(tag: N, info: N, st: N, px: N, base: N, arms: GearArms): { albedo: N; wet: N; metal: N; scratch: N; recess: N; emit?: N; any: N; gold: N; h: N } {
  const A = G.arms, u: N = st.x, v: N = st.y, aux: N = info.y;
  const near = (k: Mat): N => step(GEAR_MAT[k] - 0.1, tag).mul(step(tag, GEAR_MAT[k] + 0.1)).toVar();
  const blade = near('blade'), rust = near('rust'), guard = near('guard'), gilt = near('gilt'), scab = near('scabbard'), face = near('shieldFace'), rim = near('shieldRim'), back = near('shieldBack');
  // the sun's gold lies on the face and has its uv
  const gold = near('gold'), onFace: N = vec3(u.mul(SHIELD.width), v.mul(SHIELD.top - SHIELD.point), 0).toVar(), grain = goldGrain(onFace, px);
  const shield: N = face.add(rim).add(back).toVar(), any: N = blade.add(rust).add(guard).add(gilt).add(scab).add(shield).add(gold).toVar();
  const freq: N = mix(float(A.cloud[0]), float(A.cloud[1]), shield.add(gold));
  const cloud: N = fbm(vec3(u.mul(freq), v.mul(freq), tag.mul(3.1))).toVar();
  const sv: N = vnoise(vec3(u.mul(A.streak[0]), v.mul(A.streak[1]), tag.mul(5.7))).sub(0.5).mul(seen(1 / A.streak[0], px)).toVar();
  const stain: N = smoothstep(A.stain[0], A.stain[1], cloud).mul(rust).toVar(), pit: N = smoothstep(A.pit[0], A.pit[1], cloud).mul(rust).toVar();
  const worn: N = smoothstep(A.worn[0], A.worn[1], cloud).toVar();

  let c: N = mix(col('blade'), col('bladeWarm'), info.z).mul(blade).add(col('guard').mul(guard)).add(col('gilt').mul(gilt)).add(mix(col('rust'), col('stain'), stain).mul(rust))
    .add(col('scabbard').mul(scab)).add(mix(col('shieldFace'), col('faceWorn'), worn.mul(A.wornShow)).mul(face)).add(col('shieldRim').mul(rim)).add(col('shieldBack').mul(back)).add(col('gold').mul(grain.tone).mul(gold));
  // the ground edge of a blade (a stained one's is dull), the cloud's mottle, fine streaks in paint and leather, the pits
  c = mix(c, col('edge'), smoothstep(A.edge[0], A.edge[1], aux).mul(blade.add(rust)).mul(one(stain)).mul(A.edgeLight));
  c = c.mul(cloud.sub(0.5).mul(A.mottle).add(1)).mul(sv.mul(A.grain).mul(shield.add(scab)).add(1));
  c = mix(c, col('pit'), pit);

  const runes = arms.rune?.(v, u, A.runes, rim.mul(aux), px);
  // the dark inside of the scabbard's mouth mirrors nothing
  const open: N = smoothstep(MK.inside[0], MK.inside[1], info.w);
  const metal: N = blade.mul(A.metal.blade).add(guard.mul(A.metal.guard)).add(gilt.mul(A.metal.gilt)).add(rust.mul(A.metal.rust).mul(one(stain.mul(A.rustDull)))).add(rim.mul(A.metal.shieldRim)).add(gold.mul(A.metal.gold)).mul(open);
  const recess: N = runes ? max(pit.mul(A.pitDeep), runes.groove) : pit.mul(A.pitDeep);
  const wet: N = scab.mul(A.wet.scabbard).add(face.mul(A.wet.shieldFace)).add(back.mul(A.wet.shieldBack));
  const glimmer = arms.glimmer?.(gold, onFace), emit: N | undefined = runes && glimmer ? runes.emit.add(glimmer) : runes?.emit ?? glimmer;
  return { albedo: mix(base, c, any), wet, metal, scratch: mix(sv.mul(A.scratch).add(0.5), grain.scratch, gold), recess, emit, any, gold, h: grain.h.mul(gold) };
}

/** The gear's vine (`vineOf` of ../skin/nodes with `GEAR_PAINT.vine`): x how much of stem or leaf the point is, y of a leaf's midrib. */
const vine = vineOf('gearVine', G.vine);

/**
 * The gear's paint. `info` and `st` (the uv: across, along) as shapes.ts gives them; `px`: a pixel's width in builder units; `arms`: the
 * holder's material also paints the swords and the shield (their layer, and `metal`, `scratch`, `recess`, `emit` in the result);
 * `glow`: the holder's light on a tooled vine (`mask` 1 on it, `run` along it), linear: the result's `emit` without `arms`.
 */
export function paintGear(info: N, st: N, px: N, arms?: GearArms, glow?: (mask: N, run: N) => N): GearPainted {
  const tag: N = info.x.div(GEAR_BUILD.tag).toVar(), aux: N = info.y, u: N = st.x, v: N = st.y;
  const is = (k: Base): N => step(GEAR_MAT[k] - 0.5, tag).mul(step(tag, GEAR_MAT[k] + 0.5));
  /** A value per material. */
  const by = (of: (k: Base) => N | number): N => MATS.slice(1).reduce((m: N, k) => mix(m, of(k), step(GEAR_MAT[k] - 0.5, tag)), of(MATS[0]));
  const wood: N = is('wood').toVar(), leather: N = is('leather').toVar(), steel: N = is('steel').toVar(), cord: N = is('string').toVar(), feather: N = is('feather').toVar(), gold: N = is('brass').toVar();
  const colOf = (k: Base): N => col(arms && k === 'wrap' ? 'swordGrip' : arms && k === 'leather' ? 'shieldStrap' : k);
  const hide: N = max(leather, max(is('wrap'), is('band'))).toVar();

  // streaks along the part: wood's grain, drawn steel, a feather's sheen
  const streak: N = vnoise(vec3(u.mul(G.streak[0]), v.mul(G.streak[1]), tag.mul(7.3))).sub(0.5).mul(seen(1 / G.streak[0], px));
  let alb: N = by(colOf).mul(streak.mul(by((k) => G.streaks[k])).add(1));
  // leather's grain
  const g: N = fbm(vec3(u, v, tag).mul(G.grain)).sub(0.5).mul(hide).toVar();
  alb = alb.mul(g.mul(G.mottle).add(1));

  // the grip's wrap: windings with dark grooves between
  const K = G.wrap, wind: N = sin(v.add(u.mul(K.slope)).mul(TAU / K.pitch)).mul(is('wrap')).mul(seen(K.pitch, px)).toVar();
  alb = alb.mul(wind.mul(K.dark).add(1));
  // the string: its twist; the serving's darker thread
  const twist: N = sin(v.add(u.mul(G.twist[1])).mul(TAU / G.twist[0])).mul(seen(G.twist[0], px));
  alb = mix(alb, mix(alb, col('serving'), smoothstep(MK.serving[0], MK.serving[1], aux)).mul(twist.mul(G.twist[2]).add(1)), cord);

  // steel across the blade: a lit ridge, a shaded flat, the bright ground edge
  const S = G.steel, flat: N = smoothstep(S.flat[0], S.flat[1], aux).mul(one(smoothstep(S.edge[0], S.edge[1], aux)));
  let metal: N = mix(alb, col('steelShade'), flat.mul(S.shade));
  metal = mix(metal, col('steelLight'), max(smoothstep(S.edge[0], S.edge[1], aux), one(smoothstep(S.ridge * 0.3, S.ridge, aux)).mul(S.ridgeLight)));
  alb = mix(alb, metal, steel);
  // the Rapier's guard: dark metal (the layer of #493 has its own)
  alb = mix(alb, col('darkMetal'), step(GEAR_MAT.guard - 0.1, tag).mul(step(tag, GEAR_MAT.guard + 0.1)));

  // a feather: darker at the quill, fine barbs slanting back
  const F = G.feather, barb: N = sin(v.sub(u.mul(F.slope)).mul(TAU / F.barb)).mul(seen(F.barb, px));
  alb = mix(alb, mix(col('quill'), alb, smoothstep(0, F.quill, aux)).mul(barb.mul(F.show).add(1)), feather);

  // the vine: carved into old gold (dark in it), tooled on a leather panel (lighter than it)
  const on: N = smoothstep(MK.vine[0], MK.vine[1], aux).mul(max(wood, max(leather, gold))).toVar();
  const amp: N = mix(G.carved.amp, G.tooled.amp, leather), lam: N = mix(G.carved.lam, G.tooled.lam, leather).toVar();
  const vn: N = vine(v.mul(TAU).div(lam), u, amp, lam, px).toVar(), m: N = vn.x.mul(on).toVar();
  alb = mix(alb, mix(mix(col('carve'), col('carveGold'), gold), col('tool'), leather).mul(one(vn.y.mul(G.vine.ribDark))), m);
  // the seam: a row of light stitches where the leather's mark passes a half
  const seam: N = smoothstep(MK.seam[0], MK.seam[1], aux).mul(one(smoothstep(MK.seam[2], MK.seam[3], aux))).mul(leather);
  alb = mix(alb, col('stitch'), seam.mul(step(fract(u.add(v).div(G.stitch)), G.thread)).mul(seen(G.stitch, px)));

  const a = arms ? paintArms(tag, info, st, px, alb, arms) : null;
  if (a) alb = a.albedo;
  // a dark inside (the quiver's mouth, the scabbard's)
  alb = mix(col('inside'), alb, smoothstep(MK.inside[0], MK.inside[1], info.w));
  // the relief: the leather's grain, the windings, the vine cut into wood and raised on leather
  const h: N = g.mul(G.grainDepth).mul(seen(1 / G.grain, px)).add(wind.mul(K.depth)).add(m.mul(G.vine.depth).mul(leather.mul(2).sub(1)));
  const wet: N = by((k) => G.wet[k]);
  return a ? { albedo: alb, h: h.add(a.h), wet: mix(wet, a.wet, a.any), metal: a.metal, scratch: a.scratch, recess: a.recess, emit: a.emit, gold: a.gold } : glow ? { albedo: alb, h, wet, emit: glow(m.mul(leather), v.mul(G.runPer)) } : { albedo: alb, h, wet };
}
