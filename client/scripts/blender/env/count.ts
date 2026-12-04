// spike #518: how big the kit laid over the stone page's map is
import { stoneMap } from '../../../src/render3d/stone/stoneMap';
import { kitArrays } from '../../../src/render3d/spike518';
const m = stoneMap(), a = kitArrays(m);
console.log(`map ${m.w}x${m.h}, kit ${a.index.length / 3} triangles, ${a.position.length / 3} vertices`);
