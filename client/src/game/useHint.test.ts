import { describe, expect, it } from 'vitest';
import { CONST, EFFECT, FLAG, KIND, SIDE, MOVE_MODE } from '../generated/defs';
import { pickUseHint } from './useHint';
import type { EntState } from './world';

const ent = (over: Partial<EntState>): EntState => ({
  id: 1, kind: KIND.Knight, x: 0, y: 0, hp: 1, anim: 0, aim: 0, animMs: 0, flags: 0, extra: 0, effects: 0, entangled: 0, side: SIDE.Neutral, mode: MOVE_MODE.Ground, ...over,
});
const sleeper = ent({ id: 2, kind: KIND.Wizard, x: 10, side: SIDE.Friendly, effects: 1 << EFFECT.Sleep });
const knight = ent({ id: 3, x: 12 });
const barrel = ent({ id: 4, kind: KIND.Barrel, x: 8, side: SIDE.Neutral });
const ME = 1;
const NONE: ReadonlySet<number> = new Set();
const H0 = { me: 0, of: () => 0 };

describe('pickUseHint', () => {
  it('a sleeping teammate in reach is woken before a neutral knight', () => {
    expect(pickUseHint([knight, sleeper], ME, 0, 0, NONE, H0)).toEqual({ ent: sleeper, label: 'Wake' });
  });
  it('only a neutral knight: Talk', () => {
    expect(pickUseHint([knight], ME, 0, 0, NONE, H0)).toEqual({ ent: knight, label: 'Talk' });
  });
  it('a recruited (Friendly) knight gets no hint', () => {
    expect(pickUseHint([{ ...knight, side: SIDE.Friendly }], ME, 0, 0, NONE, H0)).toBeNull();
  });
  it('a dead neutral knight and one out of reach get no hint', () => {
    expect(pickUseHint([{ ...knight, flags: FLAG.DEAD }], ME, 0, 0, NONE, H0)).toBeNull();
    expect(pickUseHint([{ ...knight, x: 200 }], ME, 0, 0, NONE, H0)).toBeNull();
  });
  it('the knight comes before a nearer barrel', () => {
    expect(pickUseHint([barrel, knight], ME, 0, 0, NONE, H0)).toEqual({ ent: knight, label: 'Talk' });
  });
  it('only a barrel: the barrel with no label', () => {
    expect(pickUseHint([barrel], ME, 0, 0, NONE, H0)).toEqual({ ent: barrel, label: null });
  });
  it('an_unwilling_knight_has_no_cap', () => {
    const un = new Set([knight.id]);
    expect(pickUseHint([knight], ME, 0, 0, un, H0)).toBeNull();
    expect(pickUseHint([barrel, knight], ME, 0, 0, un, H0)).toEqual({ ent: barrel, label: null });
  });
  it('a calm animal is never recruited', () => {
    for (const kind of [KIND.Bunny, KIND.Deer, KIND.Stag, KIND.Boar]) expect(pickUseHint([ent({ kind, flags: FLAG.WILD })], ME, 0, 0, NONE, H0)).toBeNull();
  });
});

describe('pickUseHint: chests and heights (#459)', () => {
  const chest = (over: Partial<EntState> = {}) => ent({ id: 5, kind: KIND.Chest, x: 8, side: SIDE.Neutral, ...over });
  const sunken = { me: 0, of: (e: EntState) => (e.kind === KIND.Chest ? CONST.UNDER_DEPTH : 0) };
  it('a closed chest in reach gets the bare cap, an opened one none', () => {
    const c = chest();
    expect(pickUseHint([c], ME, 0, 0, NONE, H0)).toEqual({ ent: c, label: null });
    expect(pickUseHint([chest({ anim: 1 })], ME, 0, 0, NONE, H0)).toBeNull();
  });
  it('a sunken chest: none from the surface, the cap from under water', () => {
    const c = chest();
    expect(pickUseHint([c], ME, 0, 0, NONE, sunken)).toBeNull();
    expect(pickUseHint([c], ME, 0, 0, NONE, { ...sunken, me: CONST.UNDER_DEPTH })).toEqual({ ent: c, label: null });
  });
  it('a land chest is out of reach from under water', () => {
    expect(pickUseHint([chest()], ME, 0, 0, NONE, { me: CONST.UNDER_DEPTH, of: () => 0 })).toBeNull();
  });
});
