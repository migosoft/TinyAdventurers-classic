// The Ranger's meshes in the view (#486): a `SkinLayer` (skin/layer.ts) with the Ranger's ten parts and the shared gear's nine. The skins are
// static geometry (made once per layer from the two skin files, shared by every owner); per owner the body's ten meshes, the nine gear meshes
// (`shown` hides the ones its `show` mask leaves out) and, on the dev page's `&outline=1`, one hull mesh for each body and gear part,
// drawn before every figure (`HULL_FIRST`, nodes.ts). No id pass. A view built after a lost device makes its own layer and geometry.
import type { Mesh, Scene } from 'three/webgpu';
import { FIGURE_ORDER } from '../models/nodes';
import { SkinLayer, geometryOf, type SunSkin } from '../skin/layer';
import { gearGeometry, gearSkin } from '../gear/skinFile';
import { GEAR_BIT, GEAR_PARTS } from '../gear/table';
import { BONES, GEAR_BASE, HOOD_BIT, type RangerSkin } from './body';
import { HULL_FIRST, materialOf, type RangerMats } from './nodes';
import { SKIN_PARTS, rangerSkin } from './skinFile';

export { SKIN_PARTS } from './skinFile';

export class RangerLayer extends SkinLayer<RangerMats> {
  constructor(scene: Scene, make: () => RangerMats, sun: SunSkin | null = null) {
    super(scene, {
      bones: BONES,
      // both files are there, or nothing is drawn
      skin: () => (gearSkin() ? rangerSkin() : null),
      make,
      // the ten parts, then every gear part (its slot numbers moved to the Ranger's bones)
      geometries: (skin) => {
        const s = skin as RangerSkin, g = gearSkin()!;
        return [...SKIN_PARTS.map((k) => geometryOf(s[k])), ...GEAR_PARTS.map((k) => gearGeometry(g[k], GEAR_BASE))];
      },
      meshes: (mats, geoms, add) => {
        const n = SKIN_PARTS.length;
        const meshes: Mesh[] = SKIN_PARTS.map((part, k) => add(geoms[k], materialOf(mats, part), FIGURE_ORDER));
        GEAR_PARTS.forEach((_, k) => meshes.push(add(geoms[n + k], mats.gear, FIGURE_ORDER)));
        // the hulls, in the meshes' own order: body parts, then gear
        if (mats.hull) for (const g of geoms) meshes.push(add(g, mats.hull, HULL_FIRST));
        return meshes;
      },
      paint: (mats, p) => { mats.pose.life.value.fromArray(p, 0); },
      shown: (meshes, show) => {
        const n = SKIN_PARTS.length, all = n + GEAR_PARTS.length, hulls = meshes.length > all, up = (show & HOOD_BIT) !== 0;
        // the hood worn up: the hair without the locks and the raised hood, in place of the hair and the lowered hood
        SKIN_PARTS.forEach((part, k) => {
          if (part !== 'hair' && part !== 'hairUp' && part !== 'hood' && part !== 'hoodDown') return;
          meshes[k].visible = (part === 'hair' || part === 'hoodDown') !== up;
          if (hulls) meshes[all + k].visible = meshes[k].visible;
        });
        for (let k = 0; k < GEAR_PARTS.length; k++) {
          const on = (show & GEAR_BIT[GEAR_PARTS[k]]) !== 0;
          meshes[n + k].visible = on;
          if (hulls) meshes[all + n + k].visible = on;
        }
      },
    }, sun);
  }
}
