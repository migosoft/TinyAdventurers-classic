// The film curve of three.js (`ACESFilmicToneMapping`) and the sRGB curve, as numbers (#344, #442). The view itself maps no tones; what
// was designed on a page that does (the lava's mockup, the demon's look spike) puts its colours through this curve: the lava's glow and
// the demon's paint in their shaders (lava/lavaNodes.ts, demon/nodes.ts), the demon's effects here in `shown`.

/** The curve's two matrices, as rows. */
export const ACES = {
  toAces: [[0.59719, 0.35458, 0.04823], [0.076, 0.90834, 0.01566], [0.0284, 0.13383, 0.83777]],
  fromAces: [[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]],
} as const;
/** The luminance weights the bloom reads a colour's brightness with. */
export const LUM = [0.2126, 0.7152, 0.0722] as const;

const fit: [number, number, number] = [0, 0, 0];
/**
 * A colour in linear light (`gain` times) as a page with the film curve shows it, in place (exposure 1). Where the light is above 1
 * the colour is kept that much above 1, which is what the view's bloom picks up.
 */
export function shown(c: [number, number, number], gain = 1): [number, number, number] {
  const r = Math.max(0, c[0] * gain), g = Math.max(0, c[1] * gain), b = Math.max(0, c[2] * gain), A = ACES.toAces, B = ACES.fromAces;
  for (let i = 0; i < 3; i++) {
    const v = (A[i][0] * r + A[i][1] * g + A[i][2] * b) / 0.6;
    fit[i] = (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
  }
  const over = Math.max(1, LUM[0] * r + LUM[1] * g + LUM[2] * b);
  for (let i = 0; i < 3; i++) {
    const o = Math.min(1, Math.max(0, B[i][0] * fit[0] + B[i][1] * fit[1] + B[i][2] * fit[2]));
    c[i] = (o < 0.0031308 ? o * 12.92 : 1.055 * o ** (1 / 2.4) - 0.055) * over;
  }
  return c;
}
