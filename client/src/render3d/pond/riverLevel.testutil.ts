// The demo levels with a river (pond-demo.json, 4 to 6) for the tests of its look, life and fish: built once each.
import type { RiverInfo } from '../../generated/RiverInfo';
import type { WoodlandInfo } from '../../generated/WoodlandInfo';
import demo from '../../generated/pond-demo.json';
import { TileMap } from '../../sim/map';
import { joinFields, pondField, riverField, waterViewMap, type PondField } from './pondField';

export interface RiverLevel { rules: TileMap; view: TileMap; wl: WoodlandInfo; river: RiverInfo; own: PondField; riverOnly: PondField; waters: PondField }
const made = new Map<number, RiverLevel>();

/** Demo level `i` (4 a river, 5 one with a ford, 6 a pond whose outflow ends in the river): the fields as a run joins them. */
export function riverLevel(i: number): RiverLevel {
  let l = made.get(i);
  if (!l) {
    const d = demo[i], wl = d.woodland as unknown as WoodlandInfo, rules = new TileMap(d.w, d.h, Uint8Array.from(d.tiles));
    const view = waterViewMap(rules, wl), river = wl.river as RiverInfo;
    const own = pondField(rules, wl.pond!, view), riverOnly = riverField(river, view);
    made.set(i, l = { rules, view, wl, river, own, riverOnly, waters: joinFields([own, riverOnly], own) });
  }
  return l;
}
