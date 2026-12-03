// The skin figures' meshes in the view (#377, moved here from the demon's layer.ts; #379, #442): the skin is static geometry (made once per
// layer from the skin file, shared by every owner); per owner the figure's meshes with that owner's materials and its own bone matrices,
// which the instance carries (`BuiltInst.bones`). A figure's own parts, meshes and paint uniforms come in by a config. No hull, no id
// pass. A view built after a lost device makes its own layer and geometry.
import { BufferAttribute, BufferGeometry, Matrix4, Mesh, type MeshBasicNodeMaterial, type Scene } from 'three/webgpu';
import type { BuiltInst } from '../built';
import { packLook } from '../models/instances';
import { FIGURE_ORDER } from '../models/nodes';
import type { BuiltLayer } from '../lich/layer';
import type { LichUniforms } from '../lich/nodes';
import type { Skin, SkinPart } from './mesh';
import type { UniformArrayNode } from './nodes';

/** The frames an owner may be missing before its meshes and materials are freed. */
const GONE_FRAMES = 300;

/** What a layer needs of an owner's materials: the shared uniforms, the bone matrices, and freeing. */
export interface SkinMats { u: LichUniforms; bones: UniformArrayNode; dispose(): void }

/** The sun's pass (#486): its scene, and one owner's depth-only material (`sunSkinMaterial`, skin/nodes.ts). Null: no sun. */
export interface SunSkin { scene: Scene; material(m: SkinMats): MeshBasicNodeMaterial }

export interface SkinLayerConfig<M extends SkinMats> {
  /** How many bones the skeleton has. */
  bones: number;
  /** The figure's skin, or null until it is loaded. */
  skin(): Skin | null;
  /** One owner's materials. */
  make(inst: BuiltInst): M;
  /** The geometries made once per layer and shared by every owner. */
  geometries(skin: Skin): BufferGeometry[];
  /** One owner's meshes, in draw order; `add` makes a mesh in the scene. */
  meshes(mats: M, geoms: BufferGeometry[], add: (g: BufferGeometry, mat: MeshBasicNodeMaterial, order: number) => Mesh): Mesh[];
  /** `BuiltInst.paint` into the owner's own uniforms. */
  paint?(mats: M, paint: Float32Array): void;
  /** Which of the owner's meshes show, from `BuiltInst.show`; called each frame after they are made visible, only for an instance that has `show`. */
  shown?(meshes: Mesh[], show: number): void;
}

interface Res<M> {
  mats: M; meshes: Mesh[]; mats4: Matrix4[];
  /** The sun's pass: the owner's depth-only material and, for each of its opaque meshes, a twin (null for the others), in `meshes`' order. */
  sun: MeshBasicNodeMaterial | null; twins: (Mesh | null)[];
  /** Frames since the owner was last drawn; `stamp`: the frame it last was. */
  gone: number; stamp: number;
}

export function geometryOf(p: SkinPart): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(p.position, 3));
  g.setAttribute('normal', new BufferAttribute(p.normal, 3));
  g.setAttribute('info', new BufferAttribute(p.info, 4));
  // a part without uv gets zeros: one material may draw parts with and without them
  g.setAttribute('uv', new BufferAttribute(p.uv ?? new Float32Array((p.position.length / 3) * 2), 2));
  g.setAttribute('skinIndex', new BufferAttribute(Uint16Array.from(p.skinIndex), 4));
  g.setAttribute('skinWeight', new BufferAttribute(p.skinWeight, 4));
  g.setIndex(new BufferAttribute(p.index, 1));
  return g;
}

/** `count` indices of `g` from `start` as a geometry of their own, on `g`'s buffers. */
export function rangeOf(g: BufferGeometry, start: number, count: number): BufferGeometry {
  const o = new BufferGeometry();
  for (const name of Object.keys(g.attributes)) o.setAttribute(name, g.attributes[name]);
  o.setIndex(g.index);
  o.setDrawRange(start, count);
  return o;
}

export class SkinLayer<M extends SkinMats> implements BuiltLayer {
  drawn = 0;
  private readonly owners = new Map<number, Res<M>>();
  private readonly seen = new Set<number>();
  private readonly scratch = new Float32Array(12);
  private geoms: BufferGeometry[] | null = null;
  private frames = 0;

  constructor(private readonly scene: Scene, private readonly o: SkinLayerConfig<M>, private readonly sun: SunSkin | null = null) {}

  /** The figure's geometries, shared by every owner; null until the skin file is loaded. */
  private geometries(): BufferGeometry[] | null {
    if (this.geoms) return this.geoms;
    const skin = this.o.skin();
    if (!skin) return null;
    return (this.geoms = this.o.geometries(skin));
  }

  frame(insts: readonly BuiltInst[], slotOf: (id: number) => number): void {
    const seen = this.seen;
    seen.clear();
    let drawn = 0;
    const geoms = this.geometries(), stamp = ++this.frames, bones = this.o.bones;
    for (const i of insts) {
      if (seen.has(i.owner)) continue;
      seen.add(i.owner);
      if (!geoms || !i.bones) continue;
      const r = this.res(i, geoms);
      r.gone = 0; r.stamp = stamp;
      const u = r.mats.u, s = this.scratch;
      packLook(s, 0, i, slotOf(i.owner), 0);
      u.root.value.set(i.x, i.lift, i.z, i.yaw);
      u.scale.value = i.scale;
      u.tint.value.set(s[0], s[1], s[2], s[3]);
      u.seen.value.set(s[4], s[5], s[6], s[7]);
      u.flags.value.set(s[8], s[9], s[10], s[11]);
      u.levels.value.set(i.levels[0], i.levels[1], i.levels[2], i.levels[3]);
      if (i.paint) this.o.paint?.(r.mats, i.paint);
      const src = i.bones;
      for (let b = 0; b < bones; b++) { const e = r.mats4[b].elements; for (let k = 0; k < 16; k++) e[k] = src[b * 16 + k]; }
      for (const m of r.meshes) m.visible = true;
      if (i.show !== undefined) this.o.shown?.(r.meshes, i.show);
      // a twin casts only what its mesh shows (a gear part the owner does not carry casts nothing)
      r.twins.forEach((t, k) => { if (t) t.visible = r.meshes[k].visible; });
      drawn++;
    }
    for (const [owner, r] of this.owners) {
      if (r.stamp === stamp) continue;
      for (const m of r.meshes) m.visible = false;
      for (const t of r.twins) if (t) t.visible = false;
      if (++r.gone >= GONE_FRAMES) { this.free(r); this.owners.delete(owner); }
    }
    this.drawn = drawn;
  }

  dispose(): void {
    for (const r of this.owners.values()) this.free(r);
    this.owners.clear();
    this.geoms?.forEach((g) => g.dispose());
    this.geoms = null;
    this.drawn = 0;
  }

  private res(i: BuiltInst, geoms: BufferGeometry[]): Res<M> {
    let r = this.owners.get(i.owner);
    if (!r) {
      const mats = this.o.make(i);
      const add = (g: BufferGeometry, mat: MeshBasicNodeMaterial, order: number): Mesh => {
        const m = new Mesh(g, mat);
        m.frustumCulled = false;
        m.renderOrder = order;
        this.scene.add(m);
        return m;
      };
      const meshes = this.o.meshes(mats, geoms, add);
      // the uniform array's own matrices: written each frame, uploaded by the node
      r = { mats, meshes, mats4: mats.bones.array as Matrix4[], sun: null, twins: [], gone: 0, stamp: 0 };
      // the sun's twins: the opaque meshes (not the outline hull nor the see-through crystals, which draw in other orders) again, depth only
      if (this.sun) {
        const mat = (r.sun = this.sun.material(mats));
        r.twins = meshes.map((m) => {
          if (m.renderOrder !== FIGURE_ORDER) return null;
          const t = new Mesh(m.geometry, mat);
          t.frustumCulled = false;
          this.sun!.scene.add(t);
          return t;
        });
      }
      this.owners.set(i.owner, r);
    }
    return r;
  }

  private free(r: Res<M>): void {
    for (const m of r.meshes) this.scene.remove(m);
    for (const t of r.twins) if (t) this.sun!.scene.remove(t);
    r.sun?.dispose();
    r.mats.dispose();
  }
}
