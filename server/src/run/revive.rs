//! Revive (#221): fallen heroes and monsters keep a body for `REVIVE_WINDOW` seconds. A hero keeps it in
//! `Player.fell_at`, a monster in `Run.bodies` (stamped at death in `mod.rs`); this file ends the window.

use super::effects::Creature;
use super::entities::hit_radius;
use super::rules_log::EndReason;
use super::targets::{self, Side};
use super::Run;
use crate::collision::MoveState;
use crate::defs::abilities::{AbilityId, REVIVE_HP_SHARE, REVIVE_PICK_SLACK, REVIVE_WINDOW};
use crate::defs::classes::PLAYER_RADIUS;
use crate::defs::damage::What;
use crate::defs::kinds::Anim;
use crate::dungeon::Map;
use crate::math::Vec2;
use crate::protocol::Ev;

/// Seconds of the window left for a fall at run time `at` (at most 0 once the body is gone).
pub fn left(run: &Run, at: f64) -> f64 {
    at + REVIVE_WINDOW - run.time
}

/// A body was left (`fell_at`) and its window is not over.
pub fn open(run: &Run, fell_at: Option<f64>) -> bool {
    fell_at.is_some_and(|at| left(run, at) > 0.0)
}

/// The hero has Revive in its primary or secondary.
pub fn owns(p: &super::Player) -> bool {
    [&p.sheet.primary, &p.sheet.secondary].iter().any(|a| a.id == AbilityId::Revivification)
}

/// How the messages call a monster of `kind` ("Knight").
fn tag(kind: crate::defs::kinds::EntityKind) -> &'static str {
    super::rules_log::tags::tag_name(kind).unwrap_or("companion")
}

/// A fallen creature that can be brought back: a hero (an index into `players`) or a monster's body (into `bodies`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fallen {
    Hero(usize),
    Body(usize),
}

/// Why a press of Revive does nothing (it costs no cooldown).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
    /// No revivable body of the caster's side under the aim point.
    NoOne,
    /// One is there, but beyond the caster's reach.
    TooFar,
}

/// Every revivable fallen of `side` (dead, a body left, inside its window): who, where, and the radius of its hit cylinder.
/// Heroes come first, each group in index order.
pub(super) fn fallen(run: &Run, side: Side) -> Vec<(Fallen, Vec2, f64)> {
    let open = |at: Option<f64>| open(run, at);
    let heroes = run.players.iter().enumerate().filter(|(_, p)| !p.alive && p.side == side && open(p.fell_at)).map(|(i, p)| (Fallen::Hero(i), p.pos(), hit_radius(PLAYER_RADIUS)));
    let bodies = run.bodies.iter().enumerate().filter(|(_, m)| m.side == side && open(m.fell_at) && !orphan(run, m)).map(|(i, m)| (Fallen::Body(i), m.pos, m.hit_radius()));
    heroes.chain(bodies).collect()
}

/// Milliseconds of `secs` (rounded up) for the wire's 16 bits.
fn ms16(secs: f64) -> u32 {
    (secs * 1000.0).ceil().clamp(0.0, u16::MAX as f64) as u32
}

/// Seconds left of the ritual a hero is running (0: none).
pub fn ritual_left(p: &super::Player) -> f64 {
    p.cast.filter(|&(id, ..)| id == AbilityId::Revivification).map_or(0.0, |(_, left, _)| left)
}

/// The `extra` of a `DEAD` snapshot entity `id` that fell at run time `fell_at`: the ms left of its window in the low
/// 16 bits (0: not revivable), the ms left of a hero's ritual over it in the high 16 (0: none). The window waits during a ritual.
pub fn packed_extra(run: &Run, id: u32, fell_at: Option<f64>) -> u32 {
    let window = fell_at.map_or(0, |at| ms16(left(run, at)));
    let ritual = run.players.iter().filter(|p| p.alive).find(|p| p.cast.is_some_and(|(_, _, t)| t == id)).map_or(0, |p| ms16(ritual_left(p)));
    if window == 0 { 0 } else { window | (ritual << 16) }
}

/// A summon belongs to one living hero and stands in for their single wolf: with that hero fallen or a wolf again, its body is no use.
fn orphan(run: &Run, b: &super::entities::Monster) -> bool {
    b.companion.as_ref().is_some_and(|c| c.summoned && !run.players.iter().any(|p| p.id == c.recruiter && p.alive && p.wolf.is_none()))
}

/// How the messages name `who`: a hero by name, a monster as "the Knight".
fn name_of(run: &Run, who: Fallen) -> String {
    match who {
        Fallen::Hero(i) => run.players[i].name.clone(),
        Fallen::Body(i) => format!("the {}", tag(run.bodies[i].kind)),
    }
}

/// The entity id of `who`.
pub fn id_of(run: &Run, who: Fallen) -> u32 {
    match who {
        Fallen::Hero(i) => run.players[i].id,
        Fallen::Body(i) => run.bodies[i].id,
    }
}

/// The fallen with entity id `id`, if one is still lying there (revivable or not).
fn find(run: &Run, id: u32) -> Option<Fallen> {
    run.players.iter().position(|p| p.id == id && !p.alive).map(Fallen::Hero).or_else(|| run.bodies.iter().position(|m| m.id == id).map(Fallen::Body))
}

/// The revivable fallen of `caster`'s side the aim point `at` is on: within its hit radius and `REVIVE_PICK_SLACK`;
/// of several, the nearest `at` (heroes first, then the lower index). It must lie within `radius` of the caster.
pub fn target(run: &Run, caster: Creature, at: Vec2, radius: f64) -> Result<Fallen, Refusal> {
    let (who, pos, _) = fallen(run, targets::side(run, caster))
        .into_iter()
        .filter(|&(_, pos, r)| pos.dist(at) <= r + REVIVE_PICK_SLACK)
        .min_by(|a, b| a.1.dist(at).total_cmp(&b.1.dist(at)))
        .ok_or(Refusal::NoOne)?;
    if pos.dist(run.creature_pos(caster)) > radius {
        return Err(Refusal::TooFar);
    }
    Ok(who)
}

/// Where the nearest revivable fallen of `user`'s side within `radius` of it lies: what an AI user aims at.
pub fn nearest_body(run: &Run, user: Creature, radius: f64) -> Option<Vec2> {
    let me = run.creature_pos(user);
    fallen(run, targets::side(run, user)).into_iter().map(|(_, pos, _)| pos).filter(|p| p.dist(me) <= radius).min_by(|a, b| a.dist(me).total_cmp(&b.dist(me)))
}

/// The press: a hero starts the ritual over `who` (locked by id); everyone is told.
pub fn begin(run: &mut Run, pi: usize, id: AbilityId, windup: f64, who: Fallen) {
    run.players[pi].cast = Some((id, windup, id_of(run, who)));
    let text = format!("{} begins the Revivification Ritual over {}", run.players[pi].name, name_of(run, who));
    run.event(Ev::Msg { text }, None);
}

/// The hero's ability with this id, whichever slot holds it.
fn ability_of(run: &Run, pi: usize, id: AbilityId) -> Option<crate::sheet::ResolvedAbility> {
    let s = &run.players[pi].sheet;
    [&s.primary, &s.secondary].into_iter().find(|a| a.id == id).cloned()
}

/// Ends the hero's ritual: it starts the cooldown at `share` of the full one and drops the channel pose.
fn end(run: &mut Run, pi: usize, a: Option<crate::sheet::ResolvedAbility>, share: f64) {
    let p = &mut run.players[pi];
    let mut started = None;
    if let Some(a) = &a {
        let cd = super::keystones::cooldown(p, a.cooldown) * share;
        if crate::defs::abilities::def(a.id).slot == crate::defs::abilities::AbilitySlot::Primary {
            p.cd1 = cd;
        } else {
            p.cd2 = cd;
        }
        started = Some(cd);
    }
    if p.anim == Anim::Channel {
        p.anim = Anim::Idle;
        p.anim_start = run.time;
    }
    if let (Some(a), Some(cd)) = (&a, started) {
        super::rules_log::cast(run, pi, a, cd); // the press logged nothing: this is the cooldown it really set
    }
}

/// A hero's ritual ends: the target locked at the press is found again by its id and brought back if it is still
/// revivable and within reach of where the caster stands now (the full cooldown); else nothing happens and the
/// cooldown stays unspent.
pub fn land(run: &mut Run, pi: usize) {
    let Some((id, _, target)) = run.players[pi].cast.take() else { return };
    let caster = Creature::Player(pi);
    let Some(a) = ability_of(run, pi, id) else { return };
    let side = targets::side(run, caster);
    let who = find(run, target).filter(|&who| fallen(run, side).iter().any(|&(f, pos, _)| f == who && pos.dist(run.creature_pos(caster)) <= a.radius));
    match who {
        Some(who) => {
            bring_back(run, caster, who);
            end(run, pi, Some(a), 1.0);
        }
        None => end(run, pi, None, 0.0),
    }
}

/// Something broke the hero's ritual (a move, a second press, being held or pushed): half the cooldown, and everyone is told.
pub fn break_ritual(run: &mut Run, pi: usize) {
    let Some((id, _, target)) = run.players[pi].cast.take() else { return };
    let name = find(run, target).map_or_else(|| "the fallen".to_string(), |who| name_of(run, who));
    let a = ability_of(run, pi, id);
    end(run, pi, a, 0.5);
    run.event(Ev::Msg { text: format!("The ritual over {name} was broken") }, None);
}

/// Where `at` is safe ground, else `last_safe`.
fn stand_at(run: &Run, at: Vec2, last_safe: Vec2) -> Vec2 {
    let (tx, ty) = Map::tile_of(at);
    if run.layout.map.safe(tx, ty) {
        at
    } else {
        last_safe
    }
}

/// `caster` brings `who` back to life where it fell (on its last safe ground if that spot is not safe), with
/// `REVIVE_HP_SHARE` of its max HP, no status effects, and the sparkles and the message for everyone.
pub fn bring_back(run: &mut Run, caster: Creature, who: Fallen) {
    let by = Some((run.creature_id(caster), What::Ability(AbilityId::Revivification)));
    let caster_name = match caster {
        Creature::Player(pi) => run.players[pi].name.clone(),
        Creature::Monster(mi) => format!("The {}", tag(run.monsters[mi].kind)),
    };
    let (healed, to, name) = match who {
        Fallen::Hero(pi) => {
            let p = &run.players[pi];
            let to = stand_at(run, p.pos(), p.last_safe);
            let p = &mut run.players[pi];
            p.mv = MoveState::at(to.x, to.y);
            p.alive = true;
            p.hp = 0.0;
            p.fell_at = None;
            p.spectating = None;
            p.sinking = None;
            p.slam = None;
            p.cast = None;
            p.charm = None;
            p.stall_water_t = 0.0;
            p.sheet_dirty = true;
            p.inputs.clear();
            p.anim = Anim::Idle;
            p.anim_start = run.time;
            p.history.clear();
            let name = p.name.clone();
            clear_effects(run, Creature::Player(pi));
            let max = run.players[pi].max_hp;
            (run.heal_player(pi, max * REVIVE_HP_SHARE, by), to, name)
        }
        Fallen::Body(bi) => {
            let mut m = run.bodies.remove(bi);
            let to = stand_at(run, m.pos, m.last_safe);
            m.pos = to;
            m.alive = true;
            m.hp = 0.0;
            m.fell_at = None;
            m.ai = super::entities::Ai::new(to);
            m.sinking = None;
            m.slam = None;
            m.channel = None;
            m.dash = None;
            m.dodge = None;
            m.announced = None;
            m.charm = None;
            m.water_t = 0.0;
            m.breath_t = 0.0;
            m.knock = Vec2::ZERO;
            m.anim = Anim::Idle;
            m.anim_start = run.time;
            m.history.clear();
            // A summoned companion goes back to its recruiter, who may heal it at once (its dead-wolf wait ends).
            let ranger = m.companion.as_ref().filter(|c| c.summoned).map(|c| (c.recruiter, m.id));
            let name = format!("the {}", tag(m.kind));
            run.monsters.push(m);
            let mi = run.monsters.len() - 1;
            if let Some(ri) = ranger.and_then(|(r, _)| run.player_idx(r)) {
                run.players[ri].wolf = ranger.map(|(_, id)| id);
                run.players[ri].cd2 = 0.0;
            }
            clear_effects(run, Creature::Monster(mi));
            let max = run.monsters[mi].max_hp;
            (run.heal_monster(mi, max * REVIVE_HP_SHARE, by), to, name)
        }
    };
    // The healing of a hero of the heroes' side counts on the end screen.
    if let Creature::Player(ci) = caster {
        if run.players[ci].side == Side::Friendly {
            run.players[ci].healing += healed;
        }
    }
    run.event(Ev::Boom { x: to.x as f32, y: to.y as f32, r: 10.0, k: 9 }, Some(to));
    run.event(Ev::Msg { text: format!("{caster_name} revived {name}") }, None);
}

/// Every status effect ends: a revived creature comes back with none.
fn clear_effects(run: &mut Run, c: Creature) {
    let held = match c {
        Creature::Player(i) => run.players[i].effects.present_kinds(),
        Creature::Monster(i) => run.monsters[i].effects.present_kinds(),
    };
    for k in held {
        run.remove_effect_why(c, k, EndReason::Revived);
    }
    // Effects that ended while it lay dead left its numbers as they were (`refresh_attrs` skips the dead).
    run.refresh_attrs(c);
}

/// Ends the windows that ran out, and drops the body of a summoned companion whose recruiter fell or summoned anew.
pub fn sweep(run: &mut Run) {
    // A body under a running ritual keeps its window: its clock waits.
    let locked: Vec<u32> = run.players.iter().filter_map(|p| p.cast.map(|(_, _, id)| id)).collect();
    for p in run.players.iter_mut().filter(|p| locked.contains(&p.id)) {
        p.fell_at = p.fell_at.map(|at| at + super::DT);
    }
    for b in run.bodies.iter_mut().filter(|b| locked.contains(&b.id)) {
        b.fell_at = b.fell_at.map(|at| at + super::DT);
    }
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
        if over || orphan(run, &b) {
            if over && b.side == Side::Friendly {
                lost.push(format!("The {}'s body is lost", tag(b.kind)));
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
pub(crate) mod tests {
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
        crate::run::levels::boss::start(&mut run);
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
        // A living hero never has one, so give it one to see that leaving clears it.
        run.players[1].fell_at = Some(run.time);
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
        let (mut hero_msg, mut knight_msg, mut any_msg) = (0, 0, 0);
        while run.time <= at + REVIVE_WINDOW + 0.1 {
            run.events.clear();
            run.step();
            hero_msg += msgs(&run, &format!("{}'s body is lost", run.players[1].name));
            knight_msg += msgs(&run, &format!("The {tag}'s body is lost"));
            any_msg += run.events.iter().filter(|(e, _)| matches!(e, Ev::Msg { text } if text.contains("body is lost"))).count();
        }
        assert_eq!(run.players[1].fell_at, None);
        assert!(run.bodies.is_empty());
        assert_eq!((hero_msg, knight_msg), (1, 1));
        assert_eq!(any_msg, 2, "the enemy body is dropped silently");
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

    // ---- the spell ----

    use crate::collision::MoveState;
    use crate::defs::abilities::{AbilityId, REVIVE_HP_SHARE};
    use crate::defs::attributes::Attributes;
    use crate::defs::loadout::{Build, Loadout, Pick, Source};
    use crate::dungeon::{Map, Tile};
    use crate::run::abilities::{monster_use, try_use};
    use crate::run::tests::test_run_with;
    use crate::run::DT;

    /// The Paladin build with Revive in the secondary (CHA 16).
    pub(crate) fn revive_build() -> Build {
        let loadout = Loadout { secondary: Pick { ability: AbilityId::Revivification, source: Source::Own }, ..Loadout::start(ClassId::Paladin) };
        Build { own: vec![AbilityId::Revivification], loadout, extra: Attributes::new(0, 0, 0, 0, 0, 2), ..Build::start(ClassId::Paladin) }
    }

    /// A Paladin (hero 0, CHA 16) with Revive in the secondary, on open floor, and a hero of each class in `others`.
    fn paladin(others: &[ClassId]) -> Run {
        let mut heroes = vec![(ClassId::Paladin, revive_build())];
        heroes.extend(others.iter().map(|&c| (c, Build::start(c))));
        let mut run = test_run_with(&heroes, BossId::FireDemon);
        crate::run::ai::tests::open_floor(&mut run);
        run.monsters.retain(|m| m.is_boss);
        run
    }

    /// Hero `pi` stands `dx` px east of hero 0 and falls to a blow; its spot.
    fn fall(run: &mut Run, pi: usize, dx: f64) -> Vec2 {
        let at = run.players[0].pos() + Vec2::new(dx, 0.0);
        run.players[pi].mv = MoveState::at(at.x, at.y);
        run.players[pi].last_safe = at;
        run.hurt_player(pi, Damage::physical(1e6));
        assert!(!run.players[pi].alive && run.players[pi].fell_at.is_some());
        at
    }

    fn aim_at(run: &mut Run, at: Vec2) {
        let pos = run.players[0].pos();
        run.players[0].aim = pos.angle_to(at);
        run.players[0].aim_dist = pos.dist(at);
    }

    fn press(run: &mut Run) {
        try_use(run, 0, false, 1);
    }

    fn wind_up(run: &mut Run) {
        // The ritual counts inputs, so idle ones are sent.
        for _ in 0..(5.0 / DT).ceil() as usize + 2 {
            send(run, 0, false, false);
        }
    }

    #[test]
    fn revive_is_on_the_sheet_as_specified() {
        let run = paladin(&[]);
        let a = &run.players[0].sheet.secondary;
        assert_eq!(a.id, AbilityId::Revivification);
        assert!(run.players[0].sheet.disabled[1].is_none());
        assert!((a.cooldown - 60.0 * 10.0 / 16.0).abs() < 1e-9, "60 s at CHA 10, stepped by CHA: {}", a.cooldown);
        assert_eq!((a.windup, a.radius), (5.0, 64.0));
    }

    #[test]
    fn a_paladin_revives_a_fallen_hero() {
        let mut run = paladin(&[ClassId::Wizard]);
        let at = fall(&mut run, 1, 30.0);
        for _ in 0..60 {
            run.step();
        }
        assert_eq!(run.players[1].spectating, Some(run.players[0].id));
        aim_at(&mut run, at);
        run.events.clear();
        press(&mut run);
        assert_eq!(run.players[0].cd2, 0.0, "the cooldown starts at the end of the ritual");
        assert!(run.players[0].cast.is_some() && !run.players[1].alive, "nothing before the wind-up ends");
        assert_eq!(run.players[0].anim, Anim::Channel);
        assert_eq!(msgs(&run, "p0 begins the Revivification Ritual over p1"), 1);
        wind_up(&mut run);
        // Full, less the ticks of the inputs after the landing (`wind_up` sends two more).
        assert!((run.players[0].cd2 - run.players[0].sheet.secondary.cooldown).abs() < 3.0 * DT + 1e-9, "a finished ritual sets the full cooldown");
        assert_ne!(run.players[0].anim, Anim::Channel);
        let p = &run.players[1];
        assert!(p.alive && p.spectating.is_none() && p.fell_at.is_none());
        assert!((p.hp - p.max_hp * REVIVE_HP_SHARE).abs() < 1e-9, "{} of {}", p.hp, p.max_hp);
        assert!(p.pos().dist(at) < 1e-9, "where it fell");
        assert_eq!(run.players[0].cast, None);
        assert_eq!(msgs(&run, "p0 revived p1"), 1);
        assert!(run.events.iter().any(|(e, _)| matches!(e, Ev::Boom { k: 9, .. })));
        assert!((run.players[0].healing - p.max_hp * REVIVE_HP_SHARE).abs() < 1e-9, "the healing counts for the caster");
    }

    /// Presses Revive at `at` and asserts it was refused: no wind-up, no cooldown.
    fn refused(run: &mut Run, at: Vec2, why: &str) {
        aim_at(run, at);
        press(run);
        assert_eq!((run.players[0].cd2, run.players[0].cast), (0.0, None), "{why}");
    }

    #[test]
    fn too_far_costs_no_cooldown() {
        let mut run = paladin(&[ClassId::Wizard]);
        let at = fall(&mut run, 1, 80.0);
        refused(&mut run, at, "80 px is beyond 64");
        wind_up(&mut run);
        assert!(!run.players[1].alive);
    }

    #[test]
    fn no_one_under_the_pointer_costs_no_cooldown() {
        let mut run = paladin(&[ClassId::Wizard]);
        let at = fall(&mut run, 1, 30.0);
        refused(&mut run, at + Vec2::new(0.0, 30.0), "30 px beside the body");
        let empty = run.players[0].pos() + Vec2::new(-40.0, 0.0);
        refused(&mut run, empty, "nobody there");
        assert!(!run.players[1].alive);
    }

    #[test]
    fn the_pointer_picks_the_body() {
        let mut run = paladin(&[ClassId::Wizard, ClassId::Barbarian]);
        let near = fall(&mut run, 1, 20.0);
        let far = fall(&mut run, 2, 50.0);
        assert!(near.dist(far) > 20.0);
        aim_at(&mut run, far);
        press(&mut run);
        wind_up(&mut run);
        assert!(run.players[2].alive, "the one under the pointer");
        assert!(!run.players[1].alive, "not the nearer one");
    }

    #[test]
    fn the_target_locked_at_the_press_is_revived() {
        let mut run = paladin(&[ClassId::Wizard, ClassId::Barbarian]);
        let a = fall(&mut run, 1, 20.0);
        let b = fall(&mut run, 2, 50.0);
        aim_at(&mut run, a);
        press(&mut run);
        aim_at(&mut run, b);
        wind_up(&mut run);
        assert!(run.players[1].alive, "the body pressed on");
        assert!(!run.players[2].alive, "the pointer moved on, the lock did not");
    }

    #[test]
    fn a_body_out_of_its_window_a_chasm_fall_and_a_hero_who_left_are_not_revived() {
        let mut run = paladin(&[ClassId::Wizard, ClassId::Barbarian, ClassId::ElvenRanger]);
        let late = fall(&mut run, 1, 20.0);
        run.players[1].fell_at = Some(run.time - REVIVE_WINDOW - 1.0);
        refused(&mut run, late, "after the window");
        let chasm = run.players[0].pos() + Vec2::new(30.0, 0.0);
        run.players[2].mv = MoveState::at(chasm.x, chasm.y);
        run.kill_player(2, Sink::Fall);
        assert!(!run.players[2].alive);
        refused(&mut run, chasm, "a chasm leaves no body");
        let gone = fall(&mut run, 3, 40.0);
        let conn = run.players[3].conn;
        run.handle(RunCmd::Leave { conn });
        refused(&mut run, gone, "a hero who left");
    }

    #[test]
    fn a_lost_target_during_the_wind_up_costs_no_cooldown() {
        let mut run = paladin(&[ClassId::Wizard]);
        let at = fall(&mut run, 1, 30.0);
        aim_at(&mut run, at);
        press(&mut run);
        run.players[1].fell_at = None; // its time ran out, or another Paladin got there first
        wind_up(&mut run);
        assert!(!run.players[1].alive);
        assert!(run.players[0].cd2 == 0.0 && run.players[0].cast.is_none());
    }

    #[test]
    fn a_hero_who_died_in_lava_comes_back_on_safe_ground() {
        let mut run = paladin(&[ClassId::Wizard]);
        let at = fall(&mut run, 1, 30.0);
        let (tx, ty) = Map::tile_of(at);
        run.layout.map.set(tx, ty, Tile::Lava);
        let safe = Map::center_of(tx - 1, ty);
        run.players[1].last_safe = safe;
        aim_at(&mut run, at);
        press(&mut run);
        wind_up(&mut run);
        assert!(run.players[1].alive);
        assert_eq!(run.players[1].pos(), safe);
    }

    #[test]
    fn the_wind_up_is_lost_when_pushed() {
        let mut run = paladin(&[ClassId::Wizard]);
        let at = fall(&mut run, 1, 30.0);
        aim_at(&mut run, at);
        press(&mut run);
        run.players[0].mv.knock_vx = 60.0;
        run.step(); // the push breaks it per step; no input is needed
        assert!(!run.players[1].alive);
        assert_eq!(run.players[0].cast, None);
        assert_half(&run);
    }

    // ---- the ritual ----

    /// The caster's cooldown is half of the full one (a broken ritual).
    fn assert_half(run: &Run) {
        let full = run.players[0].sheet.secondary.cooldown;
        // The input that broke it still ticks the cooldown once.
        assert!((run.players[0].cd2 - full * 0.5).abs() <= 0.1, "{} of {full}", run.players[0].cd2);
    }

    /// One tick with one input of hero 0 (its aim stays where it is).
    fn send(run: &mut Run, mx: i8, primary: bool, secondary: bool) {
        let p = &run.players[0];
        let seq = p.ack + 1;
        let msg = crate::protocol::InputMsg { seq, mx, aim: p.aim as f32, aim_dist: p.aim_dist as f32, primary: primary.then_some(9), secondary: secondary.then_some(9), ..Default::default() };
        run.players[0].inputs.push_back(msg);
        run.step();
    }

    /// Hero 1 lies 30 px away and hero 0 has started the ritual over it, a few ticks in.
    fn ritual() -> (Run, Vec2) {
        let mut run = paladin(&[ClassId::Wizard]);
        let at = fall(&mut run, 1, 30.0);
        aim_at(&mut run, at);
        send(&mut run, 0, false, true);
        assert!(run.players[0].cast.is_some(), "the ritual runs");
        for _ in 0..5 {
            send(&mut run, 0, false, false);
        }
        assert!(run.players[0].cast.is_some() && run.players[0].cd2 == 0.0);
        (run, at)
    }

    fn broken(run: &Run) {
        assert_eq!(run.players[0].cast, None);
        assert!(!run.players[1].alive, "nobody was revived");
        assert_half(run);
        assert_eq!(msgs(run, "The ritual over p1 was broken"), 1);
        assert_ne!(run.players[0].anim, Anim::Channel);
    }

    #[test]
    fn a_movement_input_breaks_the_ritual() {
        let (mut run, _) = ritual();
        run.events.clear();
        send(&mut run, 1, false, false);
        broken(&run);
        wind_up(&mut run);
        assert!(!run.players[1].alive);
    }

    #[test]
    fn a_second_secondary_press_breaks_the_ritual() {
        let (mut run, _) = ritual();
        run.events.clear();
        send(&mut run, 0, false, true);
        broken(&run);
    }

    #[test]
    fn a_primary_press_is_ignored_during_the_ritual() {
        let (mut run, _) = ritual();
        send(&mut run, 0, true, false);
        assert!(run.players[0].cast.is_some());
        assert_eq!(run.players[0].cd1, 0.0, "no attack");
    }

    #[test]
    fn sleep_breaks_the_ritual() {
        let (mut run, _) = ritual();
        run.events.clear();
        assert!(run.apply_effect(Creature::Player(0), EffectKind::Sleep, Some(4.0)));
        run.step();
        broken(&run);
    }

    #[test]
    fn charm_breaks_the_ritual() {
        let (mut run, _) = ritual();
        run.events.clear();
        let id = run.players[1].id;
        let src = Some((id, run.players[1].pos()));
        assert!(run.apply(Creature::Player(0), Apply { power: None, magical: true, source: src, ..Apply::plain(EffectKind::Charmed, Some(5.0)) }));
        run.step();
        broken(&run);
    }

    #[test]
    fn damage_alone_does_not_break_the_ritual() {
        let (mut run, at) = ritual();
        run.hurt_player(0, Damage::physical(1.0));
        run.step();
        assert!(run.players[0].cast.is_some());
        for _ in 0..(5.0 / DT).ceil() as usize {
            send(&mut run, 0, false, false);
        }
        assert!(run.players[1].alive);
        assert!(run.players[1].pos().dist(at) < 1e-9);
    }

    /// Queues `n` idle inputs of hero 0 at once and steps until the queue is empty (an input catch-up: two per step).
    fn burst(run: &mut Run, n: usize) {
        let (ack, aim, aim_dist) = (run.players[0].ack, run.players[0].aim as f32, run.players[0].aim_dist as f32);
        for k in 1..=n as u32 {
            let msg = crate::protocol::InputMsg { seq: ack + k, aim, aim_dist, ..Default::default() };
            run.players[0].inputs.push_back(msg);
        }
        for _ in 0..4 * n {
            if run.players[0].inputs.is_empty() {
                break;
            }
            run.players[0].input_budget = 1000; // banked by silent ticks: the catch-up spends it
            run.step();
        }
        assert!(run.players[0].inputs.is_empty());
    }

    #[test]
    fn the_ritual_counts_inputs_not_steps() {
        let n = (5.0 / DT).ceil() as usize;
        let mut run = paladin(&[ClassId::Wizard]);
        let at = fall(&mut run, 1, 30.0);
        aim_at(&mut run, at);
        send(&mut run, 0, false, true);
        assert!(run.players[0].cast.is_some());
        burst(&mut run, n - 1);
        assert!(!run.players[1].alive && run.players[0].cast.is_some(), "one input short");
        burst(&mut run, 1);
        assert!(run.players[1].alive, "lands on the n-th input, however the steps fell");
        // A move on the input right after the landing breaks nothing.
        run.events.clear();
        send(&mut run, 1, false, false);
        assert_eq!(msgs(&run, "The ritual over p1 was broken"), 0);
        assert!(run.players[1].alive);
    }

    #[test]
    fn the_bodys_clock_waits_during_the_ritual() {
        let (mut run, _) = ritual();
        let at = run.players[1].fell_at.unwrap();
        let before = left(&run, at);
        for _ in 0..(3.0 / DT).ceil() as usize {
            send(&mut run, 0, false, false);
        }
        let at = run.players[1].fell_at.unwrap();
        assert!((left(&run, at) - before).abs() < 1e-9, "{} then {}", before, left(&run, at));
    }

    #[test]
    fn a_caster_out_of_reach_at_the_end_revives_no_one_and_pays_nothing() {
        let (mut run, _) = ritual();
        let far = run.players[0].pos() + Vec2::new(0.0, 200.0);
        run.players[0].mv = MoveState::at(far.x, far.y);
        wind_up(&mut run);
        assert!(!run.players[1].alive);
        assert_eq!((run.players[0].cd2, run.players[0].cast), (0.0, None));
    }

    #[test]
    fn a_body_index_shifting_during_the_ritual_does_not_matter() {
        let mut run = paladin(&[]);
        let first = orc(&mut run);
        let second = run.spawn_enemy(EnemyType::OrcWarrior, run.players[0].pos() + Vec2::new(-30.0, 0.0), None);
        let (fid, sid) = (run.monsters[first].id, second);
        for id in [fid, sid] {
            run.monsters.iter_mut().find(|m| m.id == id).unwrap().side = Side::Friendly;
        }
        for id in [fid, sid] {
            let mi = run.monster_idx(id).unwrap();
            run.hurt_monster(mi, Damage::physical(1e6), false, None);
        }
        run.step();
        assert_eq!(run.bodies.len(), 2);
        let at = run.bodies.iter().find(|b| b.id == sid).unwrap().pos;
        aim_at(&mut run, at);
        send(&mut run, 0, false, true);
        assert!(run.players[0].cast.is_some());
        let first = run.bodies.iter().position(|b| b.id == fid).unwrap();
        run.bodies.remove(first); // its window ran out: the other body's index shifts
        wind_up(&mut run);
        assert!(run.monster_idx(sid).is_some(), "the locked one came back");
        assert!(run.bodies.is_empty());
    }

    #[test]
    fn a_summoned_body_is_revivable_only_while_its_ranger_lives_with_no_wolf() {
        let mut run = paladin(&[ClassId::ElvenRanger]);
        let wolf = crate::run::wolf::spawn_wolf(&mut run, 1);
        let wi = run.monster_idx(wolf).unwrap();
        let at = run.players[0].pos() + Vec2::new(30.0, 0.0);
        run.monsters[wi].pos = at;
        run.hurt_monster(wi, Damage::physical(1e6), false, None);
        run.step();
        assert_eq!(run.bodies.len(), 1);
        let caster = Creature::Player(0);
        assert!(super::target(&run, caster, at, 64.0).is_ok());
        run.hurt_player(1, Damage::physical(1e6)); // the ranger falls: no sweep yet
        run.players[1].fell_at = None; // and its own body is gone, so only the wolf's could be picked
        assert_eq!(super::target(&run, caster, at, 64.0), Err(Refusal::NoOne));
    }

    #[test]
    fn a_revived_creature_starts_afresh() {
        let (mut run, _) = ritual();
        run.players[1].history.push_back(Vec2::ZERO);
        bring_back(&mut run, Creature::Player(0), Fallen::Hero(1));
        assert!(run.players[1].alive && run.players[1].history.is_empty(), "the old positions are gone");
        assert_eq!(run.players[1].anim, Anim::Idle);
    }

    #[test]
    fn a_hero_revived_after_a_drain_plays_with_its_fresh_sheet() {
        let mut run = paladin(&[ClassId::Wizard]);
        let fresh = (run.players[1].sheet.attrs, run.players[1].max_hp, run.players[1].sheet.speed);
        for k in [EffectKind::Weakened, EffectKind::Clumsy, EffectKind::Frail] {
            assert!(run.apply(Creature::Player(1), Apply { power: None, ..Apply::plain(k, Some(30.0)) }));
        }
        assert_ne!(run.players[1].sheet.attrs, fresh.0, "the drain shows in the sheet");
        run.hurt_player(1, Damage::physical(1e6));
        run.step();
        bring_back(&mut run, Creature::Player(0), Fallen::Hero(1));
        let p = &run.players[1];
        assert_eq!((p.sheet.attrs, p.max_hp, p.sheet.speed), fresh);
    }

    #[test]
    fn a_monster_with_revive_revives_its_own_side() {
        let mut run = paladin(&[ClassId::Wizard]);
        let caster = orc(&mut run);
        let mi = {
            let m = &mut run.monsters[caster];
            m.kit = crate::sheet::monster_kit(&[AbilityId::Revivification], &m.attrs, &[], crate::sheet::Body { radius: m.radius }, &[]);
            m.dormant = true;
            caster
        };
        let cpos = run.monsters[mi].pos;
        let hero_body = {
            let at = cpos + Vec2::new(20.0, 0.0);
            run.players[1].mv = MoveState::at(at.x, at.y);
            run.hurt_player(1, Damage::physical(1e6));
            at
        };
        let other = run.spawn_enemy(EnemyType::OrcWarrior, cpos + Vec2::new(0.0, 30.0), None);
        let oi = run.monster_idx(other).unwrap();
        run.hurt_monster(oi, Damage::physical(1e6), false, None);
        run.step();
        assert_eq!(run.bodies.len(), 1);
        let mi = run.monster_idx(run.monsters.iter().find(|m| m.kit.get(AbilityId::Revivification).is_some()).unwrap().id).unwrap();
        assert!(!monster_use(&mut run, mi, AbilityId::Revivification, hero_body), "a fallen hero is not of its side");
        assert!(run.monsters[mi].cds.ready(AbilityId::Revivification), "a refusal costs nothing");
        assert!(!run.players[1].alive);
        assert!(monster_use(&mut run, mi, AbilityId::Revivification, cpos + Vec2::new(0.0, 30.0)));
        let oi = run.monster_idx(other).expect("back among the living");
        let o = &run.monsters[oi];
        assert!(o.alive && o.fell_at.is_none() && run.bodies.is_empty());
        assert!((o.hp - o.max_hp * REVIVE_HP_SHARE).abs() < 1e-9);
        assert!(!run.monsters[mi].cds.ready(AbilityId::Revivification));
    }

    #[test]
    fn a_revived_wolf_goes_back_to_its_ranger() {
        let mut run = paladin(&[ClassId::ElvenRanger]);
        let wolf = crate::run::wolf::spawn_wolf(&mut run, 1);
        let wi = run.monster_idx(wolf).unwrap();
        let at = run.players[0].pos() + Vec2::new(30.0, 0.0);
        run.monsters[wi].pos = at;
        run.hurt_monster(wi, Damage::physical(1e6), false, None);
        run.step();
        assert_eq!(run.bodies.len(), 1);
        assert!(run.players[1].wolf.is_none() && run.players[1].cd2 > 0.0, "the dead-wolf wait");
        aim_at(&mut run, at);
        press(&mut run);
        wind_up(&mut run);
        let wi = run.monster_idx(wolf).expect("the wolf is back");
        assert!(run.monsters[wi].alive);
        assert_eq!(run.players[1].wolf, Some(wolf));
        assert_eq!(run.players[1].cd2, 0.0, "the wait ends");
        assert_eq!(msgs(&run, "p0 revived the Dire Wolf"), 1);
        run.step();
        let wi = run.monster_idx(wolf).unwrap();
        assert_eq!(run.monsters[wi].companion.as_ref().unwrap().leader, run.players[1].id);
    }

    /// The ranger (hero 1) has a wolf body at 30 px from the Paladin.
    fn wolf_body() -> (Run, Vec2) {
        let mut run = paladin(&[ClassId::ElvenRanger]);
        let wolf = crate::run::wolf::spawn_wolf(&mut run, 1);
        let wi = run.monster_idx(wolf).unwrap();
        let at = run.players[0].pos() + Vec2::new(30.0, 0.0);
        run.monsters[wi].pos = at;
        run.hurt_monster(wi, Damage::physical(1e6), false, None);
        run.step();
        assert_eq!(run.bodies.len(), 1);
        (run, at)
    }

    #[test]
    fn a_wolf_is_not_revived_after_its_ranger_fell_or_summoned_again() {
        for falls in [true, false] {
            let (mut run, at) = wolf_body();
            if falls {
                fall(&mut run, 1, -200.0); // its own body lies far from the wolf's
            } else {
                run.players[1].cd2 = 0.0;
                crate::run::wolf::use_ability(&mut run, 1);
            }
            run.step();
            refused(&mut run, at, if falls { "its ranger fell" } else { "its ranger summoned again" });
        }
    }

    /// A knight recruited by hero 1 (the Wizard), as `knight` does for hero 0.
    fn knight_of_hero_1(run: &mut Run) -> usize {
        let ki = knight(run);
        let hero = run.players[1].id;
        let c = run.monsters[ki].companion.as_mut().unwrap();
        c.leader = hero;
        c.recruiter = hero;
        ki
    }

    /// Hero 0's whole ritual over the body at `at`.
    fn revive_body(run: &mut Run, at: Vec2) {
        aim_at(run, at);
        press(run);
        wind_up(run);
    }

    #[test]
    fn a_revived_knight_follows_a_living_hero() {
        let mut run = paladin(&[ClassId::Wizard]);
        let ki = knight_of_hero_1(&mut run);
        let (kid, wid) = (run.monsters[ki].id, run.players[1].id);
        let at = run.players[0].pos() + Vec2::new(30.0, 0.0);
        run.monsters[ki].pos = at;
        run.hurt_monster(ki, Damage::physical(1e6), false, None);
        run.hurt_player(1, Damage::physical(1e6));
        run.step();
        assert_eq!(run.bodies.len(), 1);
        revive_body(&mut run, at);
        let ki = run.monster_idx(kid).expect("the knight is back");
        let m = &run.monsters[ki];
        assert!(m.alive && m.side == Side::Friendly);
        let c = m.companion.as_ref().expect("its record is kept");
        assert_eq!(c.leader, run.players[0].id, "its recruiter lies fallen, so the Paladin leads it");
        assert_ne!(c.leader, wid);
        assert!(run.players[run.player_idx(c.leader).unwrap()].alive);
    }

    #[test]
    fn a_revived_recruiter_leads_again() {
        let mut run = paladin(&[ClassId::Wizard]);
        let ki = knight_of_hero_1(&mut run);
        let kid = run.monsters[ki].id;
        let at = fall(&mut run, 1, 30.0);
        run.step();
        let k = run.monster_idx(kid).unwrap();
        assert_eq!(run.monsters[k].companion.as_ref().unwrap().leader, run.players[0].id, "the Paladin took over");
        revive_body(&mut run, at);
        assert!(run.players[1].alive);
        let k = run.monster_idx(kid).unwrap();
        assert_eq!(run.monsters[k].companion.as_ref().unwrap().leader, run.players[1].id);
    }

    // ---- the snapshot ----

    /// What hero 0 is sent now, decoded off the wire: the snapshot as a JSON array.
    fn sent(run: &mut Run) -> serde_json::Value {
        let (chan, mut rx) = tokio::sync::mpsc::unbounded_channel();
        run.players[0].tx = Some(chan);
        crate::run::visibility::send_snapshots(run);
        let axum::extract::ws::Message::Binary(bytes) = rx.try_recv().unwrap() else { panic!() };
        rmp_serde::from_slice(&bytes).unwrap()
    }

    /// `(flags, extra)` of entity `id` in the snapshot, `None` when it is not sent.
    fn entry(s: &serde_json::Value, id: u32) -> Option<(u64, u64)> {
        s[2].as_array().unwrap().iter().find(|e| e[0] == id as u64).map(|e| (e[8].as_u64().unwrap(), e[9].as_u64().unwrap()))
    }

    const DEAD: u64 = crate::defs::kinds::flags::DEAD as u64;

    #[test]
    fn a_fallen_hero_is_sent_with_its_seconds_left() {
        let mut run = paladin(&[ClassId::Wizard]);
        fall(&mut run, 1, 30.0);
        let id = run.players[1].id;
        for _ in 0..120 {
            run.step();
        }
        let (flags, extra) = entry(&sent(&mut run), id).unwrap();
        let at = run.players[1].fell_at.unwrap();
        assert_ne!(flags & DEAD, 0);
        assert_eq!(extra >> 16, 0, "no ritual");
        assert!((extra as f64 - left(&run, at) * 1000.0).abs() < 20.0 && extra > 42000, "{extra}");
        run.players[1].fell_at = None;
        assert_eq!(entry(&sent(&mut run), id).unwrap().1, 0, "no body: 0");
    }

    #[test]
    fn a_fallen_companion_is_sent_and_an_enemy_body_is_not() {
        let mut run = paladin(&[ClassId::Wizard]);
        let ki = knight(&mut run);
        let (kid, at) = (run.monsters[ki].id, run.monsters[ki].pos);
        let oi = orc(&mut run);
        let oid = run.monsters[oi].id;
        run.hurt_monster(ki, Damage::physical(1e6), false, None);
        run.hurt_monster(oi, Damage::physical(1e6), false, None);
        run.step();
        assert_eq!(run.bodies.len(), 2);
        let s = sent(&mut run);
        let (flags, extra) = entry(&s, kid).expect("the knight's body is sent");
        assert_ne!(flags & DEAD, 0);
        assert!(extra > 44000, "{extra}");
        assert_eq!(entry(&s, oid), None, "an enemy body is not");
        // Out of sight it is still sent.
        let far = run.players[0].pos() + Vec2::new(0.0, 900.0);
        let bi = run.bodies.iter().position(|b| b.id == kid).unwrap();
        run.bodies[bi].pos = far;
        assert!(at.dist(far) > 800.0 && entry(&sent(&mut run), kid).is_some());
    }

    #[test]
    fn a_ritual_over_a_body_is_sent_with_the_high_bits_and_the_window_waits() {
        let (mut run, _) = ritual();
        let id = run.players[1].id;
        let before = entry(&sent(&mut run), id).unwrap().1;
        for _ in 0..60 {
            send(&mut run, 0, false, false);
        }
        let s = sent(&mut run);
        let extra = entry(&s, id).unwrap().1;
        assert_eq!(extra & 0xffff, before & 0xffff, "the window is frozen");
        let ritual_ms = (extra >> 16) as f64;
        assert!((ritual_ms - run.players[0].cast.unwrap().1 * 1000.0).abs() < 20.0 && ritual_ms > 3000.0, "{ritual_ms}");
        let mine = s[3][24].as_f64().unwrap();
        assert!((mine - run.players[0].cast.unwrap().1).abs() < 0.01 && mine > 3.0, "{mine}");
        wind_up(&mut run);
        assert_eq!(sent(&mut run)[3][24].as_f64().unwrap(), 0.0, "no ritual after the end");
    }

    #[test]
    fn run_start_says_who_revives() {
        let run = paladin(&[ClassId::Wizard]);
        let crate::protocol::ServerMsg::RunStarted(info) = run.start_info(&run.players[0]) else { panic!() };
        assert_eq!(info.players.iter().map(|p| p.revives).collect::<Vec<_>>(), [true, false]);
    }
}
