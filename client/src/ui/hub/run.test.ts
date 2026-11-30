// @vitest-environment jsdom
// The hub's tabs drawn for the run window (`run: true`, #461, #205).
import { beforeEach, expect, test, vi } from 'vitest';
import type { Atlas } from '../atlas';
import type { ClientMsg } from '../../generated/ClientMsg';
import type { CharacterInfo } from '../../generated/CharacterInfo';
import type { PoolCard } from '../../generated/PoolCard';
import { renderEquipment } from './equipment';
import { fixtureInfo } from './fixture';
import { RENDER, TABS } from './hub';
import { renderLoadout } from './loadout';
import { renderSheet } from './sheet';
import { renderTree } from './tree';
import { clearTips } from './tip';

const ctx2d = { imageSmoothingEnabled: false, clearRect() {}, drawImage() {} };
vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx2d as unknown as CanvasRenderingContext2D);
const atlas = { img: new Image(), frames: new Proxy({}, { get: () => ({ frame: { x: 0, y: 0, w: 16, h: 16 } }) }) } as unknown as Atlas;
let sent: ClientMsg[];
beforeEach(() => {
  sent = [];
  clearTips();
});
const ctx = (info: CharacterInfo) => ({ info, atlas, send: (m: ClientMsg) => sent.push(m), debug: false, run: true });
const show = (el: HTMLElement) => (document.body.replaceChildren(el), el);
const card = (ability: 'MagicMissile' | 'Fireball' | 'FrostNova', o: Partial<PoolCard> = {}): PoolCard => ({ pick: { ability, source: 'Own' }, ability: null, error: null, locked: false, ...o });

test('TABS and RENDER are exported', () => {
  expect(TABS.map(([t]) => t)).toEqual(['sheet', 'tree', 'equipment', 'loadout']);
  expect(Object.keys(RENDER)).toEqual(['sheet', 'tree', 'equipment', 'loadout']);
});
test('sheet in run mode: no buy buttons, no respec, effects shown', () => {
  const info = fixtureInfo('Wizard', { xp: 1000 });
  info.sheet.attrs[0].effects = -2;
  const el = show(renderSheet(ctx(info)));
  expect(el.querySelectorAll('[data-attr]').length).toBe(0);
  expect(el.querySelector('#respec')).toBeNull();
  expect(el.textContent).toContain('effects −2');
  expect(el.querySelector('h2')!.textContent).toBe('Attributes');
});
test('tree in run mode: clicks send nothing, the tip says Not during a run', () => {
  const el = show(renderTree(ctx(fixtureInfo('Wizard', { xp: 1000 }))));
  const n = el.querySelector<HTMLElement>('.ui-node.blocked, .ui-node.locked')!;
  const buy = vi.fn(() => true);
  vi.stubGlobal('confirm', buy);
  el.querySelectorAll<HTMLElement>('.ui-node').forEach((x) => x.click());
  expect(sent).toEqual([]);
  expect(buy).not.toHaveBeenCalled();
  n.dispatchEvent(new MouseEvent('mouseenter'));
  expect(document.body.querySelector('.ui-tip')!.textContent).toContain('Not during a run');
  vi.unstubAllGlobals();
});
test('equipment in run mode: no grant row, a worn slot still sends Equip', () => {
  const el = show(renderEquipment({ ...ctx(fixtureInfo('Wizard', { slots: { Melee: 'RedStaff' } })), debug: true }));
  expect(el.querySelector('[data-grant]')).toBeNull();
  expect(el.textContent).not.toContain('fixed for the whole run');
  el.querySelector<HTMLElement>('[data-slot="Melee"]')!.click();
  expect(sent).toEqual([{ t: 'Equip', slot: 'Melee', item: null }]);
});
test('loadout in run mode: the two picked cards only, no clicks, the error shown', () => {
  const info = fixtureInfo('Wizard', { pool: [card('MagicMissile', { error: 'Needs its item' }), card('Fireball'), card('FrostNova')], loadout_error: 'x' });
  const el = show(renderLoadout(ctx(info)));
  const cards = el.querySelectorAll<HTMLElement>('.ui-abcard');
  expect(cards.length).toBe(2);
  cards.forEach((c) => c.click());
  expect(sent).toEqual([]);
  expect(el.querySelector('em.bad')!.textContent).toBe('Needs its item');
  expect(el.querySelector('.ui-warn')).toBeNull();
});
