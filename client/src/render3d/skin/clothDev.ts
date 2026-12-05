// Dev hooks of the cloth (#524): URL overrides of a piece's look, a wind, and the list a dev page's overlay draws. Neutral code.
import type { ClothCollider, ClothFrame, ClothPiece, ClothState } from './cloth';

/** `seen` is cleared by the dev page each frame and filled by a figure's cloth step only while `dbg` is set. */
export const CLOTH_DEV: { dbg: boolean; wind: [number, number] | null; seen: { piece: ClothPiece; state: ClothState; cs: readonly ClothCollider[]; f: ClothFrame }[] } = { dbg: false, wind: null, seen: [] };

/** `&cloth=dbg`, `&wind=<tiles/s>,<deg>` (world x east, z south) and `&cloth.<piece>.<key>=<n>` (an existing look key, a finite number). */
export function clothQuery(search: string, pieces: readonly ClothPiece[]): void {
  const q = new URLSearchParams(search);
  if (q.get('cloth') === 'dbg') CLOTH_DEV.dbg = true;
  const w = q.get('wind')?.split(',').map(Number);
  if (w && w.length === 2 && w.every(Number.isFinite)) { const a = w[1] * Math.PI / 180; CLOTH_DEV.wind = [w[0] * Math.cos(a), w[0] * Math.sin(a)]; }
  for (const [k, v] of q) {
    const m = /^cloth\.([^.]+)\.(.+)$/.exec(k), p = m && pieces.find((x) => x.name === m[1]), n = v.trim() === '' ? NaN : Number(v);
    if (p && Object.hasOwn(p.look, m![2]) && Number.isFinite(n)) (p.look as unknown as Record<string, number>)[m![2]] = n;
  }
}

/** The pieces' looks as TS object-literal lines, for pasting back. */
export function clothPrint(pieces: readonly ClothPiece[]): string {
  return pieces.map((p) => `${p.name}: { ${Object.entries(p.look).map(([k, v]) => `${k}: ${v}`).join(', ')} },`).join('\n');
}
