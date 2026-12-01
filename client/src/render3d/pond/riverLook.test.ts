import { describe, expect, it } from 'vitest';
import { TILE_ID } from '../../generated/defs';
import { halfAt, lineAt } from '../../sim/water';
import { CUTWATER, stoneBridgeParts } from '../bridge/stoneBridge';
import { PIER_WAKE, PLUME, riverLook } from './riverLook';
import { riverLevel } from './riverLevel.testutil';

describe('the look of a river (#361)', () => {
  it('a field without a river has none', () => {
    expect(riverLook(undefined)).toBeNull();
    expect(riverLook(riverLevel(4).own)).toBeNull();
  });

  it('carries the river\'s tables, its flow and its ford', () => {
    for (const i of [4, 5, 6]) {
      const { river, waters } = riverLevel(i), look = riverLook(waters)!;
      expect(look.line).toBe(river.line);
      expect(look.half).toBe(river.half);
      expect(look.flow).toBe(river.flow);
      expect(look.ford).toEqual(river.ford);
    }
    expect(riverLook(riverLevel(5).waters)!.ford).not.toBeNull();
  });

  it('a wake trails downstream from every pier of the stone bridge, out of its cutwater, with the bow wave on the other side', () => {
    for (const i of [4, 5, 6]) {
      const { river, waters, rules } = riverLevel(i), look = riverLook(waters)!;
      const deck = waters.decks.find((d) => d.gaps)!, piers = stoneBridgeParts(deck).piers;
      const wakes = look.wakes.filter((w) => w.edge === 1);
      expect(piers.length, `level ${i}`).toBeGreaterThanOrEqual(1);
      expect(wakes.length).toBe(piers.length);
      wakes.forEach((w, k) => {
        expect(w.x).toBeCloseTo((piers[k][0] + piers[k][1]) / 2, 9);
        // out of the bridge on the downstream side, running with the flow
        expect(w.z).toBeCloseTo(river.flow > 0 ? deck.z1 + CUTWATER : deck.z0 - CUTWATER, 9);
        expect(Math.sign(w.dz)).toBe(river.flow);
        expect(Math.hypot(w.dx, w.dz)).toBeCloseTo(1, 9);
        expect(w.bow!.z).toBeCloseTo(river.flow > 0 ? deck.z0 - CUTWATER : deck.z1 + CUTWATER, 9);
        expect(w.len).toBe(PIER_WAKE.len);
        // a pier stands in the channel: the wake's first tiles lie over deep water
        expect(rules.get(Math.floor(w.x), Math.floor(w.z + w.dz * 1.5))).toBe(TILE_ID.DeepWater);
      });
    }
  });

  it('a brook that enters the river gets a plume carried downstream, a pond\'s own mouth none', () => {
    expect(riverLook(riverLevel(4).waters)!.wakes.filter((w) => w.edge === 0)).toEqual([]);
    const { river, waters } = riverLevel(6), plumes = riverLook(waters)!.wakes.filter((w) => w.edge === 0);
    expect(plumes.length).toBe(1);
    const p = plumes[0];
    expect(Math.sign(p.dz)).toBe(river.flow);
    expect(Math.abs(p.x - lineAt(river, p.z))).toBeLessThan(halfAt(river, p.z) + PLUME.near);
    expect(p.bow).toBeUndefined();
    // the pond's inflow mouths lie far from the river
    expect(waters.mouths.length).toBeGreaterThan(plumes.length);
  });
});
