//! Revive (#221): fallen heroes and monsters keep a body for `REVIVE_WINDOW` seconds. A hero keeps it in
//! `Player.fell_at`, a monster in `Run.bodies` (stamped at death in `mod.rs`); this file ends the window.

use super::targets::Side;
use super::Run;
use crate::defs::abilities::REVIVE_WINDOW;
use crate::protocol::Ev;

/// Seconds of the window left for a fall at run time `at` (at most 0 once the body is gone).
pub fn left(run: &Run, at: f64) -> f64 {
    at + REVIVE_WINDOW - run.time
}

/// Ends the windows that ran out, and drops the body of a summoned companion whose recruiter fell or summoned anew.
pub fn sweep(run: &mut Run) {
    let mut lost = Vec::new();
    for i in 0..run.players.len() {
        if run.players[i].fell_at.is_some_and(|at| left(run, at) <= 0.0) {
            run.players[i].fell_at = None;
            lost.push(format!("{}'s body is lost", run.players[i].name));
        }
    }
    let bodies = std::mem::take(&mut run.bodies);
    for b in bodies {
        let over = b.fell_at.is_none_or(|at| left(run, at) <= 0.0);
        // A summon belongs to one living hero and stands in for their single wolf.
        let orphan = b.companion.as_ref().is_some_and(|c| c.summoned && !run.players.iter().any(|p| p.id == c.recruiter && p.alive && p.wolf.is_none()));
        if over || orphan {
            if over && b.side == Side::Friendly {
                let name = super::rules_log::tags::tag_name(b.kind).unwrap_or("companion");
                lost.push(format!("The {name}'s body is lost"));
            }
        } else {
            run.bodies.push(b);
        }
    }
    for text in lost {
        run.event(Ev::Msg { text }, None);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::defs::damage::Damage;
    use crate::defs::effects::EffectKind;
    use crate::defs::enemies::EnemyType;
    use crate::math::Vec2;
    use crate::protocol::{BossId, ClassId};
    use crate::run::effects::{Apply, Creature};
    use crate::run::entities::{Companion, Sink};
    use crate::run::tests::test_run;
    use crate::run::RunCmd;

    fn arena(classes: &[ClassId]) -> Run {
        let mut run = test_run(classes, BossId::FireDemon);
        run.monsters.retain(|m| m.is_boss);
        run
    }

    fn orc(run: &mut Run) -> usize {
        let id = run.spawn_enemy(EnemyType::OrcWarrior, run.players[0].pos() + Vec2::new(80.0, 0.0), None);
        run.monster_idx(id).unwrap()
    }

    fn msgs(run: &Run, text: &str) -> usize {
        run.events.iter().filter(|(e, _)| matches!(e, Ev::Msg { text: t } if t == text)).count()
    }

    #[test]
    fn a_hero_killed_by_a_blow_leaves_a_body() {
        let mut run = arena(&[ClassId::Wizard]);
        run.hurt_player(0, Damage::physical(1e6));
        assert!(!run.players[0].alive);
        assert_eq!(run.players[0].fell_at, Some(run.time));
    }

    #[test]
    fn a_hero_lost_to_a_chasm_or_water_leaves_none() {
        for how in [Sink::Fall, Sink::Drown] {
            let mut run = arena(&[ClassId::Wizard]);
            run.kill_player(0, how);
            assert!(!run.players[0].alive);
            assert_eq!(run.players[0].fell_at, None);
        }
    }

    #[test]
    fn a_hero_who_left_leaves_none() {
        let mut run = arena(&[ClassId::Wizard, ClassId::Paladin]);
        run.hurt_player(0, Damage::physical(1e6));
        assert!(run.players[0].fell_at.is_some());
        let conn = run.players[0].conn;
        run.handle(RunCmd::Leave { conn });
        assert_eq!(run.players[0].fell_at, None);
        let conn = run.players[1].conn;
        run.handle(RunCmd::Leave { conn });
        assert_eq!(run.players[1].fell_at, None);
    }

    #[test]
    fn a_monster_killed_by_a_blow_lies_in_bodies() {
        let mut run = arena(&[ClassId::Wizard]);
        let oi = orc(&mut run);
        let id = run.monsters[oi].id;
        run.hurt_monster(oi, Damage::physical(1e6), false, None);
        run.step();
        assert!(run.monster_idx(id).is_none());
        assert_eq!(run.bodies.len(), 1);
        assert_eq!(run.bodies[0].id, id);
        assert!(run.bodies[0].fell_at.is_some());
    }

    #[test]
    fn chasm_minion_and_boss_deaths_leave_no_body() {
        let mut run = arena(&[ClassId::Wizard]);
        let oi = orc(&mut run);
        run.kill_by_terrain(oi);
        let mid = run.spawn_enemy(EnemyType::OrcWarrior, run.players[0].pos() + Vec2::new(90.0, 0.0), Some(run.players[0].id));
        let mi = run.monster_idx(mid).unwrap();
        run.kill_monster_by(mi, false);
        let bi = run.monsters.iter().position(|m| m.is_boss).unwrap();
        run.kill_monster_by(bi, true);
        run.step();
        assert!(run.bodies.is_empty(), "{} bodies", run.bodies.len());
    }

    #[test]
    fn a_charmed_monster_lies_on_its_own_side() {
        let mut run = arena(&[ClassId::Wizard]);
        let oi = orc(&mut run);
        let src = Some((run.players[0].id, run.players[0].pos()));
        assert!(run.apply(Creature::Monster(oi), Apply { power: None, magical: true, source: src, ..Apply::plain(EffectKind::Charmed, Some(5.0)) }));
        run.step();
        assert_eq!(run.monsters[oi].side, Side::Friendly);
        run.hurt_monster(oi, Damage::physical(1e6), false, None);
        run.step();
        assert_eq!(run.bodies.len(), 1);
        assert_eq!(run.bodies[0].side, Side::Hostile);
    }

    /// A Friendly knight recruited by hero 0.
    fn knight(run: &mut Run) -> usize {
        let id = run.spawn_enemy(EnemyType::Knight, run.players[0].pos() + Vec2::new(20.0, 0.0), None);
        let mi = run.monster_idx(id).unwrap();
        let hero = run.players[0].id;
        let m = &mut run.monsters[mi];
        m.side = Side::Friendly;
        m.companion = Some(Companion { escort: &crate::defs::companions::KNIGHT_ESCORT, leader: hero, recruiter: hero, summoned: false, prey: None, following: false, reach_t: 0.0 });
        mi
    }

    #[test]
    fn a_body_is_lost_after_the_window() {
        let mut run = arena(&[ClassId::Wizard, ClassId::Paladin]);
        let ki = knight(&mut run);
        let tag = crate::run::rules_log::tags::tag_name(run.monsters[ki].kind).unwrap_or("companion");
        let oi = orc(&mut run);
        run.hurt_player(1, Damage::physical(1e6));
        run.hurt_monster(ki, Damage::physical(1e6), false, None);
        run.hurt_monster(oi, Damage::physical(1e6), false, None);
        run.step();
        assert_eq!(run.bodies.len(), 2);
        let at = run.players[1].fell_at.unwrap();
        let (mut hero_msg, mut knight_msg) = (0, 0);
        while run.time <= at + REVIVE_WINDOW + 0.1 {
            run.events.clear();
            run.step();
            hero_msg += msgs(&run, &format!("{}'s body is lost", run.players[1].name));
            knight_msg += msgs(&run, &format!("The {tag}'s body is lost"));
        }
        assert_eq!(run.players[1].fell_at, None);
        assert!(run.bodies.is_empty());
        assert_eq!((hero_msg, knight_msg), (1, 1));
    }

    #[test]
    fn a_wolf_body_goes_when_its_ranger_falls_or_summons_again() {
        for falls in [true, false] {
            let mut run = arena(&[ClassId::ElvenRanger]);
            let id = crate::run::wolf::spawn_wolf(&mut run, 0);
            let mi = run.monster_idx(id).unwrap();
            run.hurt_monster(mi, Damage::physical(1e6), false, None);
            run.step();
            assert_eq!(run.bodies.len(), 1, "the body is kept");
            assert!(run.players[0].wolf.is_none());
            if falls {
                run.hurt_player(0, Damage::physical(1e6));
            } else {
                run.players[0].cd2 = 0.0;
                crate::run::wolf::use_ability(&mut run, 0);
            }
            run.step();
            assert!(run.bodies.is_empty(), "falls {falls}");
        }
    }
}
