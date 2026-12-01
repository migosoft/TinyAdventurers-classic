// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { ClientMsg } from '../generated/ClientMsg';
import type { TalkView } from '../generated/TalkView';
import { RunMouse } from '../render3d/input';
import { CamTurn } from '../render3d/turn';
import { TalkBox } from './talkBox';

let sent: ClientMsg[];
let box: TalkBox;

const view = (o: Partial<TalkView> = {}): TalkView => ({
  id: 7, speaker: 'Knight', kind: null, line: 'Hello', index: 0, count: 1, answers: [], left: 10, total: 10,
  voters: [1, 2], pressed: [], votes: [], tied: false, chosen: null, ...o,
});

beforeEach(() => {
  document.body.innerHTML = '';
  sent = [];
  box = new TalkBox((m) => sent.push(m));
  box.setParty(1, new Map([[1, 'wizard'], [2, 'paladin']]));
  document.body.append(box.el);
});

describe('TalkBox', () => {
  it('shows_the_speaker_and_line_as_text', () => {
    box.show(view({ speaker: '<b>x</b>', line: '<i>y</i>' }));
    expect(box.el.querySelector('.talk-name')!.textContent).toBe('<b>x</b>');
    expect(box.el.querySelector('.talk-line')!.textContent).toBe('<i>y</i>');
    expect(box.el.querySelector('b, i')).toBeNull();
  });

  it('marks_who_pressed', () => {
    box.show(view({ pressed: [2] }));
    const dots = box.el.querySelectorAll('.talk-pressed .dot');
    expect(dots.length).toBe(1);
    expect(dots[0].classList.contains('c-paladin')).toBe(true);
  });

  it('show_keeps_the_callers_view_unchanged', () => {
    const v = view();
    box.show(v);
    box.key('Space', false);
    expect(v.pressed).toEqual([]);
  });

  it('space_presses_continue_once', () => {
    box.show(view());
    expect(box.key('Space', false)).toBe(true);
    expect(sent).toEqual([{ t: 'TalkNext', id: 7 }]);
    expect(box.el.querySelector('.talk-pressed .dot.c-wizard')).not.toBeNull();
    expect(box.key('Space', true)).toBe(true);
    expect(sent.length).toBe(1);
  });

  it('digits_vote_in_the_question', () => {
    box.show(view());
    expect(box.key('Digit1', false)).toBe(true); // a vote before the answers show
    expect(sent).toEqual([]);
    box.show(view({ answers: ['a', 'b', 'c'] }));
    expect(box.key('Digit3', false)).toBe(true);
    expect(sent).toEqual([{ t: 'TalkVote', id: 7, answer: 2 }]);
    expect(box.el.querySelectorAll('.talk-answer')[2].querySelector('.dot.c-wizard')).not.toBeNull();
    expect(box.key('Digit4', false)).toBe(true);
    expect(sent.length).toBe(1);
  });

  it('votes_show_in_class_colours', () => {
    box.show(view({ answers: ['a', 'b'], votes: [[1, 0], [2, 0]] }));
    const first = box.el.querySelectorAll('.talk-answer')[0];
    expect(first.querySelectorAll('.talk-marks .dot').length).toBe(2);
    expect(first.querySelector('.dot.c-wizard')).not.toBeNull();
    expect(first.querySelector('.dot.c-paladin')).not.toBeNull();
  });

  it('tie_line_and_chosen_answer', () => {
    box.show(view({ answers: ['a', 'b'], tied: true }));
    expect(box.el.querySelector('.talk-tie')!.textContent).toContain('Tied');
    box.show(view({ answers: ['a', 'b'], chosen: 1 }));
    expect(box.el.querySelector('.talk-tie')).toBeNull();
    expect(box.el.querySelectorAll('.talk-answer')[1].classList.contains('chosen')).toBe(true);
    box.key('Digit1', false);
    (box.el.querySelectorAll('.talk-answer')[0] as HTMLElement).click();
    expect(sent).toEqual([]);
  });

  it('a_watcher_sees_but_cannot_act', () => {
    box.show(view({ voters: [2], answers: ['a'] }));
    expect(box.el.querySelector('.talk-watching')!.textContent).toBe('Watching');
    expect(box.key('Space', false)).toBe(false);
    expect(box.key('Digit1', false)).toBe(false);
    (box.el.querySelector('.talk-answer') as HTMLElement).click();
    box.el.click();
    expect(sent).toEqual([]);
  });

  it('a_click_on_the_box_does_not_attack', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const canvas = document.createElement('canvas');
    canvas.className = 'r3d';
    host.append(canvas, box.el);
    const mouse = new RunMouse(host, new CamTurn());
    box.show(view());
    box.el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    expect(mouse.takePrimary()).toBe(false);
    box.el.click();
    expect(sent).toEqual([{ t: 'TalkNext', id: 7 }]);
    mouse.dispose();
  });

  it('show_null_hides', () => {
    box.show(view());
    expect(box.open).toBe(true);
    expect(box.el.hidden).toBe(false);
    box.show(null);
    expect(box.open).toBe(false);
    expect(box.el.hidden).toBe(true);
    expect(box.key('Space', false)).toBe(false);
  });
});
