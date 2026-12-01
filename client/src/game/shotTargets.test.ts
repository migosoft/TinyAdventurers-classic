import { describe, expect, it } from 'vitest';
import { FLAG, KIND, MOVE_MODE, SIDE } from '../generated/defs';
import { meleeFoe, shotPassesThrough } from './shotTargets';

describe('shotPassesThrough', () => {
  it('a neutral and a recruited knight let a shot fly on', () => {
    expect(shotPassesThrough({ kind: KIND.Knight, side: SIDE.Neutral, flags: 0 })).toBe(true);
    expect(shotPassesThrough({ kind: KIND.Knight, side: SIDE.Friendly, flags: 0 })).toBe(true);
  });
  it('a hostile orc and a barrel stop it', () => {
    expect(shotPassesThrough({ kind: KIND.OrcWarrior, side: SIDE.Hostile, flags: 0 })).toBe(false);
    expect(shotPassesThrough({ kind: KIND.Barrel, side: SIDE.Neutral, flags: 0 })).toBe(false);
  });
  it('the wolf and a teammate let it fly on', () => {
    expect(shotPassesThrough({ kind: KIND.DireWolf, side: SIDE.Friendly, flags: 0 })).toBe(true);
    expect(shotPassesThrough({ kind: KIND.Paladin, side: SIDE.Friendly, flags: 0 })).toBe(true);
  });
  it('the WILD flag alone stops it, whatever the kind', () => {
    expect(shotPassesThrough({ kind: KIND.Knight, side: SIDE.Neutral, flags: 0 })).toBe(true);
    expect(shotPassesThrough({ kind: KIND.Knight, side: SIDE.Neutral, flags: FLAG.WILD })).toBe(false);
  });
  it('a calm animal and a boar with a grudge stop it', () => {
    for (const kind of [KIND.Bunny, KIND.Deer, KIND.Stag, KIND.Boar]) expect(shotPassesThrough({ kind, side: SIDE.Neutral, flags: FLAG.WILD })).toBe(false);
    expect(shotPassesThrough({ kind: KIND.Boar, side: SIDE.Hostile, flags: 0 })).toBe(false);
    // Even if a grudge against enemies only leaves it Neutral without the flag, it is an animal by kind.
    expect(shotPassesThrough({ kind: KIND.Boar, side: SIDE.Neutral, flags: 0 })).toBe(false);
  });
});

describe('a hero on the enemy side (charmed)', () => {
  it('stops an own shot and counts as a melee foe, like a hostile monster', () => {
    expect(shotPassesThrough({ kind: KIND.Paladin, side: SIDE.Hostile, flags: 0 })).toBe(false);
    expect(meleeFoe({ mode: MOVE_MODE.Ground, kind: KIND.Paladin, side: SIDE.Hostile, flags: 0 })).toBe(true);
    // A downed one is no target (the caller skips the dead).
    expect(meleeFoe({ mode: MOVE_MODE.Ground, kind: KIND.Paladin, side: SIDE.Hostile, flags: FLAG.DEAD })).toBe(false);
    // A Friendly hero is no foe.
    expect(meleeFoe({ mode: MOVE_MODE.Ground, kind: KIND.Paladin, side: SIDE.Friendly, flags: 0 })).toBe(false);
  });
});

describe('meleeFoe', () => {
  it('a calm animal is no melee foe, a boar with a grudge (sent Hostile) is', () => {
    for (const kind of [KIND.Bunny, KIND.Deer, KIND.Stag, KIND.Boar]) expect(meleeFoe({ mode: MOVE_MODE.Ground, kind, side: SIDE.Neutral, flags: FLAG.WILD })).toBe(false);
    expect(meleeFoe({ mode: MOVE_MODE.Ground, kind: KIND.Boar, side: SIDE.Hostile, flags: FLAG.WILD })).toBe(true);
  });
  it('an orc is, a flying one and a teammate are not', () => {
    expect(meleeFoe({ mode: MOVE_MODE.Ground, kind: KIND.OrcWarrior, side: SIDE.Hostile, flags: 0 })).toBe(true);
    expect(meleeFoe({ mode: MOVE_MODE.Ground, kind: KIND.OrcWarrior, side: SIDE.Hostile, flags: FLAG.AIRBORNE })).toBe(false);
    expect(meleeFoe({ mode: MOVE_MODE.Ground, kind: KIND.Paladin, side: SIDE.Friendly, flags: 0 })).toBe(false);
  });
  it('one whose head is under water (mode Under) is out of reach (server melee_targets), one still swimming is not', () => {
    const orc = { kind: KIND.OrcWarrior, side: SIDE.Hostile, flags: 0 };
    expect(meleeFoe({ ...orc, mode: MOVE_MODE.Ground })).toBe(true);
    expect(meleeFoe({ ...orc, mode: MOVE_MODE.Swim })).toBe(true);
    expect(meleeFoe({ ...orc, mode: MOVE_MODE.Under })).toBe(false);
  });
});
