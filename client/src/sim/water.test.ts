import { describe, expect, it } from 'vitest';
import { CONST, MOVE_MODE, TILE_ID } from '../generated/defs';
import type { Traits } from '../generated/Traits';
import { breathStep, canDive, drains, held, headUnderT, movementMode, waterSpeed, waterState, type WaterState } from './water';

const NONE: Traits = { phasing: false, invisibility: false, knock_immune: false, bodiless: false, breathless: false, swim: false, dive: false, water_breathing: false, unhindered: false };
const SWIMMER: Traits = { ...NONE, swim: true };
const DEEP = TILE_ID.DeepWater, SHALLOW = TILE_ID.ShallowWater, FLOOR = TILE_ID.Floor;

// The tables of server/src/dungeon/water.rs tests.
describe('water rules (mirror of dungeon/water.rs)', () => {
  it('water_state_table', () => {
    expect(waterState(FLOOR, false, 0, false, NONE)).toBe('dry');
    expect(waterState(SHALLOW, false, 0, true, SWIMMER)).toBe('wading');
    expect(waterState(DEEP, true, 5, false, NONE)).toBe('dry');
    expect(waterState(DEEP, false, 0.5, false, NONE)).toBe('swimming');
    expect(waterState(DEEP, false, 1.3, false, NONE)).toBe('under');
    expect(waterState(DEEP, false, 1.3, false, SWIMMER)).toBe('swimming');
    expect(waterState(DEEP, false, 0.5, true, SWIMMER)).toBe('under');
    expect(waterState(DEEP, false, 0.5, true, NONE)).toBe('swimming');
  });

  it('water_speed_table', () => {
    const un = { ...NONE, unhindered: true };
    for (const [s, def, sw] of [['wading', CONST.WADE_SPEED, CONST.WADE_SPEED], ['swimming', CONST.UNDER_SPEED, CONST.SWIM_SPEED], ['under', CONST.UNDER_SPEED, CONST.UNDER_SPEED]] as const) {
      expect(waterSpeed(s, NONE)).toBe(def);
      expect(waterSpeed(s, SWIMMER)).toBe(sw);
      expect(waterSpeed(s, un)).toBe(1);
    }
    for (const tr of [NONE, SWIMMER, { ...NONE, unhindered: true }]) expect(waterSpeed('dry', tr)).toBe(1);
  });

  it('breath drains, refills and resets', () => {
    const diver = { ...SWIMMER, dive: true };
    expect(breathStep(1, 'swimming', NONE, 0.5)).toBe(1.5);
    expect(breathStep(0, 'swimming', NONE, 0.5)).toBe(0.5);
    expect(breathStep(1, 'swimming', SWIMMER, 0.4)).toBeCloseTo(0.6, 12);
    expect(breathStep(0.2, 'swimming', SWIMMER, 0.4)).toBe(0);
    expect(breathStep(1, 'under', diver, 0.5)).toBe(1.5);
    for (const tr of [{ ...NONE, water_breathing: true }, { ...NONE, breathless: true }]) {
      expect(breathStep(1, 'under', tr, 0.5)).toBe(0.5);
      expect(breathStep(0, 'swimming', tr, 0.5)).toBe(0);
    }
    expect(breathStep(1, 'dry', NONE, 0.5)).toBe(0);
    expect(breathStep(1, 'wading', NONE, 0.5)).toBe(0);
    expect(drains('swimming', SWIMMER)).toBe(false);
  });

  it('only a swimming diver may dive', () => {
    const diver = { ...SWIMMER, dive: true };
    expect(canDive(DEEP, false, diver)).toBe(true);
    expect(canDive(DEEP, true, diver)).toBe(false);
    expect(canDive(SHALLOW, false, diver)).toBe(false);
    expect(canDive(DEEP, false, SWIMMER)).toBe(false);
    expect(canDive(DEEP, false, { ...NONE, dive: true })).toBe(false);
  });

  it('movement mode table (mirrors movement_mode_table)', () => {
    const rows: [boolean, WaterState, Traits, number][] = [
      [true, 'under', SWIMMER, MOVE_MODE.Float], [true, 'dry', NONE, MOVE_MODE.Float], [false, 'dry', SWIMMER, MOVE_MODE.Ground],
      [false, 'wading', SWIMMER, MOVE_MODE.Ground], [false, 'swimming', SWIMMER, MOVE_MODE.Swim], [false, 'swimming', NONE, MOVE_MODE.Ground],
      [false, 'under', SWIMMER, MOVE_MODE.Under], [false, 'under', NONE, MOVE_MODE.Under],
    ];
    for (const [float, s, tr, want] of rows) expect(movementMode(float, s, tr)).toBe(want);
    expect(headUnderT(CONST.HEAD_UNDER)).toBe(true);
  });
  it('held still, no swimming', () => {
    const diver = { ...SWIMMER, dive: true, breathless: true };
    expect(held(diver, 0)).toEqual({ ...diver, swim: false, dive: false });
    expect(held(diver, 0.1)).toBe(diver);
  });
});
