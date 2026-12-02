// The demon's skin as a file, built ahead of time by scripts/build-demon-skin.ts and fetched by the game. The format and the loader are
// the shared ones (../skin/file.ts, #377); this file names the demon's parts and its url.
import { decodeSkin, encodeSkin, loadSkin, setSkin, skinFileHash, SKIN_VERSION } from '../skin/file';
import type { DemonSkin } from './body';

export { SKIN_VERSION, decodeSkin, encodeSkin, skinFileHash };

/** The demon's parts, in the file's order. */
export const SKIN_PARTS = ['body', 'tail', 'tubes', 'web', 'cloth', 'blade', 'iron'] as const;
const DEMON_SKIN_URL = 'assets/demon-skin.bin';

/** The skin, once `assets/demon-skin.bin` is fetched and decoded; null until then, and for good if that failed (one warning). */
export const demonSkin = (): DemonSkin | null => loadSkin(DEMON_SKIN_URL, SKIN_PARTS) as DemonSkin | null;
/** Tests and the dev pages' replays: sets the skin; null lets the next `demonSkin()` fetch again. */
export const setDemonSkin = (s: DemonSkin | null): void => setSkin(DEMON_SKIN_URL, s);
