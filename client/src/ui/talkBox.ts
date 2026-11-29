import type { ClientMsg } from '../generated/ClientMsg';
import type { TalkView } from '../generated/TalkView';

const el = (tag: string, cls: string, text?: string): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text; // server strings are always text
  return e;
};

/** The conversation box (#161): a speaker's lines, then a question the voters answer. Drawn from the server's `TalkView`. */
export class TalkBox {
  readonly el = el('div', 'talk-box');
  private readonly body = el('div', 'talk-body');
  private readonly time = el('div', 'talk-time');
  private view: TalkView | null = null;
  private me = -1;
  private classOf: ReadonlyMap<number, string> = new Map();

  constructor(private readonly send: (m: ClientMsg) => void) {
    this.el.hidden = true;
    this.el.append(this.body, this.time);
    this.el.onclick = () => this.next();
  }

  get open(): boolean {
    return this.view !== null;
  }

  /** `classOf`: the lower-case class name per hero entity (the `c-<class>` colour of the party list). */
  setParty(me: number, classOf: ReadonlyMap<number, string>): void {
    this.me = me;
    this.classOf = classOf;
  }

  show(view: TalkView | null): void {
    this.view = view && { ...view, pressed: [...view.pressed], votes: [...view.votes] }; // the own optimistic mark must not change the caller's object
    this.el.hidden = view === null;
    if (!view) return;
    this.draw();
    this.time.style.transition = 'none';
    this.time.style.width = `${(view.left / Math.max(view.total, 0.001)) * 100}%`;
    void this.time.offsetWidth; // commit the start width, then run down
    this.time.style.transition = `width ${view.left}s linear`;
    this.time.style.width = '0%';
  }

  /** True when the key belongs to the box (a held key sends nothing). */
  key(code: string, repeat: boolean): boolean {
    const v = this.view;
    if (!v || !v.voters.includes(this.me)) return false;
    if (code === 'Space') {
      if (!repeat) this.next();
      return true;
    }
    const m = /^Digit([1-4])$/.exec(code);
    if (!m) return false;
    if (!repeat) this.vote(Number(m[1]) - 1);
    return true;
  }

  private next(): void {
    const v = this.view;
    if (!v || v.answers.length > 0 || !v.voters.includes(this.me)) return;
    this.send({ t: 'TalkNext', id: v.id });
    if (!v.pressed.includes(this.me)) v.pressed = [...v.pressed, this.me];
    this.draw();
  }

  private vote(answer: number): void {
    const v = this.view;
    if (!v || v.chosen !== null || answer >= v.answers.length || !v.voters.includes(this.me)) return;
    this.send({ t: 'TalkVote', id: v.id, answer });
    v.votes = [...v.votes.filter(([p]) => p !== this.me), [this.me, answer]];
    this.draw();
  }

  private dots(players: number[]): HTMLElement {
    const row = el('span', 'talk-marks');
    for (const p of players) row.append(el('i', `dot c-${this.classOf.get(p) ?? ''}`));
    return row;
  }

  private draw(): void {
    const v = this.view!;
    const voting = v.voters.includes(this.me);
    const parts: HTMLElement[] = [el('div', 'talk-name', v.speaker), el('div', 'talk-line', v.line)];
    if (v.count > 1) parts.push(el('div', 'talk-count', `${v.index + 1} / ${v.count}`));
    if (v.answers.length === 0) {
      const hint = el('div', 'talk-hint');
      if (voting) hint.append(el('kbd', '', 'Space'), ' continue');
      const pressed = this.dots(v.pressed);
      pressed.classList.add('talk-pressed');
      parts.push(hint, pressed);
    } else {
      v.answers.forEach((text, i) => {
        const b = el('button', `talk-answer${v.chosen === i ? ' chosen' : ''}`);
        b.append(el('kbd', '', String(i + 1)), el('span', 'talk-text', text), this.dots(v.votes.filter(([, a]) => a === i).map(([p]) => p)));
        b.onclick = (e) => {
          e.stopPropagation();
          this.vote(i);
        };
        parts.push(b);
      });
      if (v.tied && v.chosen === null) parts.push(el('div', 'talk-tie', 'Tied: agree on one answer'));
    }
    if (!voting) parts.push(el('div', 'talk-watching', 'Watching'));
    this.body.replaceChildren(...parts);
  }
}
