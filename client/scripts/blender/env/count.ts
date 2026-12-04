// spike #518: how big the kits laid over the stone page's map are
import { stoneMap, zoneKinds, STONE_HALL } from '../../../src/render3d/stone/stoneMap';
import { kit3Arrays, kitArrays, setKitSource } from '../../../src/render3d/spike518';
import { stoneField } from '../../../src/render3d/stone/field';
import { withHall } from '../../../src/render3d/heights';
const m = stoneMap(), f = stoneField(m, zoneKinds(m));
const tri = (a: { index: Uint32Array }) => a.index.length / 3;
console.log(`map ${m.w}x${m.h}: v2 kit ${tri(kitArrays(m))} triangles; v3 kit ${tri(kit3Arrays(m, f))}`);
const tall = withHall(m, 12, STONE_HALL);
setKitSource(tall);
console.log(`v3 kit with the hall's walls at 12 tiles: ${tri(kit3Arrays(m, f))}`);
