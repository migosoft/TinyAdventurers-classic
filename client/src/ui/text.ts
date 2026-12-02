import type { Snapshot } from '../generated/Snapshot';
import type { Attr } from '../generated/Attr';
import type { BossId } from '../generated/BossId';
import type { ClassId } from '../generated/ClassId';
import type { LevelId } from '../generated/LevelId';

export const ATTR_SHORT: Record<Attr, string> = { Str: 'STR', Dex: 'DEX', Con: 'CON', Int: 'INT', Wil: 'WIL', Cha: 'CHA' };

export const CLASS_TEXT: Record<ClassId, { title: string; blurb: string }> = {
  Wizard: {
    title: 'Wizard',
    blurb: 'Fragile master of the arcane.',
  },
  Paladin: {
    title: 'Paladin',
    blurb: 'Armored holy warrior.',
  },
  Barbarian: {
    title: 'Barbarian',
    blurb: 'Toughest of them all.',
  },
  ElvenRanger: {
    title: 'Elven Ranger',
    blurb: 'Keen-eyed elf of the deep woods, never alone.',
  },
};

/** The class as players read it ("Elven Ranger"); the wire value stays for CSS classes and keys. */
export const className = (c: ClassId): string => CLASS_TEXT[c].title;

export const BOSS_TEXT: Record<BossId, { name: string; short: string; blurb: string }> = {
  IceDemon: { name: 'Ysskar, Lord of Rime', short: 'Ysskar', blurb: 'Claws, a tail swipe for whoever stands behind it, a Swoop across the hall, Frost Ball, rings of frost and Frost Breath. Takes to the air, where blades cannot reach it, and lands with a Smash.' },
  FireDemon: { name: 'Kharzul, Lord of Cinders', short: 'Kharzul', blurb: 'Claws, a tail swipe for whoever stands behind it, a Swoop across the hall, Fireball, rings of fire and Fire Breath. Takes to the air, where blades cannot reach it, and lands with a Smash.' },
  Lich: { name: 'Vael, the Undying Lich', short: 'Lich', blurb: 'Immune while its disciples live. Gloom Bolts, skeleton hordes and a Nova.' },
  RedDragon: { name: 'Ignathrax, the Red Dragon', short: 'Ignathrax', blurb: 'Fire Breath that burns the ground, bites, claws, tail whips and Fireball. Takes to the air, where blades cannot reach it, and lands with a Smash.' },
  WhiteDragon: { name: 'Nivareth, the White Dragon', short: 'Nivareth', blurb: 'Frost Breath that chills the ground, bites, claws, tail whips and a Frost Ball. Takes to the air, where blades cannot reach it, and lands with a Smash.' },
};

export const LEVEL_TEXT: Record<LevelId, { name: string; victory: string; defeat: string }> = {
  Dungeon: { name: 'Dungeon', victory: 'The dungeon is cleared.', defeat: 'The dungeon claims another party.' },
  Woodland: { name: 'Woodland', victory: 'The party walks out of the forest.', defeat: 'The forest keeps the party.' },
};

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export type EffectRow = readonly [kind: number, left: number, amount: number, paused: boolean];

/** One row per kind: timer from the unpaused entry with the longest time left; the amount sums the unpaused entries (all, if every entry is paused). */
export function effectRows(list: Snapshot['me']['effects']): EffectRow[] {
  const best = new Map<number, { left: number; paused: boolean; unpaused: number; all: number }>();
  for (const [k, left, amount, paused] of list) {
    const cur = best.get(k);
    if (!cur) {
      best.set(k, { left, paused, unpaused: paused ? 0 : amount, all: amount });
      continue;
    }
    cur.all += amount;
    if (!paused) cur.unpaused += amount;
    if ((cur.paused && !paused) || (cur.paused === paused && left > cur.left)) {
      cur.left = left;
      cur.paused = paused;
    }
  }
  return [...best].map(([k, c]) => [k, Math.ceil(c.left), c.paused ? c.all : c.unpaused, c.paused] as const);
}
