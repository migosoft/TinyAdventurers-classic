// The window over the run (I): the hub's tabs for the own hero, plus the Effects tab.
import type { CharacterInfo } from '../generated/CharacterInfo';
import type { ClientMsg } from '../generated/ClientMsg';
import type { Snapshot } from '../generated/Snapshot';
import type { Atlas } from './atlas';
import { RENDER, TABS, type HubTab } from './hub/hub';
import { clearTips } from './hub/tip';
import { effectsKey, renderEffects } from './runEffects';

export type RunTab = HubTab | 'effects';

export class RunWindow {
  readonly el = document.createElement('div');
  private tabs: HTMLElement;
  private errorLine: HTMLElement;
  private body: HTMLElement;
  private tab: RunTab = 'equipment';
  private info: CharacterInfo | null = null;
  private alive = true;
  private me: Snapshot['me'] | null = null;
  private fxKey = '';

  constructor(private atlas: Atlas, private send: (m: ClientMsg) => void) {
    // Built here, not at module level: hub imports hud, which imports this file.
    const runTabs: [RunTab, string][] = [...TABS, ['effects', 'Effects']];
    this.el.className = 'run-window ui hidden';
    this.el.innerHTML = `<div class="ui-tabs ui-w">${runTabs.map(([t, n]) => `<button data-tab="${t}">${n}</button>`).join('')}</div><div class="error ui-w"></div><div class="ui-body ui-w"></div>`;
    this.tabs = this.el.querySelector('.ui-tabs')!;
    this.errorLine = this.el.querySelector('.error')!;
    this.body = this.el.querySelector('.ui-body')!;
    this.tabs.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => {
      b.onclick = () => {
        this.tab = b.dataset.tab as RunTab;
        this.render();
      };
    });
    this.render();
  }

  get open(): boolean {
    return !this.el.classList.contains('hidden');
  }
  toggle(): void {
    if (this.open) this.close();
    else {
      this.errorLine.textContent = '';
      this.el.classList.remove('hidden');
      this.render();
    }
  }
  close(): void {
    clearTips();
    this.el.classList.add('hidden');
  }
  setInfo(info: CharacterInfo): void {
    this.info = info;
    this.errorLine.textContent = '';
    if (this.open) this.render();
  }
  setAlive(alive: boolean): void {
    if (alive === this.alive) return;
    this.alive = alive;
    if (this.open) this.render();
  }
  /** Called with every snapshot: the Effects tab re-renders only when its text would change. */
  effects(me: Snapshot['me']): void {
    this.me = me;
    if (this.tab !== 'effects' || !this.open) return;
    const key = effectsKey(me);
    if (key !== this.fxKey) this.render();
  }
  error(msg: string): void {
    this.errorLine.textContent = msg;
  }
  reset(): void {
    this.close();
    this.tab = 'equipment';
    this.errorLine.textContent = '';
    this.info = null;
    this.me = null;
  }

  private render(): void {
    clearTips();
    this.tabs.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === this.tab));
    this.body.replaceChildren();
    if (this.tab === 'effects') {
      this.fxKey = this.me ? effectsKey(this.me) : '';
      this.body.append(renderEffects(this.me ?? { effects: [], paused_items: [], paused_nodes: [] }, this.info));
      return;
    }
    if (!this.info) {
      this.body.append(Object.assign(document.createElement('div'), { className: 'panel', textContent: 'Loading…' }));
      return;
    }
    const send = this.alive ? this.send : () => {};
    if (this.tab === 'equipment' && !this.alive) this.body.append(Object.assign(document.createElement('p'), { className: 'ui-small', textContent: 'Read only while you are down.' }));
    this.body.append(RENDER[this.tab]({ info: this.info, atlas: this.atlas, send, debug: false, run: true }));
  }
}
