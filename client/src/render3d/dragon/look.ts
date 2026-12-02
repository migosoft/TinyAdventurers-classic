// What tells one dragon from another in its shape (#377): the proportions baked into each kind's skin. Colours are the paint's.
// The numbers are the look spike's sets (#358), per the design's table 7.4.
export type DragonKind = 'red' | 'white' | 'gold';

export interface DragonLook {
  kind: DragonKind;
  /** Against the red dragon. It is not built into the skin: it is the figure's unit (white and red are the server's sizes). */
  size: number;
  /** Length factors of the neck, the tail and the wing's bones; the girth of trunk and tail. (The wings are 15 % larger than the look spike's: the user, 2026-12-02.) */
  neck: number; tail: number; girth: number; wing: number;
  /**
   * The spines along the back. `rows`: 2 splits the row in two over the back. `thorn`: a thick hooked rose thorn; `icicle`: tall,
   * narrow, nearly straight; `ray`: a thin rod. `hook`: how far the tip leans back. `webbed`: skin between neighbours.
   */
  spines: { rows: 1 | 2; style: 'thorn' | 'icicle' | 'ray'; height: number; hook: number; webbed: boolean };
  /** Length factors of the horn pairs (0: none); `frill`: skin between the cheek horns. */
  horns: { main: number; cheek: number; third: number; frill: number; /** 1: the main horns are wavy (the red dragon's); absent or 0: a plain curve. */ wave?: number };
  /** How torn the wings' trailing edge is: 1 the look spike's red dragon (halved for every kind on 2026-12-02: the user found the membrane too ripped). */
  wingDamage: number;
  /** The skin's fineness, chosen so the body has 200 000 to 250 000 points (the build script fails outside that). */
  cell: number;
}

export const LOOKS: Record<DragonKind, DragonLook> = {
  red: {
    kind: 'red', size: 1, neck: 1, tail: 1.28, girth: 1, wing: 1.15,
    spines: { rows: 2, style: 'thorn', height: 1, hook: 1, webbed: false },
    horns: { main: 1, cheek: 1, third: 0, frill: 0, wave: 1 }, wingDamage: 0.5, cell: 0.017,
  },
  white: {
    kind: 'white', size: 0.8, neck: 0.94, tail: 1.2, girth: 1.06, wing: 1.03,
    spines: { rows: 1, style: 'icicle', height: 1.15, hook: 0.4, webbed: false },
    horns: { main: 0.72, cheek: 1.6, third: 0, frill: 1 }, wingDamage: 0.25, cell: 0.017,
  },
  gold: {
    kind: 'gold', size: 1.15, neck: 1.08, tail: 1.3, girth: 1.03, wing: 1.2,
    spines: { rows: 1, style: 'ray', height: 1.45, hook: 0.6, webbed: true },
    horns: { main: 1.1, cheek: 1.15, third: 0.935, frill: 0 }, wingDamage: 0.2, cell: 0.017,
  },
};
