//! Who has to stand in a room for the party to count as inside it (#162).

use crate::dungeon::Rect;
use crate::run::{revive, Run};

/// Hero `pi` counts: it is alive, or it lies revivable (a body, its window open) while a living hero owns Revive.
pub fn counts(run: &Run, pi: usize) -> bool {
    let p = &run.players[pi];
    p.alive || (revive::open(run, p.fell_at) && run.players.iter().any(|q| q.alive && revive::owns(q)))
}

/// Every hero who still counts (alive, or fallen and revivable while a living hero owns Revive) stands in `room`,
/// and at least one does; shared by boss halls and riddle rooms (#9).
pub fn party_inside(run: &Run, room: Rect) -> bool {
    let mut any = false;
    for pi in 0..run.players.len() {
        if counts(run, pi) {
            if !room.contains(run.players[pi].pos()) {
                return false;
            }
            any = true;
        }
    }
    any
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::collision::MoveState;
    use crate::defs::abilities::REVIVE_WINDOW;
    use crate::defs::damage::Damage;
    use crate::defs::effects::EffectKind;
    use crate::run::effects::{Apply, Creature};
    use crate::defs::loadout::Build;
    use crate::math::Vec2;
    use crate::protocol::{BossId, ClassId};
    use crate::run::entities::Sink;
    use crate::run::revive::tests::revive_build;
    use crate::run::tests::test_run_with;
    use crate::run::RunCmd;

    /// Hero 0 a Paladin with Revive, then one hero per class in `others` (no Revive); no monsters.
    fn setup(others: &[ClassId]) -> (Run, Rect) {
        let mut heroes = vec![(ClassId::Paladin, revive_build())];
        heroes.extend(others.iter().map(|&c| (c, Build::start(c))));
        let mut run = test_run_with(&heroes, BossId::FireDemon);
        run.monsters.clear();
        let room = run.level.boss().unwrap().arena;
        (run, room)
    }

    fn put(run: &mut Run, pi: usize, at: Vec2) {
        run.players[pi].mv = MoveState::at(at.x, at.y);
    }

    fn inside(run: &mut Run, room: Rect, pi: usize) {
        put(run, pi, room.center_px() + Vec2::new(32.0, 0.0));
    }

    #[test]
    fn no_hero_counts_no_party_inside() {
        let (mut run, room) = setup(&[ClassId::Wizard]);
        run.players[0].alive = false; // the owner falls without a body: nobody can revive
        run.hurt_player(1, Damage::physical(1e6));
        assert!(!party_inside(&run, room));
        let (mut run, room) = setup(&[ClassId::Wizard]);
        for pi in 0..2 {
            inside(&mut run, room, pi);
            let conn = run.players[pi].conn;
            run.handle(RunCmd::Leave { conn });
        }
        assert!(!party_inside(&run, room));
    }

    #[test]
    fn one_living_hero_inside() {
        let mut run = test_run_with(&[(ClassId::Wizard, Build::start(ClassId::Wizard))], BossId::FireDemon);
        run.monsters.clear();
        let room = run.level.boss().unwrap().arena;
        assert!(!party_inside(&run, room));
        inside(&mut run, room, 0);
        assert!(party_inside(&run, room));
    }

    #[test]
    fn two_living_one_outside() {
        let (mut run, room) = setup(&[ClassId::Wizard]);
        inside(&mut run, room, 0);
        assert!(!party_inside(&run, room));
        inside(&mut run, room, 1);
        assert!(party_inside(&run, room));
    }

    #[test]
    fn a_revivable_fallen_outside_holds_the_hall() {
        let (mut run, room) = setup(&[ClassId::Wizard]);
        inside(&mut run, room, 0);
        run.hurt_player(1, Damage::physical(1e6));
        assert!(counts(&run, 1));
        assert!(!party_inside(&run, room));
        inside(&mut run, room, 1);
        assert!(party_inside(&run, room));
    }

    #[test]
    fn without_a_reviver_the_fallen_do_not_count() {
        let (mut run, room) = setup(&[ClassId::Wizard, ClassId::Barbarian]);
        inside(&mut run, room, 0);
        inside(&mut run, room, 1);
        run.hurt_player(2, Damage::physical(1e6));
        // The Paladin (owner) is alive and inside: the fallen Barbarian, outside, counts and holds the hall.
        assert!(counts(&run, 2));
        assert!(!party_inside(&run, room));
        let (mut run, room) = setup(&[ClassId::Wizard]);
        inside(&mut run, room, 1);
        run.hurt_player(0, Damage::physical(1e6)); // the owner falls too
        assert!(!counts(&run, 0));
        assert!(party_inside(&run, room));
        let (mut run, room) = setup(&[ClassId::Wizard, ClassId::Barbarian]);
        run.players[0].alive = false; // no living owner at all
        inside(&mut run, room, 1);
        run.hurt_player(2, Damage::physical(1e6));
        assert!(!counts(&run, 2));
        assert!(party_inside(&run, room));
    }

    #[test]
    fn bodies_that_cannot_come_back_do_not_count() {
        for how in 0..3 {
            let (mut run, room) = setup(&[ClassId::Wizard]);
            inside(&mut run, room, 0);
            match how {
                0 => {
                    run.hurt_player(1, Damage::physical(1e6));
                    run.players[1].fell_at = Some(run.time - REVIVE_WINDOW - 1.0);
                }
                1 => run.kill_player(1, Sink::Fall),
                _ => {
                    let conn = run.players[1].conn;
                    run.handle(RunCmd::Leave { conn });
                }
            }
            assert!(!counts(&run, 1), "how {how}");
            assert!(party_inside(&run, room), "how {how}");
        }
    }

    #[test]
    fn a_charmed_hero_counts() {
        let (mut run, room) = setup(&[ClassId::Wizard]);
        inside(&mut run, room, 0);
        let src = Some((9999, run.players[1].pos()));
        assert!(run.apply(Creature::Player(1), Apply { power: None, magical: true, source: src, ..Apply::plain(EffectKind::Charmed, Some(5.0)) }));
        run.step();
        assert!(crate::run::charm::is_hero_charmed(&run.players[1]));
        assert!(counts(&run, 1));
        assert!(!party_inside(&run, room));
    }
}
