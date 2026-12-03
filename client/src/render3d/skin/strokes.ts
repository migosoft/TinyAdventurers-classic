// Stroke fields: rasterises line paths (the rune glyphs of `src/runes.ts`) into a distance strip the paints sample for glowing lines. Pure, no GPU.
type Seg = readonly [number, number, number, number];

/** Parses the runes' path syntax (absolute M, L, H, V, Z) into line segments; a number that does not parse, or one missing, throws. */
function segments(path: string): Seg[] {
  const out: Seg[] = [];
  let x = 0, y = 0, sx = 0, sy = 0;
  const line = (nx: number, ny: number) => { out.push([x, y, nx, ny]); x = nx; y = ny; };
  for (const m of path.matchAll(/([MLHVZ])([^MLHVZ]*)/g)) {
    const n = m[2].trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (n.length < (m[1] === 'Z' ? 0 : 'MLHV'.indexOf(m[1]) < 2 ? 2 : 1) || n.some(Number.isNaN)) throw new Error(`stroke path '${path}': bad numbers after ${m[1]}`);
    switch (m[1]) {
      case 'M': x = sx = n[0]; y = sy = n[1]; break;
      case 'L': line(n[0], n[1]); break;
      case 'H': line(n[0], y); break;
      case 'V': line(x, n[0]); break;
      default: line(sx, sy);
    }
  }
  return out;
}

function distToSeg(px: number, py: number, [ax, ay, bx, by]: Seg): number {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/** Rasterises SVG-like paths (M, L, H, V, Z; absolute) drawn in `box` into one strip, a cell of `box * px` texels per path, side by side:
 *  each texel holds the distance to the nearest stroke, 0 on the stroke to 255 at `reach` box units or more.
 *  `cell` is one cell's width in texels (`box[0] * px`); `h` is `box[1] * px`. Distances are measured from texel centres. */
export function strokeField(paths: readonly string[], box: readonly [number, number], px: number, reach: number): { data: Uint8Array; w: number; h: number; cell: number } {
  if (!paths.length) return { data: new Uint8Array([255]), w: 1, h: 1, cell: 1 };
  const cell = Math.round(box[0] * px), h = Math.round(box[1] * px), w = cell * paths.length;
  const data = new Uint8Array(w * h);
  paths.forEach((p, k) => {
    const segs = segments(p);
    for (let j = 0; j < h; j++) for (let i = 0; i < cell; i++) {
      let d = Infinity;
      for (const s of segs) d = Math.min(d, distToSeg((i + 0.5) / px, (j + 0.5) / px, s));
      data[j * w + k * cell + i] = Math.round(255 * Math.min(1, d / reach));
    }
  });
  return { data, w, h, cell };
}
