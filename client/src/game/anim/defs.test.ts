import { describe, expect, it } from 'vitest';
import { ANIM, CONST, KIND } from '../../generated/defs';
import { FIGURES, heroWeapons, isBossKind, isWindup } from './defs';

describe('heroWeapons', () => {
  it('gives a melee class the melee item sprite', () => {
    expect(heroWeapons(FIGURES[KIND.Paladin], 'WarHammer', null)).toEqual({ weapon: 'weapon_hammer', meleeWeapon: undefined });
    expect(heroWeapons(FIGURES[KIND.Wizard], 'RedStaff', null).weapon).toBe('weapon_red_magic_staff');
  });
  it('gives the ranger the ranged sprite and thrusts with the melee one', () => {
    expect(heroWeapons(FIGURES[KIND.ElvenRanger], 'Knife', 'HuntersBow')).toEqual({ weapon: 'weapon_bow', meleeWeapon: 'weapon_knife' });
  });
  it('gives a ranger without a ranged weapon the melee sprite for both', () => {
    expect(heroWeapons(FIGURES[KIND.ElvenRanger], 'Rapier', null)).toEqual({ weapon: 'weapon_duel_sword', meleeWeapon: 'weapon_duel_sword' });
  });
  it('keeps the def frame for an item without art', () => {
    // no hero weapon lacks art today, so an armour stands in
    expect(heroWeapons(FIGURES[KIND.Paladin], 'ChainMail', null).weapon).toBe(FIGURES[KIND.Paladin].weapon);
    expect(heroWeapons(FIGURES[KIND.ElvenRanger], 'ChainMail', 'ChainMail')).toEqual({
      weapon: FIGURES[KIND.ElvenRanger].weapon,
      meleeWeapon: FIGURES[KIND.ElvenRanger].meleeWeapon,
    });
  });
  it('never mutates the shared figure defs', () => {
    heroWeapons(FIGURES[KIND.Paladin], 'WarHammer', null);
    heroWeapons(FIGURES[KIND.ElvenRanger], 'Knife', 'HuntersBow');
    expect(FIGURES[KIND.Paladin].weapon).toBe('weapon_knight_sword');
    expect(FIGURES[KIND.ElvenRanger].weapon).toBe('weapon_bow');
    expect(FIGURES[KIND.ElvenRanger].meleeWeapon).toBe('weapon_duel_sword');
  });
});

describe('isWindup', () => {
  it('is true for the plain and the summoning wind-up only', () => {
    expect(isWindup(ANIM.Windup)).toBe(true);
    expect(isWindup(ANIM.Summon)).toBe(true);
    expect(isWindup(ANIM.Slam)).toBe(false);
  });
});

describe('the white dragon (#377)', () => {
  it('is a boss kind drawn pale blue-white', () => {
    expect(isBossKind(KIND.WhiteDragon)).toBe(true);
    expect(FIGURES[KIND.WhiteDragon].tint).toBe(0xcfe6ff);
  });
});

describe('the breath numbers (#480)', () => {
  it('reach the client from the server', () => {
    expect(CONST.BREATH_HALF_ARC).toBe(0.38);
    expect(FIGURES[KIND.FireDemon].breath?.reach).toBe(CONST.DEMON_BREATH_RANGE);
    expect(FIGURES[KIND.IceDemon].breath?.reach).toBe(CONST.DEMON_BREATH_RANGE);
  });
});
