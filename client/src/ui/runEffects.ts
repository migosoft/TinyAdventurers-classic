// The run window's Effects tab: the own hero's active effects with their timers, from the snapshot.
import type { CharacterInfo } from '../generated/CharacterInfo';
import type { Snapshot } from '../generated/Snapshot';
import { EFFECTS } from '../generated/defs';
import { ITEMS } from '../generated/progression';
import { DRAIN_TEXT, effectIconSvg } from './effectIcons';
import { effectRows } from './text';
import { nodesOf } from './hub/model';

type Me = Pick<Snapshot['me'], 'effects' | 'paused_items' | 'paused_nodes'>;

/** Changes when the tab's text would: kinds, whole seconds, amounts, paused flags, paused items and nodes. */
export const effectsKey = (me: Me): string => `${effectRows(me.effects).join(',')}|${me.paused_items.join(',')}|${me.paused_nodes.join(',')}`;

export function renderEffects(me: Me, info: CharacterInfo | null): HTMLElement {
  const root = document.createElement('div');
  root.className = 'panel run-effects';
  const rows = effectRows(me.effects);
  for (const [k, left, amount, paused] of rows) {
    const row = document.createElement('div');
    row.className = `fx-row ${EFFECTS[k]?.positive ? 'pos' : 'neg'}`;
    const drain = DRAIN_TEXT[k];
    const parts = [`<b>${EFFECTS[k]?.name ?? ''}</b>`, `<span>${Math.ceil(left)} s</span>`];
    if (drain && amount !== 0) parts.push(`<span>${drain.attr} −${Math.abs(amount)}</span>`);
    if (paused) parts.push('<span class="muted">paused</span>');
    row.innerHTML = `${effectIconSvg(k, 18)}<div class="fx-head">${parts.join('')}</div>`;
    const text = document.createElement('div');
    text.className = 'fx-text';
    text.textContent = EFFECTS[k]?.text ?? '';
    row.append(text);
    root.append(row);
  }
  if (!rows.length) root.append(Object.assign(document.createElement('p'), { textContent: 'No effects.' }));
  const names = [...me.paused_items.map((i) => ITEMS[i].name), ...me.paused_nodes.map((n) => (info ? nodesOf(info).nodes[n]?.name : undefined) ?? n)];
  if (names.length) {
    const p = document.createElement('p');
    p.className = 'ui-small';
    p.textContent = `Paused by anti-magic or a Dispel: ${names.join(', ')}`;
    root.append(p);
  }
  return root;
}
