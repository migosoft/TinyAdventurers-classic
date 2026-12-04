// The real skins for tests (#493): the Paladin's and the gear's, built from their exported Blender files once per test file. Tests only; the game's bundle never imports this.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mergeBlend } from '../skin/blendPart';
import { buildGearSkin, type GearSkin } from '../gear/shapes';
import { buildPaladinSkin, type PaladinSkin } from './body';

// (vitest runs from the client folder; `import.meta.url` is not a file url in a jsdom test)
const read = (name: string) => JSON.parse(readFileSync(join(process.cwd(), 'assets-src', name), 'utf8'));
let body: PaladinSkin | null = null, gear: GearSkin | null = null;
export const testPaladinSkin = (): PaladinSkin => (body ??= buildPaladinSkin(read('paladin/body.json')));
export const testGearSkin = (): GearSkin => (gear ??= buildGearSkin(mergeBlend(readdirSync(join(process.cwd(), 'assets-src', 'gear')).filter((f) => f.endsWith('.json')).map((f) => read(`gear/${f}`)))));
