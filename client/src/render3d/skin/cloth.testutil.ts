// Test helper for the cloth tests (#524): does a segment pass through a piece's surface (its particle grid, two triangles a cell)? Neutral code.
type P = ArrayLike<number>;

/** Moeller-Trumbore: does the segment a to b meet the triangle (p0, p1, p2)? */
function hits(a: P, b: P, p0: P, p1: P, p2: P): boolean {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
  const h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
  if (Math.abs(det) < 1e-12) return false;
  const s = [a[0] - p0[0], a[1] - p0[1], a[2] - p0[2]], u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / det;
  if (u < 0 || u > 1) return false;
  const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det;
  if (v < 0 || u + v > 1) return false;
  const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det;
  return t >= 0 && t <= 1;
}

/** Does the segment a to b cross the surface of the `cols` x `rows` grid `pts` (3 numbers a particle, row by row)? A one-column grid has no surface. */
export function segmentCrossesGrid(pts: P, cols: number, rows: number, a: P, b: P): boolean {
  const at = (r: number, c: number): number[] => { const i = (r * cols + c) * 3; return [pts[i], pts[i + 1], pts[i + 2]]; };
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
    const p00 = at(r, c), p01 = at(r, c + 1), p10 = at(r + 1, c), p11 = at(r + 1, c + 1);
    if (hits(a, b, p00, p01, p10) || hits(a, b, p01, p11, p10)) return true;
  }
  return false;
}
