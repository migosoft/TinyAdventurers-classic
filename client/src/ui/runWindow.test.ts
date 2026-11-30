// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import type { Atlas } from './atlas';
import type { ClientMsg } from '../generated/ClientMsg';
import { EFFECT } from '../generated/defs';
import { fixtureInfo } from './hub/fixture';
import { RunWindow } from './runWindow';

vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ imageSmoothingEnabled: false, clearRect() {}, drawImage() {} } as unknown as CanvasRenderingContext2D);
const atlas = { img: new Image(), frames: new Proxy({}, { get: () => ({ frame: { x: 0, y: 0, w: 16, h: 16 } }) }) } as unknown as Atlas;
const me = (s: number) => ({ effects: [[EFFECT.Burning, s, 0, false]], paused_items: [], paused_nodes: [] }) as never;

let sent: ClientMsg[];
let w: RunWindow;
const on = () => w.el.querySelector('.ui-tabs .on')!.textContent;
const tab = (n: string) => [...w.el.querySelectorAll<HTMLButtonElement>('.ui-tabs button')].find((b) => b.textContent === n)!.click();
beforeEach(() => {
  sent = [];
  w = new RunWindow(atlas, (m) => sent.push(m));
  document.body.replaceChildren(w.el);
});

test('Loading… before the first setInfo', () => {
  w.toggle();
  expect(w.el.textContent).toContain('Loading…');
});

test('first open shows Equipment, later opens the last tab, reset returns to Equipment', () => {
  w.setInfo(fixtureInfo('Wizard'));
  w.toggle();
  expect(w.open).toBe(true);
  expect(on()).toBe('Equipment');
  tab('Effects');
  w.toggle();
  expect(w.open).toBe(false);
  w.toggle();
  expect(on()).toBe('Effects');
  w.reset();
  expect(w.open).toBe(false);
  w.toggle();
  expect(on()).toBe('Equipment');
  expect(w.el.textContent).toContain('Loading…');
});

test('while not alive an Equipment click sends nothing and the tab says read only', () => {
  w.setInfo(fixtureInfo('Wizard', { inventory: ['BandOfVigor'] }));
  w.toggle();
  w.setAlive(false);
  expect(w.el.textContent).toContain('Read only while you are down.');
  w.el.querySelector<HTMLElement>('[data-item="BandOfVigor"]')!.click();
  expect(sent).toEqual([]);
});

test('effects() rebuilds the Effects tab only when the key changes, never on another tab', () => {
  w.setInfo(fixtureInfo('Wizard'));
  w.toggle();
  w.effects(me(3));
  tab('Effects');
  w.effects(me(3));
  const node = w.el.querySelector('.run-effects')!;
  w.effects(me(3));
  expect(w.el.querySelector('.run-effects')).toBe(node);
  w.effects(me(2));
  expect(w.el.querySelector('.run-effects')).not.toBe(node);
  tab('Sheet');
  w.effects(me(1));
  expect(w.el.querySelector('.run-effects')).toBeNull();
});

test('error() shows and setInfo clears it', () => {
  w.setInfo(fixtureInfo('Wizard'));
  w.error('Not while dead.');
  expect(w.el.textContent).toContain('Not while dead.');
  w.setInfo(fixtureInfo('Wizard'));
  expect(w.el.textContent).not.toContain('Not while dead.');
});
