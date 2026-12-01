// What the demon's paint files share (#442): the pose's uniforms, and the shared noise (skin/nodes.ts, #377), re-exported so the paint
// files keep their imports. Its own file because the paint files build their functions when they load, before nodes.ts has.
import type { Vector4 } from 'three/webgpu';

export { fn, sstep, hash3, hash1, vnoise, fbm, voro, type Painted } from '../skin/nodes';

/** `life`: clock s, fold, billow, breath; `beat`: heart beats, the charge's place, the charge's strength, rune; `gaze`: x, y, squint. */
export interface PoseUniforms { life: { value: Vector4 }; beat: { value: Vector4 }; gaze: { value: Vector4 } }
