//! The start room's knight (#161): E next to him opens his talk instead of recruiting. He asks a riddle; the
//! party's answer decides whether he joins or refuses for the rest of the run. The right answer's index stays here.

use super::companion::{join, recruitable};
use super::talk::{self, Outcome, Question, Talk, TalkId};
use super::Run;
use crate::defs::riddles::*;
use crate::protocol::ServerMsg;
use rand::seq::SliceRandom;
use rand::{RngExt, SeedableRng};
use rand_chacha::ChaCha8Rng;

pub struct Asking {
    pub talk: TalkId,
    /// The monster's entity id.
    pub monster: u32,
    /// The hero who pressed E: the would-be recruiter.
    pub hero: u32,
}

pub struct Parley {
    pub text: &'static str,
    pub answers: [&'static str; 4],
    pub right: u8,
    pub asking: Option<Asking>,
    /// The one-line box last opened by the knight, if any.
    pub line_box: Option<TalkId>,
    /// Monster ids that refuse to talk for the rest of the run.
    pub refused: Vec<u32>,
}

impl Parley {
    /// The run's riddle, drawn from its own stream: `run.rng` is never touched.
    pub fn new(seed: u64) -> Parley {
        let mut rng = ChaCha8Rng::seed_from_u64(seed ^ RIDDLE_SALT);
        let r = &RIDDLES[rng.random_range(0..RIDDLES.len())];
        let mut answers = [r.right, r.wrong[0], r.wrong[1], r.wrong[2]];
        answers.shuffle(&mut rng);
        let right = answers.iter().position(|a| *a == r.right).expect("the right answer") as u8;
        Parley { text: r.text, answers, right, asking: None, line_box: None, refused: vec![] }
    }
}

fn speaker(kind: crate::defs::kinds::EntityKind) -> String {
    crate::run::rules_log::tags::tag_name(kind).unwrap_or("Stranger").to_string()
}

fn say(run: &mut Run, mi: usize, line: &str) {
    let m = &run.monsters[mi];
    let talk = Talk { speaker: speaker(m.kind), kind: Some(m.kind as u8), lines: vec![line.to_string()], question: None };
    run.parley.line_box = Some(talk::open(run, talk));
}

/// E's step after waking a teammate: false when no one in reach could talk (E goes on to barrels and torches).
pub fn press(run: &mut Run, pi: usize) -> bool {
    let Some(mi) = recruitable(run, pi) else { return false };
    let open = |id: Option<TalkId>| id.is_some_and(|id| talk::is_open(run, id));
    if open(run.parley.asking.as_ref().map(|a| a.talk)) || open(run.parley.line_box) {
        return true;
    }
    if run.parley.refused.contains(&run.monsters[mi].id) {
        say(run, mi, KNIGHT_DONE);
        return true;
    }
    let m = &run.monsters[mi];
    let (kind, monster) = (m.kind, m.id);
    let mut lines: Vec<String> = KNIGHT_ASKS.iter().map(|l| l.to_string()).collect();
    lines.push(run.parley.text.to_string());
    let question = Question::new(run.parley.answers.iter().map(|a| a.to_string()).collect());
    let id = talk::open(run, Talk { speaker: speaker(kind), kind: Some(kind as u8), lines, question: Some(question) });
    run.parley.asking = Some(Asking { talk: id, monster, hero: run.players[pi].id });
    true
}

pub fn tick(run: &mut Run) {
    let Some(a) = run.parley.asking.as_ref() else { return };
    let (id, monster, hero) = (a.talk, a.monster, a.hero);
    let mi = run.monster_idx(monster).filter(|&mi| run.monsters[mi].alive && run.monsters[mi].side == super::targets::Side::Neutral);
    let Some(mi) = mi else {
        run.parley.asking = None;
        return;
    };
    match talk::result(run, id) {
        None => {}
        Some(Outcome::Answered(Some(a))) => {
            run.parley.asking = None;
            if a == run.parley.right {
                say(run, mi, KNIGHT_RIGHT);
                join(run, mi, hero);
            } else {
                say(run, mi, KNIGHT_WRONG);
                run.parley.refused.push(monster);
                let msg = ServerMsg::Unwilling { id: monster };
                for p in &run.players {
                    run.send(p, &msg);
                }
            }
        }
        Some(_) => run.parley.asking = None,
    }
}

/// With his riddle box open, every living hero votes the right answer (or a wrong one) and time runs until the
/// asking ends. Returns the events seen on the way.
#[cfg(test)]
pub(crate) fn answer(run: &mut Run, right: bool) -> Vec<crate::protocol::Ev> {
    let id = run.parley.asking.as_ref().expect("a riddle box").talk;
    let pick = if right { run.parley.right } else { (run.parley.right + 1) % 4 };
    let mut seen = vec![];
    for _ in 0..3000 {
        if run.parley.asking.is_none() {
            break;
        }
        if talk::view(run).is_some_and(|v| v.id == id && !v.answers.is_empty() && v.chosen.is_none()) {
            for pi in 0..run.players.len() {
                talk::vote(run, pi, id, pick);
            }
        }
        run.step();
        seen.extend(run.events.drain(..).map(|e| e.0));
    }
    assert!(run.parley.asking.is_none(), "the asking ended");
    seen
}

/// Hero `pi` recruits the knight beside them the way players do: E, then the party answers right.
#[cfg(test)]
pub(crate) fn recruit_by_talk(run: &mut Run, pi: usize) {
    super::companion::tests::press_e(run, pi);
    run.step();
    answer(run, true);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::Ev;
    use crate::run::companion::tests::{knight_run, move_player, neutral_knight, press_e};
    use crate::run::targets::Side;
    use crate::run::{talk, RunCmd};
    use crate::math::Vec2;
    use axum::extract::ws::Message;
    use tokio::sync::mpsc::unbounded_channel;

    fn secs(run: &mut Run, s: f64) {
        for _ in 0..(s / crate::run::DT).round() as usize {
            run.step();
        }
    }

    fn open_box(run: &mut Run) -> (u32, usize) {
        press_e(run, 0);
        run.step();
        let a = run.parley.asking.as_ref().expect("asking");
        (a.talk, run.monster_idx(a.monster).unwrap())
    }

    #[test]
    fn e_opens_the_knights_talk() {
        let mut run = knight_run();
        let ki = neutral_knight(&mut run, 12.0);
        press_e(&mut run, 0);
        run.step();
        assert_eq!(run.monsters[ki].side, Side::Neutral);
        let v = talk::view(&run).expect("a box");
        assert_eq!((v.speaker.as_str(), v.index, v.count, v.line.as_str()), ("Knight", 0, 3, KNIGHT_ASKS[0]));
        assert!(v.answers.is_empty());
        secs(&mut run, 20.0);
        let v = talk::view(&run).unwrap();
        assert_eq!(v.line, run.parley.text);
        assert_eq!(v.answers, run.parley.answers.map(String::from).to_vec());
        assert!(RIDDLES.iter().any(|r| r.text == run.parley.text));
    }

    #[test]
    fn the_right_answer_recruits_with_the_presser() {
        let mut run = knight_run();
        let ki = neutral_knight(&mut run, 12.0);
        let h0 = run.players[0].pos();
        move_player(&mut run, 1, h0 + Vec2::new(12.0, 10.0));
        press_e(&mut run, 1);
        run.step();
        let seen = answer(&mut run, true);
        assert!(seen.iter().any(|e| matches!(e, Ev::Msg { text } if text == "p1 recruited the Knight")), "the message");
        assert!(seen.iter().any(|e| matches!(e, Ev::Boom { k: 9, .. })), "the puff");
        let k = &run.monsters[ki];
        assert_eq!(k.side, Side::Friendly);
        assert_eq!(k.companion.as_ref().unwrap().recruiter, run.players[1].id);
        assert_eq!(talk::view(&run).unwrap().line, KNIGHT_RIGHT);
    }

    #[test]
    fn the_presser_gone_falls_back_to_the_leader_rule() {
        let mut run = knight_run();
        let ki = neutral_knight(&mut run, 12.0);
        let h0 = run.players[0].pos();
        move_player(&mut run, 1, h0 + Vec2::new(12.0, 10.0));
        press_e(&mut run, 1);
        run.step();
        let conn = run.players[1].conn;
        run.handle(RunCmd::Leave { conn });
        answer(&mut run, true);
        let recruiter = run.monsters[ki].companion.as_ref().expect("joined").recruiter;
        run.step();
        let c2 = run.monsters[ki].companion.as_ref().unwrap();
        assert_eq!(recruiter, run.players[1].id);
        assert_eq!(c2.leader, run.players[0].id);
        assert_eq!(crate::run::companion::leader_of(&run, c2, Side::Friendly), Some(crate::run::effects::Creature::Player(0)));
    }

    #[test]
    fn a_wrong_answer_refuses_for_the_run() {
        let mut run = knight_run();
        let ki = neutral_knight(&mut run, 12.0);
        let (tx, mut rx) = unbounded_channel();
        run.players[0].tx = Some(tx);
        let mid = run.monsters[ki].id;
        press_e(&mut run, 0);
        run.step();
        answer(&mut run, false);
        assert_eq!(run.monsters[ki].side, Side::Neutral);
        assert_eq!(run.parley.refused, vec![mid]);
        assert_eq!(talk::view(&run).unwrap().line, KNIGHT_WRONG);
        let mut unwilling = false;
        while let Ok(Message::Binary(b)) = rx.try_recv() {
            unwilling |= b[..] == crate::protocol::encode(&ServerMsg::Unwilling { id: mid })[..];
        }
        assert!(unwilling, "Unwilling went out");
        secs(&mut run, 12.0);
        assert!(talk::view(&run).is_none());
        press_e(&mut run, 0);
        run.step();
        let v = talk::view(&run).expect("a box");
        assert_eq!((v.line.as_str(), v.count, v.answers.len()), (KNIGHT_DONE, 1, 0));
        assert!(run.parley.asking.is_none());
    }

    #[test]
    fn a_refused_knights_box_opens_again_after_many_boxes_finished() {
        let mut run = knight_run();
        let ki = neutral_knight(&mut run, 12.0);
        let id = open_box(&mut run).0;
        answer(&mut run, false);
        secs(&mut run, 12.0);
        assert!(!talk::is_open(&run, id));
        for _ in 0..10 {
            talk::open(&mut run, talk::Talk { speaker: "X".into(), kind: None, lines: vec!["Hi.".into()], question: None });
            secs(&mut run, 4.0);
        }
        assert!(talk::view(&run).is_none());
        press_e(&mut run, 0);
        run.step();
        assert_eq!(run.monsters[ki].side, Side::Neutral);
        assert_eq!(talk::view(&run).expect("a box").line, KNIGHT_DONE);
    }

    #[test]
    fn the_reply_box_goes_out_in_the_tick_the_riddle_closes() {
        let mut run = knight_run();
        neutral_knight(&mut run, 12.0);
        let (id, _) = open_box(&mut run);
        let (tx, mut rx) = unbounded_channel();
        run.players[0].tx = Some(tx);
        let none = crate::protocol::encode(&ServerMsg::Talk { view: None });
        let pick = run.parley.right;
        for _ in 0..3000 {
            if talk::view(&run).is_some_and(|v| v.id == id && !v.answers.is_empty() && v.chosen.is_none()) {
                for pi in 0..run.players.len() {
                    talk::vote(&mut run, pi, id, pick);
                }
            }
            run.step();
            while let Ok(Message::Binary(b)) = rx.try_recv() {
                assert!(b[..] != none[..], "no tick shows the box shut");
            }
            if run.parley.asking.is_none() {
                break;
            }
        }
        assert_eq!(talk::view(&run).expect("the reply box").line, KNIGHT_RIGHT);
    }

    #[test]
    fn no_answer_lets_the_party_ask_again() {
        let mut run = knight_run();
        neutral_knight(&mut run, 12.0);
        press_e(&mut run, 0);
        run.step();
        let (text, order) = (run.parley.text, run.parley.answers);
        secs(&mut run, 60.0);
        assert!(run.parley.asking.is_none());
        assert!(talk::view(&run).is_none());
        press_e(&mut run, 0);
        run.step();
        assert!(run.parley.asking.is_some());
        assert_eq!((run.parley.text, run.parley.answers), (text, order));
    }

    #[test]
    fn a_cut_box_lets_the_party_ask_again() {
        let mut run = knight_run();
        neutral_knight(&mut run, 12.0);
        open_box(&mut run);
        talk::open(&mut run, talk::Talk { speaker: "X".into(), kind: None, lines: vec!["Hi.".into()], question: None });
        run.step();
        assert!(run.parley.asking.is_none());
    }

    #[test]
    fn e_while_his_box_is_open_does_nothing() {
        let mut run = knight_run();
        neutral_knight(&mut run, 12.0);
        let (id, _) = open_box(&mut run);
        assert!(press(&mut run, 0));
        assert_eq!(run.parley.asking.as_ref().unwrap().talk, id);
        assert_eq!(talk::view(&run).unwrap().index, 0);
    }

    #[test]
    fn two_presses_in_one_tick_open_one_box() {
        let mut run = knight_run();
        neutral_knight(&mut run, 12.0);
        let h0 = run.players[0].pos();
        move_player(&mut run, 1, h0 + Vec2::new(0.0, 10.0));
        press_e(&mut run, 0);
        press_e(&mut run, 1);
        run.step();
        assert_eq!(run.parley.asking.as_ref().unwrap().hero, run.players[0].id);
        assert_eq!(talk::view(&run).unwrap().id, run.parley.asking.as_ref().unwrap().talk);
    }

    #[test]
    fn the_riddle_follows_the_seed() {
        let a = Parley::new(7);
        let b = Parley::new(7);
        assert_eq!((a.text, a.answers, a.right), (b.text, b.answers, b.right));
        let mut seen = std::collections::HashSet::new();
        for s in 0..200 {
            let p = Parley::new(s);
            let r = RIDDLES.iter().find(|r| r.text == p.text).unwrap();
            assert_eq!(p.answers[p.right as usize], r.right);
            seen.insert((p.text, p.right));
        }
        assert!(RIDDLES.iter().all(|r| (0..4).all(|i| seen.contains(&(r.text, i)))));
    }
}
