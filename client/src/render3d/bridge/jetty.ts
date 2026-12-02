// The woodland pond's jetty as geometry (#474; "drawn for this game with Claude Code"): weathered planks on two stringers, the stringers
// on cross logs between pairs of round posts standing in the water. It runs from the bank out over the pond and just stops: no rail,
// open sides. Built by the wooden bridges' carpenter (`woodwork` in bridge.ts) in their frame, streams and material, so a jetty is of
// the bridges' wood; what makes it a jetty is in JETTY below. Like a bridge it is seeded from the deck's place.
import type { Deck } from '../pond/pondField';
import { BEAM_H, BEAM_IN, BEAM_W, GAP, LOG_H, LOG_W, PLANK_TH, PLANK_W, POLE, POST_FOOT, POST_OUT, POST_R, TIMBER, blend, rgbOf, woodwork, type BridgeArrays, type V3 } from './bridge';

/** The jetty's look, every number a first guess until the look is judged (tiles, radians, shares). */
export const JETTY = {
  /** A plank's bleach toward the worn tone, least and most (a bridge's: 0.1 to 0.65): the jetty has stood in the weather for years. */
  worn: [0.3, 0.9],
  /** A plank's ends lie this far outside the deck's rect (least, most): the planks are of different lengths. */
  over: [0.0, 0.1],
  /** One plank in `short` stops short of the rect's edge at one end, by this much (least, most): a broken end. */
  short: 0.14, shortBy: [0.04, 0.12],
  /** One gap in `wide` is a wide one (least, most): a plank has shrunk or shifted. */
  wide: 0.16, wideGap: [0.04, 0.06],
  /** One plank in `askew` is turned as far as its gap allows without closing it (this share of the gap at its end; the others at most 0.4, as a bridge's). */
  askew: 0.2, askewBy: 0.5, // half the gap is the plank's own side of it: more would cut into its neighbour
  /** A plank's top lies up to `drop` under the deck's height, and one end up to `tilt` (a slope) lower than the other: slightly uneven, never above the deck. */
  drop: 0.008, tilt: 0.014,
  /** Pairs of posts: about this many tiles apart; the pair at the tip stands this far inside it. */
  step: 1.3, tipIn: 0.11,
  /** How high a post stands over the deck: the tip's pair (least, most), the others; one post in `cut` was sawn off level with the deck. */
  tipStub: [0.13, 0.24], stub: [0.04, 0.13], cut: 0.3,
  /** A post's top strays this far off its foot (either way); one post of the jetty leans outward by `lean`. */
  stray: 0.03, lean: 0.1,
  /** Cross braces between the posts of the outermost `braced` pairs (the deep end): half-width, the height they reach down to. */
  braced: 2, braceR: 0.022, braceFoot: -0.8,
} as const;

/**
 * The jetty of a deck, in world tiles. The planks' tops lie at the deck's height (at most `drop` + `tilt` under it) where `deckAt`
 * lifts the feet: the rect, grown by half a tile at an end that lands, where a sloping plank leads down to the bank. Nothing reaches
 * past an end over water (`Deck.wet`).
 */
export function buildJetty(deck: Deck): BridgeArrays {
  const { rnd, between, either, piece, plankTone, ramp, arrays } = woodwork(deck);
  const wet = deck.wet ?? [false, false];
  // The builder's frame: [along the way, up, across it]. T0..T1 the deck's reach, C0..C1 the rect across.
  const T0 = (deck.alongX ? deck.x0 : deck.z0) - (wet[0] ? 0 : 0.5), T1 = (deck.alongX ? deck.x1 : deck.z1) + (wet[1] ? 0 : 0.5);
  const C0 = deck.alongX ? deck.z0 : deck.x0, C1 = deck.alongX ? deck.z1 : deck.x1, mid = (C0 + C1) / 2, top = deck.y;
  const timber = rgbOf(TIMBER);

  // The planks: widths drawn until the way is full, then fitted to it.
  const widths: number[] = [];
  for (let sum = 0; sum < T1 - T0;) sum += widths[widths.length] = between(PLANK_W);
  const fit = (T1 - T0) / widths.reduce((s, w) => s + w, 0);
  let t = T0;
  widths.forEach((w0, i) => {
    const w = w0 * fit, gap = rnd() < JETTY.wide ? between(JETTY.wideGap) : between(GAP);
    let a = C0 - between(JETTY.over), b = C1 + between(JETTY.over);
    if (rnd() < JETTY.short) { if (rnd() < 0.5) a = C0 + between(JETTY.shortBy); else b = C1 - between(JETTY.shortBy); }
    // the plank at an end over water lies square: its corner would reach past the tip
    const last = (i === 0 && wet[0]) || (i === widths.length - 1 && wet[1]);
    const half = (b - a) / 2, turn = last ? 0 : either(((rnd() < JETTY.askew ? JETTY.askewBy : 0.4) * gap) / half), tilt = either(JETTY.tilt);
    const y = top - rnd() * JETTY.drop - Math.abs(tilt) - PLANK_TH / 2;
    piece([t + w / 2, y, (a + b) / 2], [Math.sin(turn) * half, tilt, Math.cos(turn) * half], [0, PLANK_TH / 2, 0], [(Math.cos(turn) * (w - gap)) / 2, 0, (-Math.sin(turn) * (w - gap)) / 2], plankTone(JETTY.worn));
    t += w;
  });
  // The sloping plank at an end that lands: from under the last plank down to the bank.
  const board = (): [number, number][] => [[C0 - between(JETTY.over), C1 + between(JETTY.over)]];
  if (!wet[0]) ramp(T0, -1, top, board);
  if (!wet[1]) ramp(T1, 1, top, board);

  // The two stringers the planks lie on.
  const beamTop = top - JETTY.drop - 2 * JETTY.tilt - PLANK_TH;
  for (const c of [C0 + BEAM_IN, C1 - BEAM_IN]) piece([(T0 + T1) / 2, beamTop - BEAM_H / 2, c + either(0.015)], [(T1 - T0) / 2 - 0.03, 0, 0], [0, BEAM_H / 2, 0], [0, 0, BEAM_W / 2], timber);

  // Pairs of posts with a cross log under the stringers: at the tip (an end that lands: where the rect begins, at the water's edge) and at even steps between.
  const P0 = wet[0] ? T0 + JETTY.tipIn : T0 + 0.5 + JETTY.tipIn, P1 = wet[1] ? T1 - JETTY.tipIn : T1 - 0.5 - JETTY.tipIn;
  const pairs = Math.max(2, Math.round((P1 - P0) / JETTY.step) + 1), leaner = Math.floor(rnd() * pairs * 2);
  for (let k = 0; k < pairs; k++) {
    const at = P0 + ((P1 - P0) * k) / (pairs - 1), tip = (k === 0 && wet[0]) || (k === pairs - 1 && wet[1]);
    piece([at, beamTop - BEAM_H - LOG_H / 2, mid], [0, 0, (C1 - C0) / 2 + POST_OUT], [0, LOG_H / 2, 0], [LOG_W / 2, 0, 0], timber);
    for (const side of [-1, 1]) {
      const c = side < 0 ? C0 - POST_OUT : C1 + POST_OUT;
      const head = top + (tip ? between(JETTY.tipStub) : rnd() < JETTY.cut ? -0.004 : between(JETTY.stub));
      const leans = leaner === k * 2 + (side < 0 ? 0 : 1) ? side * JETTY.lean : either(JETTY.stray);
      // along the way a post's top never strays past an end over water
      const foot: V3 = [at, POST_FOOT, c], peak: V3 = [Math.min(Math.max(at + either(JETTY.stray), wet[0] ? T0 + 0.08 : -Infinity), wet[1] ? T1 - 0.08 : Infinity), head, c + leans];
      const turn = either(0.5), r = POST_R * (1 + either(0.12)), c0 = blend(foot, peak, 0.5);
      piece(c0, [peak[0] - c0[0], peak[1] - c0[1], peak[2] - c0[2]], [Math.cos(turn) * r, 0, Math.sin(turn) * r], [-Math.sin(turn) * r, 0, Math.cos(turn) * r], blend(timber, rgbOf(POLE), rnd() * 0.5), true);
    }
    // shortcut: a deck knows no depth, so the pairs nearest an end over water are braced (a jetty ends over deep water in practice);
    // read the field's depth at the pair when a jetty is seen braced in the shallows.
    const fromTip = Math.min(wet[0] ? k : Infinity, wet[1] ? pairs - 1 - k : Infinity);
    if (fromTip < JETTY.braced) {
      const hi = beamTop - BEAM_H - LOG_H - 0.02, halfY = (JETTY.braceFoot - hi) / 2, halfC = (C1 - C0) / 2 + POST_OUT, l = Math.hypot(halfY, halfC);
      // the two cross each other side by side, not in each other
      for (const s of [-1, 1]) piece([at + s * JETTY.braceR, hi + halfY, mid], [0, halfY, s * halfC], [JETTY.braceR, 0, 0], [0, (s * halfC * JETTY.braceR) / l, (-halfY * JETTY.braceR) / l], blend(timber, rgbOf(POLE), rnd() * 0.4));
    }
  }
  return arrays();
}
