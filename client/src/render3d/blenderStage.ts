// The stage of the ?r3d=blender page (#514): does a part modelled in Blender look better than one built in code? The boss hall of the
// ranger's page (`createHallStage`: torches, the knight on WASD for size) with four pieces of the Paladin in a row, left to right:
// code helmet, Blender helmet, code shield, Blender shield. All four use one material (paladin/spikeMaterial.ts), so only the shapes differ.
// The Blender ones are client/assets-src/paladin/*.json (re-exported with scripts/blender/export-skin.py from the .blend), the code ones
// `buildHelm` and `buildKiteShield`. Helmets hang at head height (origin 1.6), shields stand upright with the point 0.25 off the floor.
// Query: `&spin=0` (no turntable; else one turn per 12 s), `&turn=<deg>` (the fixed turn of the pieces; `&yaw=` is the camera's), `&t=<s>` (pins the page's clock), `&zoom=`,
// `&light=work|game`, `&only=helm|shield`. Readout: `window.__r3d.pieces` (the pieces drawn).
import { Group, Mesh, type Vector4 } from 'three/webgpu';
import blendHelm from '../../assets-src/paladin/helm.json';
import blendShield from '../../assets-src/paladin/kite-shield.json';
import { buildKiteShield } from './gear/kiteShield';
import { HALL_CENTRE, createHallStage, hallMap, queryNum } from './lichStage';
import type { Stage } from './host';
import { buildHelm } from './paladin/helm';
import { spikeMaterial } from './paladin/spikeMaterial';
import { partFromBlend } from './skin/blendPart';
import { geometryOf } from './skin/layer';
import type { SkinPart } from './skin/mesh';
import type { R3dParams } from './params';
import type { Assets, View } from './view';

/** Tiles per builder unit (a builder unit is 10 game px, a tile 16), the spacing of the pieces (tiles) and one turn of the turntable (s). */
const SCALE = 10 / 16, GAP = 0.55, TURN_S = 12;
/** Where the hall's camera looks, from the boss's place (tiles): the row is shifted back so that it stands in the middle of the picture. */
const CAM = { x: 0.4, z: -0.5 };
/** The turn that shows a piece's front (+z) to the camera, rad. */
const FRONT = 0;

interface Piece { part: SkinPart; /** Height of the part's origin over the floor (builder units). */ at: number; kind: 'helm' | 'shield' }

const lowest = (p: SkinPart): number => { let m = Infinity; for (let i = 1; i < p.position.length; i += 3) m = Math.min(m, p.position[i]); return m; };

export function createBlenderStage(assets: Assets, p: R3dParams, search: string, host?: Parameters<typeof createHallStage>[5]): Stage {
  const q = new URLSearchParams(search);
  const only = q.get('only'), spin = q.get('spin') !== '0', yaw = queryNum(q, 'turn'), pin = queryNum(q, 't');
  const shield = (part: SkinPart): Piece => ({ part, at: 0.25 - lowest(part), kind: 'shield' });
  const all: Piece[] = [
    { part: buildHelm(), at: 1.6, kind: 'helm' }, { part: partFromBlend(blendHelm, 'helm', { head: 0 }), at: 1.6, kind: 'helm' },
    shield(buildKiteShield()), shield(partFromBlend(blendShield, 'kiteShield', { shield: 0 })),
  ];
  const pieces = all.filter((x) => only !== 'helm' && only !== 'shield' ? true : x.kind === only);
  const row = { x: HALL_CENTRE.x, z: HALL_CENTRE.z };
  /** The pieces in the view: their place uniforms (x, lift, z; the yaw is the page's) and the group in the scene. */
  let drawn: { root: { value: Vector4 }; x: number; y: number }[] = [], group: Group | null = null;

  const inner = createHallStage(assets, p, hallMap([]), search, {
    name: 'blender', ready: () => true, at: { x: row.x - CAM.x, z: row.z - CAM.z }, pin, sim: () => undefined, ents: () => ({ ents: [], drain: null }), buttons: () => [],
    label: (clock) => `blender (#514): code helm, Blender helm, code shield, Blender shield; t ${clock.toFixed(2)} s; WASD moves the knight`,
  }, host);

  return {
    ...inner,
    built(view: View): void {
      group?.removeFromParent();
      drawn = [];
      view.attach?.((k) => {
        group = new Group();
        pieces.forEach((pc, i) => {
          const m = spikeMaterial(k), mesh = new Mesh(geometryOf(pc.part), m.material);
          m.scale.value = SCALE;
          mesh.frustumCulled = false;   // the vertex stage places it: its bounds are not where it is drawn
          group!.add(mesh);
          drawn.push({ root: m.root, x: row.x + (i - (pieces.length - 1) / 2) * GAP, y: pc.at * SCALE });
        });
        return group;
      });
    },
    frame(c): number {
      const t = pin ?? c.now, turn = yaw !== null ? (yaw * Math.PI) / 180 : spin ? (t / TURN_S) * 2 * Math.PI : 0;
      for (const d of drawn) d.root.value.set(d.x, d.y, row.z, FRONT + turn);
      const n = inner.frame(c);
      const r = window.__r3d as unknown as Record<string, unknown> | undefined;
      if (r) r.pieces = drawn.length;
      return n;
    },
  };
}
