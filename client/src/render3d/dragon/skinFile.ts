// The dragons' skins as files, built ahead of time by scripts/build-dragon-skin.ts (one per kind) and fetched by the game. The format and
// the loader are the shared ones (../skin/file.ts); this file names the dragon's parts and its urls. A kind whose file is missing, cut
// short or of another version stays null (one warning): that dragon stays a card, the other kinds are not affected.
import { loadSkin, setSkin } from '../skin/file';
import { PARTS } from './body';
import type { DragonKind } from './look';

export const urlOf = (kind: DragonKind): string => `assets/dragon-${kind}-skin.bin`;

/** The kind's skin, once its file is fetched and decoded; null until then, and for good if that failed. */
export const dragonSkin = (kind: DragonKind): Record<(typeof PARTS)[number], import('../skin/mesh').SkinPart> | null =>
  loadSkin(urlOf(kind), PARTS) as Record<(typeof PARTS)[number], import('../skin/mesh').SkinPart> | null;
/** Tests and the dev pages' replays: sets the kind's skin; null lets the next `dragonSkin(kind)` fetch again. */
export const setDragonSkin = (kind: DragonKind, s: import('../skin/mesh').Skin | null): void => setSkin(urlOf(kind), s);
