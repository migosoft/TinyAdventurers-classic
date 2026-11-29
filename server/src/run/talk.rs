//! Conversation boxes (#161): one box per run that a speaker fills with lines and, if it likes, a multiple-choice
//! question the living heroes answer together. The box is a dumb channel: it never knows the right answer and never
//! decides what follows. The owner calls `open`, then polls `result` in its own tick.

use super::Run;
use crate::protocol::{ServerMsg, TalkView};

pub type TalkId = u32;

pub const READ_BASE: f64 = 2.5;
pub const READ_PER_CHAR: f64 = 0.05;
pub const READ_MAX: f64 = 9.0;
pub const QUESTION_TIME: f64 = 30.0;
pub const CHOSEN_TIME: f64 = 2.0;
/// How many finished outcomes are kept for `result`.
const KEPT: usize = 8;

pub struct Talk {
    pub speaker: String,
    /// The speaker's `EntityKind as u8`, for a portrait; `None` for none.
    pub kind: Option<u8>,
    pub lines: Vec<String>,
    pub question: Option<Question>,
}

pub struct Question {
    pub answers: Vec<String>,
    pub time: f64,
}

impl Question {
    pub fn new(answers: Vec<String>) -> Question {
        Question { answers, time: QUESTION_TIME }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    /// `None`: nobody voted, or a box without a question ran to its end.
    Answered(Option<u8>),
    /// A newer box replaced it.
    Cut,
}

#[derive(Clone, Copy, PartialEq)]
enum Phase {
    Lines,
    Question,
    Chosen(u8),
}

struct Open {
    id: TalkId,
    talk: Talk,
    line: usize,
    phase: Phase,
    left: f64,
    total: f64,
    pressed: Vec<u32>,
    votes: Vec<(u32, u8)>,
    /// Per answer: when its count last rose (a running number), for the timeout tie.
    rose: [u32; 4],
    clock: u32,
    tied: bool,
    /// The voters of the last tick: a change of the set is a change of the view.
    voters: Vec<u32>,
}

#[derive(Default)]
pub struct Talks {
    next_id: TalkId,
    open: Option<Open>,
    done: Vec<(TalkId, Outcome)>,
    dirty: bool,
}

impl Talks {
    fn finish(&mut self, id: TalkId, outcome: Outcome) {
        self.done.push((id, outcome));
        if self.done.len() > KEPT {
            self.done.remove(0);
        }
        self.dirty = true;
    }
}

pub fn read_time(line: &str) -> f64 {
    (READ_BASE + READ_PER_CHAR * line.chars().count() as f64).min(READ_MAX)
}

/// Opens a box; an open one is cut.
pub fn open(run: &mut Run, talk: Talk) -> TalkId {
    debug_assert!(!talk.lines.is_empty());
    debug_assert!(talk.question.as_ref().is_none_or(|q| (2..=4).contains(&q.answers.len())));
    let now = voters(run);
    let t = &mut run.talk;
    if let Some(old) = t.open.take() {
        t.finish(old.id, Outcome::Cut);
    }
    t.next_id += 1;
    let id = t.next_id;
    let left = read_time(&talk.lines[0]);
    t.open = Some(Open { id, talk, line: 0, phase: Phase::Lines, left, total: left, pressed: vec![], votes: vec![], rose: [0; 4], clock: 0, tied: false, voters: now });
    t.dirty = true;
    id
}

pub fn result(run: &Run, id: TalkId) -> Option<Outcome> {
    run.talk.done.iter().find(|d| d.0 == id).map(|d| d.1)
}

/// Whether the box `id` is the one open now.
pub fn is_open(run: &Run, id: TalkId) -> bool {
    run.talk.open.as_ref().is_some_and(|o| o.id == id)
}

fn voters(run: &Run) -> Vec<u32> {
    run.players.iter().filter(|p| p.alive).map(|p| p.id).collect()
}

/// The vote counts per answer.
fn counts(o: &Open) -> [u32; 4] {
    let mut c = [0; 4];
    for &(_, a) in &o.votes {
        c[a as usize] += 1;
    }
    c
}

/// The answer with the most votes, if one has more than every other.
fn clear_leader(c: &[u32; 4]) -> Option<u8> {
    let max = *c.iter().max().unwrap();
    let mut at = (0..4u8).filter(|&a| c[a as usize] == max);
    let first = at.next()?;
    (max > 0 && at.next().is_none()).then_some(first)
}

pub fn next(run: &mut Run, pi: usize, id: TalkId) {
    let me = run.players[pi].id;
    if !run.players[pi].alive {
        return;
    }
    let Some(o) = run.talk.open.as_mut().filter(|o| o.id == id && o.phase == Phase::Lines) else { return };
    if !o.pressed.contains(&me) {
        o.pressed.push(me);
        run.talk.dirty = true;
    }
}

pub fn vote(run: &mut Run, pi: usize, id: TalkId, answer: u8) {
    let me = run.players[pi].id;
    if !run.players[pi].alive {
        return;
    }
    let Some(o) = run.talk.open.as_mut().filter(|o| o.id == id && o.phase == Phase::Question) else { return };
    if answer as usize >= o.talk.question.as_ref().map_or(0, |q| q.answers.len()) || o.votes.contains(&(me, answer)) {
        return;
    }
    let before = counts(o);
    o.votes.retain(|v| v.0 != me);
    o.votes.push((me, answer));
    note_rises(o, before);
    run.talk.dirty = true;
}

fn note_rises(o: &mut Open, before: [u32; 4]) {
    let now = counts(o);
    for a in 0..4 {
        if now[a] > before[a] {
            o.clock += 1;
            o.rose[a] = o.clock;
        }
    }
}

pub fn tick(run: &mut Run, dt: f64) {
    let alive = voters(run);
    let t = &mut run.talk;
    if let Some(o) = t.open.as_mut() {
        let (np, nv) = (o.pressed.len(), o.votes.len());
        o.pressed.retain(|p| alive.contains(p));
        o.votes.retain(|v| alive.contains(&v.0));
        t.dirty |= np != o.pressed.len() || nv != o.votes.len() || o.voters != alive;
        o.voters.clone_from(&alive);
        o.left -= dt;
        let over = o.left <= 1e-9;
        let mut close = None;
        match o.phase {
            Phase::Lines => {
                let all_pressed = !alive.is_empty() && alive.iter().all(|a| o.pressed.contains(a));
                if over || all_pressed {
                    t.dirty = true;
                    o.pressed.clear();
                    if o.line + 1 < o.talk.lines.len() {
                        o.line += 1;
                        o.left = read_time(&o.talk.lines[o.line]);
                    } else if let Some(q) = &o.talk.question {
                        o.phase = Phase::Question;
                        o.left = q.time;
                    } else {
                        close = Some(Outcome::Answered(None));
                    }
                    o.total = o.left;
                }
            }
            Phase::Question => {
                let c = counts(o);
                let everyone = !alive.is_empty() && alive.iter().all(|a| o.votes.iter().any(|v| v.0 == *a));
                let lead = clear_leader(&c);
                let tied = everyone && lead.is_none();
                if tied != o.tied {
                    o.tied = tied;
                    t.dirty = true;
                }
                let winner = if everyone && lead.is_some() {
                    lead
                } else if over {
                    // The most votes; a tie goes to the answer whose count rose earliest.
                    let max = *c.iter().max().unwrap();
                    (0..4u8).filter(|&a| max > 0 && c[a as usize] == max).min_by_key(|&a| o.rose[a as usize])
                } else {
                    None
                };
                if let Some(a) = winner {
                    o.phase = Phase::Chosen(a);
                    o.left = CHOSEN_TIME;
                    o.total = CHOSEN_TIME;
                    t.dirty = true;
                } else if over {
                    close = Some(Outcome::Answered(None));
                }
            }
            Phase::Chosen(a) => {
                if over {
                    close = Some(Outcome::Answered(Some(a)));
                }
            }
        }
        if let Some(outcome) = close {
            let id = o.id;
            t.open = None;
            t.finish(id, outcome);
        }
    }
}

/// Sends the view once when something changed; after the owners' own tick, so a reply box opened there goes out at once.
pub fn flush(run: &mut Run) {
    if std::mem::take(&mut run.talk.dirty) {
        let msg = ServerMsg::Talk { view: view(run) };
        for p in &run.players {
            run.send(p, &msg);
        }
    }
}

pub fn view(run: &Run) -> Option<TalkView> {
    let o = run.talk.open.as_ref()?;
    let shows = o.phase != Phase::Lines;
    Some(TalkView {
        id: o.id,
        speaker: o.talk.speaker.clone(),
        kind: o.talk.kind,
        line: o.talk.lines[o.line].clone(),
        index: o.line as u8,
        count: o.talk.lines.len() as u8,
        answers: if shows { o.talk.question.as_ref().map(|q| q.answers.clone()).unwrap_or_default() } else { vec![] },
        left: o.left.max(0.0) as f32,
        total: o.total as f32,
        voters: voters(run),
        pressed: o.pressed.clone(),
        votes: o.votes.clone(),
        tied: o.tied,
        chosen: match o.phase {
            Phase::Chosen(a) => Some(a),
            _ => None,
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::{BossId, ClassId};
    use crate::run::tests::test_run;
    use crate::run::DT;
    use axum::extract::ws::Message;
    use tokio::sync::mpsc::{unbounded_channel, UnboundedReceiver};

    fn answers() -> Question {
        Question::new(["A", "B", "C", "D"].map(String::from).to_vec())
    }

    fn talk(question: bool) -> Talk {
        Talk { speaker: "Riddler".into(), kind: None, lines: vec!["One.".into(), "Two.".into()], question: question.then(answers) }
    }

    fn two() -> Run {
        test_run(&[ClassId::Wizard, ClassId::Paladin], BossId::FireDemon)
    }

    fn steps(run: &mut Run, n: usize) {
        for _ in 0..n {
            run.step();
        }
    }

    fn secs(run: &mut Run, s: f64) {
        steps(run, (s / DT).round() as usize);
    }

    fn index(run: &Run) -> u8 {
        view(run).unwrap().index
    }

    /// Opens the box and runs through both lines to the question.
    fn to_question(run: &mut Run) -> TalkId {
        let id = open(run, talk(true));
        secs(run, read_time("One.") + read_time("Two."));
        assert!(!view(run).unwrap().answers.is_empty());
        id
    }

    fn tapped(run: &mut Run, pi: usize) -> UnboundedReceiver<Message> {
        let (tx, rx) = unbounded_channel();
        run.players[pi].tx = Some(tx);
        rx
    }

    #[test]
    fn a_line_ends_after_its_reading_time() {
        let mut run = two();
        open(&mut run, talk(true));
        let n = (read_time("One.") / DT).round() as usize;
        assert!((read_time("One.") - 2.7).abs() < 1e-9);
        steps(&mut run, n - 1);
        assert_eq!(index(&run), 0);
        steps(&mut run, 1);
        assert_eq!(index(&run), 1);
        assert_eq!(read_time(&"x".repeat(500)), 9.0);
    }

    #[test]
    fn every_voter_pressing_skips_the_line() {
        let mut run = two();
        let id = open(&mut run, talk(true));
        next(&mut run, 0, id);
        next(&mut run, 1, id);
        run.step();
        let v = view(&run).unwrap();
        assert_eq!(v.index, 1);
        assert!(v.pressed.is_empty());
    }

    #[test]
    fn one_voter_cannot_skip_for_two() {
        let mut run = two();
        let id = open(&mut run, talk(true));
        next(&mut run, 0, id);
        run.step();
        let v = view(&run).unwrap();
        assert_eq!(v.index, 0);
        assert_eq!(v.pressed, vec![run.players[0].id]);
    }

    #[test]
    fn no_voters_never_skips_a_line() {
        let mut run = two();
        let id = open(&mut run, talk(true));
        for p in &mut run.players {
            p.alive = false;
        }
        run.step();
        assert_eq!(index(&run), 0);
        secs(&mut run, read_time("One."));
        assert_eq!(index(&run), 1);
        secs(&mut run, read_time("Two.") + QUESTION_TIME);
        assert_eq!(result(&run, id), Some(Outcome::Answered(None)));
    }

    #[test]
    fn a_fallen_hero_drops_out_of_the_voters() {
        let mut run = two();
        let id = open(&mut run, talk(true));
        next(&mut run, 1, id);
        run.step();
        run.players[1].alive = false;
        run.step();
        let v = view(&run).unwrap();
        assert_eq!(v.voters, vec![run.players[0].id]);
        assert!(v.pressed.is_empty());
        assert_eq!(v.index, 0);
        next(&mut run, 0, id);
        run.step();
        assert_eq!(index(&run), 1);
    }

    #[test]
    fn a_voter_change_alone_sends_the_view() {
        let mut run = two();
        open(&mut run, talk(true));
        run.step();
        let mut rx = tapped(&mut run, 0);
        run.players[1].alive = false; // falls without pressing
        run.step();
        steps(&mut run, 3);
        let mut n = 0;
        while rx.try_recv().is_ok() {
            n += 1;
        }
        assert_eq!(n, 1);
        run.players[1].alive = true; // revived
        run.step();
        assert!(rx.try_recv().is_ok());
        assert_eq!(view(&run).unwrap().voters.len(), 2);
    }

    #[test]
    fn a_clear_majority_locks_the_answer() {
        let mut run = two();
        let id = to_question(&mut run);
        vote(&mut run, 0, id, 2);
        vote(&mut run, 1, id, 2);
        run.step();
        assert_eq!(view(&run).unwrap().chosen, Some(2));
        assert_eq!(result(&run, id), None);
        secs(&mut run, CHOSEN_TIME);
        assert_eq!(result(&run, id), Some(Outcome::Answered(Some(2))));
        assert!(view(&run).is_none());
    }

    #[test]
    fn a_tie_waits_and_says_so() {
        let mut run = two();
        let id = to_question(&mut run);
        vote(&mut run, 0, id, 0);
        vote(&mut run, 1, id, 1);
        run.step();
        let v = view(&run).unwrap();
        assert!(v.tied);
        assert_eq!(v.chosen, None);
        vote(&mut run, 1, id, 0);
        run.step();
        let v = view(&run).unwrap();
        assert_eq!(v.chosen, Some(0));
        assert!(!v.tied);
    }

    #[test]
    fn timeout_with_a_leader() {
        let mut run = test_run(&[ClassId::Wizard, ClassId::Paladin, ClassId::Barbarian], BossId::FireDemon);
        let id = to_question(&mut run);
        vote(&mut run, 0, id, 1);
        vote(&mut run, 1, id, 1);
        secs(&mut run, QUESTION_TIME + CHOSEN_TIME + 0.5);
        assert_eq!(result(&run, id), Some(Outcome::Answered(Some(1))));
    }

    #[test]
    fn timeout_tie_goes_to_the_answer_that_rose_first() {
        let mut run = two();
        let id = to_question(&mut run);
        vote(&mut run, 0, id, 3);
        run.step();
        vote(&mut run, 1, id, 1);
        // Everyone voted: the tie waits, then the clock settles it.
        secs(&mut run, QUESTION_TIME + CHOSEN_TIME + 0.5);
        assert_eq!(result(&run, id), Some(Outcome::Answered(Some(3))));
    }

    #[test]
    fn timeout_without_a_vote_gives_no_answer() {
        let mut run = two();
        let id = to_question(&mut run);
        secs(&mut run, QUESTION_TIME);
        assert_eq!(result(&run, id), Some(Outcome::Answered(None)));
        assert!(view(&run).is_none());
    }

    #[test]
    fn a_falling_voter_drops_out_and_can_unlock_the_lock() {
        let mut run = test_run(&[ClassId::Wizard, ClassId::Paladin, ClassId::Barbarian], BossId::FireDemon);
        let id = to_question(&mut run);
        vote(&mut run, 0, id, 1);
        vote(&mut run, 1, id, 1);
        run.step();
        assert_eq!(view(&run).unwrap().chosen, None);
        run.players[2].alive = false;
        run.step();
        assert_eq!(view(&run).unwrap().chosen, Some(1));
    }

    #[test]
    fn stray_messages_are_ignored() {
        let mut run = two();
        let id = open(&mut run, talk(true));
        let mut rx = tapped(&mut run, 0);
        run.step();
        while rx.try_recv().is_ok() {}
        let want = view(&run).unwrap();
        vote(&mut run, 0, id, 0); // a vote in the lines
        next(&mut run, 0, id + 1); // a wrong id
        run.players[1].alive = false;
        next(&mut run, 1, id); // a fallen sender
        run.players[1].alive = true;
        secs(&mut run, 0.1);
        let v = view(&run).unwrap();
        assert_eq!((v.index, &v.pressed, &v.votes), (want.index, &want.pressed, &want.votes));
        assert!(rx.try_recv().is_err(), "nothing changed, nothing sent");
        let id2 = open(&mut run, talk(true));
        next(&mut run, 0, id); // the first box is over
        assert!(view(&run).unwrap().pressed.is_empty());
        secs(&mut run, read_time("One.") + read_time("Two."));
        while rx.try_recv().is_ok() {}
        next(&mut run, 0, id2); // next in the question
        vote(&mut run, 0, id2, 4); // answer 4 of 4
        vote(&mut run, 0, id2 + 1, 0);
        run.players[0].alive = false;
        vote(&mut run, 0, id2, 0);
        run.players[0].alive = true;
        assert!(view(&run).unwrap().votes.is_empty());
        run.step();
        assert!(rx.try_recv().is_err(), "nothing changed, nothing sent");
    }

    #[test]
    fn a_new_box_cuts_the_old() {
        let mut run = two();
        let first = open(&mut run, talk(true));
        secs(&mut run, 3.0);
        let second = open(&mut run, talk(false));
        assert_eq!(result(&run, first), Some(Outcome::Cut));
        assert_eq!(result(&run, second), None);
        let v = view(&run).unwrap();
        assert_eq!((v.id, v.index), (second, 0));
    }

    #[test]
    fn a_box_without_a_question_ends_answered_none() {
        let mut run = two();
        let id = open(&mut run, talk(false));
        secs(&mut run, read_time("One.") + read_time("Two."));
        assert_eq!(result(&run, id), Some(Outcome::Answered(None)));
        assert!(view(&run).is_none());
    }

    #[test]
    fn the_view_goes_out_only_on_change() {
        let mut run = two();
        let id = open(&mut run, talk(true));
        let mut rx = tapped(&mut run, 0);
        run.step(); // the open
        while rx.try_recv().is_ok() {}
        steps(&mut run, 10);
        assert!(rx.try_recv().is_err());
        next(&mut run, 0, id);
        steps(&mut run, 3);
        let mut n = 0;
        while rx.try_recv().is_ok() {
            n += 1;
        }
        assert_eq!(n, 1);
    }

    #[test]
    fn nothing_opens_a_box_in_a_normal_run() {
        let mut run = two();
        steps(&mut run, 600);
        assert!(view(&run).is_none());
    }
}
