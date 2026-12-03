// A human figure's way of moving (#486): the numbers the shared motion machine (motion.ts) reads. Each figure has one table.

/**
 * - `stride`: builder units the body travels in one whole cycle (two steps) at the machine's reference speed (`HUMAN_MOTION.pace`).
 * - `track`: units between the two feet's lines while it goes. `bounce`: units the hips rise and fall with each step.
 * - `sway`: rad the hips roll over the standing leg. `upright`: 0..1, how much of the machine's forward lean at speed it leaves out.
 * - `shiftEvery`: [least, most] s between two shifts of the weight while it stands. `settle`: 1/s, how fast a shift of the weight settles.
 * - `twist`: rad the trunk may turn from the legs toward the aim. `toes`: rad the heel is lifted off the floor in a step (1: high on the balls of the feet).
 * - `breath`: rad the chest moves with a breath. `armSwing`: rad the arms swing with the legs.
 */
export interface HumanStyle { stride: number; track: number; bounce: number; sway: number; upright: number; shiftEvery: [number, number]; settle: number; twist: number; toes: number; breath: number; armSwing: number }
