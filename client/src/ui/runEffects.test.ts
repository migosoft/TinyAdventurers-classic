// @vitest-environment jsdom
import { expect, test } from 'vitest';
import { EFFECT, EFFECTS } from './../generated/defs';
import { fixtureInfo } from './hub/fixture';
import { nodesOf } from './hub/model';
import { effectsKey, renderEffects } from './runEffects';

const me = (effects: [number, number, number, boolean][], paused_items: string[] = [], paused_nodes: string[] = []) =>
  ({ effects, paused_items, paused_nodes }) as unknown as Parameters<typeof renderEffects>[0];

test('an Attribute drain row reads name, amount, seconds and text', () => {
  const t = renderEffects(me([[EFFECT.Weakened, 4.2, -2, false]]), null).textContent!;
  expect(t).toContain('Weakened');
  expect(t).toContain('STR −2');
  expect(t).toContain('5 s');
  expect(t).toContain(EFFECTS[EFFECT.Weakened].text);
});

test('a paused row says paused', () => {
  expect(renderEffects(me([[EFFECT.Burning, 3, 0, true]]), null).textContent).toContain('paused');
});

test('paused items and nodes are listed by name', () => {
  const info = fixtureInfo('Wizard');
  const t = renderEffects(me([], ['BandOfVigor'], []), info).textContent!;
  expect(t).toContain('Paused by anti-magic or a Dispel:');
  expect(t).toContain('Band of Vigor');
});

test('nothing: No effects.', () => {
  expect(renderEffects(me([]), null).textContent).toContain('No effects.');
});

test('the key follows kinds, whole seconds, amounts and paused', () => {
  const a = effectsKey(me([[EFFECT.Burning, 3.2, 0, false]]));
  expect(effectsKey(me([[EFFECT.Burning, 3.9, 0, false]]))).toBe(a);
  expect(effectsKey(me([[EFFECT.Burning, 2.5, 0, false]]))).not.toBe(a);
  expect(effectsKey(me([[EFFECT.Burning, 3.2, 0, true]]))).not.toBe(a);
});

test('a paused node is listed by its name', () => {
  const info = fixtureInfo('Wizard');
  const [id, node] = Object.entries(nodesOf(info).nodes)[0];
  expect(renderEffects(me([], [], [id]), info).textContent).toContain(node.name);
});
