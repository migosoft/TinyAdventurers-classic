// The Ranger's real skin for tests (#486): built from its exported Blender files once per test file. Tests only; the game's bundle never imports this.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mergeBlend } from '../skin/blendPart';
import { buildRangerSkin, type RangerSkin } from './body';

let skin: RangerSkin | null = null;
export const testRangerSkin = (): RangerSkin => (skin ??= buildRangerSkin(mergeBlend(['body', 'clothes'].map((n) => JSON.parse(readFileSync(join(process.cwd(), 'assets-src', 'ranger', `${n}.json`), 'utf8'))))));
