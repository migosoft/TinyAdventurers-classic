// The paint of the dragon's wings (#377), in TSL: the arm and the fingers in the body's scales, the webbing orange-red in a panel's
// middle and dark toward its edge and along the fingers, with creases, a ragged rim, rips and small holes (cut by alpha, a burnt rim
// round each), letting light through; and the webbing's own movement in the vertex stage (pleats as the fingers close, a belly with
// the wing's stroke). The look spike's wing picture (#358) as shader code. `uv`: x the panel's number plus the place across it, y the
// way out to the trailing edge (body.ts); panels 5 and 6 are the skin between webbed spines and the cheek frill.
import { abs, attribute, dFdx, dFdy, float, fract, length, max, min, mix, select, sin, smoothstep, sqrt, step, uv, vec2, vec3 } from 'three/tsl';
import { vnoise, type Painted } from '../skin/nodes';
import { one, scaled, v3, type Palette, type PoseUniforms } from './paintSkin';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const PI = Math.PI;
const hash = (i: number): number => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

/** The webbing's movement in units, tuned by eye: the pleats' depth with the wing folded and spread, how far a stroke bellies it. `sheen`: how much of a kind's sheen the webbing shows (the arm 1). */
export const WEB = { pleat: 0.05, slack: 0.012, billow: 0.3, sheen: 0.35 } as const;

/**
 * The webbing's point: it hangs in pleats between the fingers, deeper as they close, and bellies against a stroke (`life.z`: up on the
 * way down). The arm and the fingers do not move. The fold is each wing's own (`gaze.z` the left one's, `gaze.w` the right one's).
 */
export function billowed(sk: { P: N; N: N; rest: N }, pose: PoseUniforms): { P: N; N: N } {
  const st: N = uv(), info: N = attribute('info', 'vec4'), life: N = pose.life, gaze: N = pose.gaze;
  const s: N = fract(st.x), t: N = st.y, span: N = sin(s.mul(PI)).max(0);
  const web: N = one(info.x).mul(step(st.x, 3.999));
  const fold: N = select(sk.rest.x.greaterThan(0), gaze.z, gaze.w);
  const pleat: N = sin(s.mul(PI * 3)).mul(sqrt(span)).mul(t).mul(fold.mul(WEB.pleat).add(WEB.slack));
  // the belly goes up whichever way the sheet's normal was wound
  const up: N = select(sk.N.y.lessThan(0), sk.N.negate(), sk.N);
  const step3: N = sk.N.mul(pleat).add(up.mul(life.z.mul(WEB.billow).mul(span).mul(t))).mul(web).toVar('dragonBillow');
  return { P: sk.P.add(step3), N: sk.N };
}

/** The holes and rips of a kind's wings, scattered by its seed; the right wing's are its own (`side` 1). */
function damage(pal: Palette, side: number): { holes: number[][]; rips: number[][] } {
  const sd = pal.tears.seed + side * 71;
  return {
    // [across (panels), out, half width, half height]
    holes: Array.from({ length: pal.tears.holes }, (_, i) => [0.2 + 3.6 * hash(i * 5 + 40 + sd), 0.38 + 0.5 * hash(i * 5 + 41 + sd), 0.03 + 0.05 * hash(i * 5 + 42 + sd), 0.018 + 0.04 * hash(i * 5 + 43 + sd)]),
    // [across, from where out, half width, lean]
    rips: Array.from({ length: pal.tears.rips }, (_, i) => [0.4 + 3.2 * hash(i * 7 + 90 + sd), 0.5 + 0.25 * hash(i * 7 + 91 + sd), 0.012 + 0.016 * hash(i * 7 + 92 + sd), (hash(i * 7 + 93 + sd) - 0.5) * 0.24]),
  };
}

/** The wing's bones: the rest normal's height from which the scales begin and by which they are full; how far the bare underside runs to the webbing's colour. */
export const ARM_TOP = [-0.15, 0.3] as const, ARM_UNDER = 0.4;
/** The wing's paint: `p` the rest point, `nr` the rest normal, `info` [arm ? 1 : 0, 0, 0, along], `st` the uv. Call at the top level: the relief's steps are screen derivatives. */
export function paintWing(p: N, nr: N, info: N, st: N, pal: Palette): Painted {
  const arm: N = step(0.5, info.x).toVar(), s: N = fract(st.x).toVar(), t: N = st.y;
  // the flight webbing (panels 0 to 3) is torn; the skin in front of the elbow, spine webs and the frill are whole
  const free: N = step(st.x, 3.999).mul(one(arm)).toVar(), sail: N = step(4.999, st.x);
  const b: N = min(s, one(s)).toVar();
  const blot: N = vnoise(vec3(st.x.mul(4.5), t.mul(5), 1.7)).mul(0.6).add(vnoise(vec3(st.x.mul(15), t.mul(17), 4.1)).mul(0.4)).toVar();

  // ---- what is torn away: the ragged rim (the fingers reach it whole), holes, rips
  // (a soft, slow wave: the user found the edge too jagged on 2026-12-02; it was 0.035 at 23 a panel plus 0.03 at 70)
  const rag: N = vnoise(vec3(st.x.mul(9), 3, 0)).mul(0.022).add(vnoise(vec3(st.x.mul(27), 9, 0)).mul(0.008)).add(0.008).mul(smoothstep(0, 0.07, b).mul(0.85).add(0.15));
  const right: N = step(p.x, 0), L = damage(pal, 0), R = damage(pal, 1);
  let gap: N = one(rag).sub(t);
  L.holes.forEach((h, i) => {
    const c: N = mix(vec2(h[0], h[1]), vec2(R.holes[i][0], R.holes[i][1]), right), r: N = mix(vec2(h[2], h[3]), vec2(R.holes[i][2], R.holes[i][3]), right);
    gap = min(gap, length(st.sub(c).div(r)).sub(1).mul(0.03));
  });
  L.rips.forEach((a, i) => {
    const q: N = mix(vec3(a[0], a[1], a[2]), vec3(R.rips[i][0], R.rips[i][1], R.rips[i][2]), right), lean: N = mix(float(a[3]), float(R.rips[i][3]), right);
    const k: N = t.sub(q.y).div(one(q.y)), cx: N = q.x.add(lean.mul(k)).add(sin(t.mul(60).add(q.x.mul(50))).mul(0.016));
    gap = min(gap, select(t.greaterThan(q.y), abs(st.x.sub(cx)).sub(q.z.mul(k.add(0.25))).mul(0.5), float(1)));
  });
  gap = mix(float(1), gap, free).toVar();

  // ---- the webbing: orange-red in the middle, dark toward the edge and along the fingers, creased, burnt round every tear
  const edge: N = smoothstep(0.5, 0.97, t.add(blot.sub(0.5).mul(0.25)));
  const between: N = smoothstep(0, 0.14, b).toVar();
  // creases run out from the wrist (more of them in the broad panel down to the flank): relief only, the light shows them;
  // faint arcs lie across, veins wander (both pigment)
  const lines: N = abs(fract(s.mul(mix(5.5, 10.5, step(2.999, st.x))).add(st.x.sub(s).mul(0.37)).add(sin(t.mul(9)).mul(0.05))).sub(0.5)).mul(2);
  const crease: N = one(smoothstep(0, 0.16, lines)).mul(smoothstep(0.05, 0.5, t)).mul(step(st.x, 3.999)).toVar();
  const arcs: N = max(sin(t.mul(42).add(blot.mul(5))).sub(0.75), 0).mul(4);
  const vein: N = one(smoothstep(0, 0.07, abs(vnoise(vec3(st.x.mul(6), t.mul(7), 9.3)).sub(0.5)))).mul(between);
  const grain: N = vnoise(vec3(st.x.mul(60), t.mul(48), 2.2));
  const rim: N = smoothstep(0, 0.035, gap).toVar();
  const web: N = mix(v3(pal.wingMid), v3(pal.wingEdge), edge).mul(blot.mul(0.34).add(0.8)).mul(grain.mul(0.12).add(0.94))
    .mul(between.mul(0.42).add(0.58)).mul(one(arcs.mul(0.07))).mul(one(vein.mul(0.2))).mul(rim.mul(0.72).add(0.28)).mul(smoothstep(0, 0.3, t).mul(0.34).add(0.66));
  const sailC: N = v3(pal.web).mul(sin(s.mul(PI)).max(0).mul(0.4).add(0.6));

  // ---- the arm and the fingers: scaled only on top, like armour, and plainer, paler skin underneath (the user, 2026-12-02;
  // before, the body's scales lay all round them). The top is the rest pose's: the wing opens by turning about the upright.
  const top: N = smoothstep(ARM_TOP[0], ARM_TOP[1], nr.y).toVar();
  const sc = scaled(p, pal, arm.mul(top));
  const under: N = mix(v3(pal.arm), v3(pal.wingMid), ARM_UNDER).mul(grain.mul(0.1).add(0.95));
  const limb: N = mix(under, v3(pal.arm).mul(sc.tone), top);

  const h: N = sc.h.sub(crease.mul(one(arm)).mul(0.004)).toVar();
  return {
    albedo: mix(mix(web, sailC, sail), limb, arm), emit: vec3(0), hx: dFdx(h), hy: dFdy(h),
    // light comes through the thin skin: most in a panel's middle, little beside the fingers and round a tear, none through the arm
    thin: v3(pal.thin).mul(between.mul(0.7).add(0.3)).mul(rim).mul(one(edge.mul(0.6))).mul(one(arm)),
    keep: gap.greaterThan(0),
    // the arm and the fingers shine as the body does, the thin skin less
    ...(pal.sheen > 0 ? { sheen: mix(float(WEB.sheen), float(1), arm) } : {}),
  };
}
