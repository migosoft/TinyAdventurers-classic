//! A boss fight in a sealable arena. Any level can include one.

use crate::defs::bosses as boss_defs;
use crate::defs::enemies::BaseAi;
use crate::defs::kinds::Anim;
use crate::defs::classes::PLAYER_RADIUS;
use crate::dungeon::{Map, Mover, Rect, Tile, TILE};
use crate::math::Vec2;
use crate::protocol::{BossBar, BossId, Ev};
use crate::run::bosses::{self, BossBehaviour};
use crate::run::entities::*;
use crate::run::targets::Side;
use crate::run::{Run, END_DELAY};
use std::collections::VecDeque;

pub struct BossEncounter {
    pub boss_id: BossId,
    /// Entity id of the boss monster (0 until spawned).
    pub boss_ent: u32,
    /// Taken out while it ticks, like before.
    pub behaviour: Option<Box<dyn BossBehaviour>>,
    pub awake: bool,
    /// The hall: entering wakes the boss, all heroes inside seals the door.
    pub arena: Rect,
    pub door: Vec<(i32, i32)>,
    pub door_closed: bool,
}

impl BossEncounter {
    pub fn new(boss_id: BossId, arena: Rect, door: Vec<(i32, i32)>) -> Self {
        BossEncounter { boss_id, boss_ent: 0, behaviour: None, awake: false, arena, door, door_closed: false }
    }
}

fn enc(run: &Run) -> &BossEncounter {
    run.level.boss().expect("level has a boss encounter")
}
fn enc_mut(run: &mut Run) -> &mut BossEncounter {
    run.level.boss_mut().expect("level has a boss encounter")
}

/// Spawns the sleeping boss in the arena centre, then its extras.
pub fn spawn(run: &mut Run) {
    let boss_id = enc(run).boss_id;
    let d = boss_defs::def(boss_id);
    let prof = boss_defs::profile(boss_id);
    let pos = enc(run).arena.center_px();
    let stats = crate::sheet::boss_stats(boss_id);
    let id = run.alloc_id();
    let hp = stats.max_hp;
    let base = crate::sheet::MonsterBase { sources: stats.sources, max_hp: hp, speed: stats.speed, kit: crate::sheet::KitSource::Boss(boss_id) };
    run.monsters.push(Monster {
        id,
        res: prof.res,
        traits: prof.traits,
        invis_cd: 0.0,
        announced: None,
        races: boss_defs::races(boss_id),
        etype: None,
        kind: d.kind,
        pos,
        hp,
        max_hp: hp,
        speed: stats.speed,
        base,
        radius: d.radius,
        sight: prof.sight,
        alive: true,
        aim: std::f64::consts::FRAC_PI_2,
        gaze: 0.0,
        turn: prof.turn,
        face_to: None,
        look_to: None,
        aim_dist: 0.0,
        anim: Anim::Idle,
        anim_start: 0.0,
        hurt_t: 0.0,
        hurt_dir: None,
        kit: crate::sheet::kit_for(base.kit, &stats.attrs, &[]),
        cds: Default::default(),
        slam: None,
        channel: None,
        dash: None,
        dodge: None,
        wolf_bit: 0.0,
        ai: Ai::new(pos),
        base_ai: BaseAi::Melee, // the boss's script never reads it
        wanders: true,
        owner: None,
        history: VecDeque::with_capacity(HISTORY_LEN),
        is_boss: true,
        dormant: true,
        hiding: false,
        mover: Mover::of_creature(prof.traits, matches!(boss_id, BossId::FireDemon | BossId::IceDemon)),
        water_t: 0.0,
        airborne: false,
        knock: Vec2::ZERO,
        sinking: None,
        burn_t: crate::dungeon::LAVA_TICK,
        last_safe: pos,
        last_hit_by: None,
        effects: Default::default(),
        effect_res: prof.effect_res,
        sources: stats.sources,
        attrs: stats.attrs,
        weight: stats.weight,
        companion: None,
        side: Side::Hostile,
        grudge: Default::default(),
        wild: None,
        charm: None,
        fell_at: None,
    });
    crate::run::rules_log::spawned(run, id, d.kind);
    enc_mut(run).boss_ent = id;
    let mut behaviour = bosses::create(boss_id);
    behaviour.spawn_extras(run, pos);
    enc_mut(run).behaviour = Some(behaviour);
}

pub fn tick(run: &mut Run, dt: f64) {
    // Frozen or charmed (it then fights as the party's companion, `Run::step`): the pattern waits as it is.
    let held = run.monsters.iter().any(|m| m.id == enc(run).boss_ent && (m.effects.no_act() || crate::run::charm::is_on(m)));
    if enc(run).awake && !held {
        if let Some(mut b) = enc_mut(run).behaviour.take() {
            // The boss dodges by the same rule as any monster, unless its script is mid-action; the script's
            // timers wait out the dodge (a fraction of a second).
            if let Some(bi) = bosses::boss_idx(run) {
                run.monsters[bi].ai.acting = b.acting();
                crate::run::facing::track_boss(run, bi);
                crate::run::facing::notice_shots(run, bi);
            }
            let dodged = bosses::boss_idx(run).is_some_and(|bi| crate::run::dodge::tick(run, bi, dt, b.busy()));
            if !dodged {
                b.tick(run, dt);
            }
            enc_mut(run).behaviour = Some(b);
        }
    } else if held {
        if let Some(bi) = bosses::boss_idx(run) {
            run.monsters[bi].dodge = None;
            run.monsters[bi].ai.acting = false; // charmed or frozen mid-action: it reacts as any monster
        }
    }
}

/// Wake on entry, seal the door once every living hero is inside.
pub fn check_arena(run: &mut Run) {
    let hall = enc(run).arena;
    let alive: Vec<Vec2> = run.players.iter().filter(|p| p.alive).map(|p| p.pos()).collect();
    if !enc(run).awake && alive.iter().any(|p| hall.contains(*p)) {
        enc_mut(run).awake = true;
        // Mimics elsewhere keep their disguise (they are hiding, not dormant).
        for m in run.monsters.iter_mut() {
            m.dormant = false;
        }
        let text = match enc(run).boss_id {
            BossId::FireDemon => "Kharzul, Lord of Cinders, awakens!",
            BossId::IceDemon => "Ysskar, Lord of Rime, awakens!",
            BossId::Lich => "The lich rises - slay its disciples!",
            BossId::Dragon => "The dragon awakens!",
        };
        run.event(Ev::Msg { text: text.into() }, None);
    }
    if enc(run).awake && !enc(run).door_closed && !alive.is_empty() && alive.iter().all(|p| hall.contains(*p)) {
        enc_mut(run).door_closed = true;
        for (x, y) in enc(run).door.clone() {
            run.set_tile(x, y, Tile::DoorClosed);
        }
    }
}

/// The spot nearest `at` where a figure of `radius` and `mover` fits: `at` itself, else the tile centres
/// of `area` by distance to `at` (ties by row, then column). Clear of blocking tiles (the box of
/// `collision::move_box`), solid objects, living heroes and living monsters.
pub(crate) fn free_spot(run: &Run, at: Vec2, radius: f64, mover: Mover, area: Rect) -> Vec2 {
    let solids = run.solids(None);
    let free = |p: Vec2| {
        let (x0, x1) = (((p.x - radius) / TILE).floor() as i32, ((p.x + radius - 0.001) / TILE).floor() as i32);
        let (y0, y1) = (((p.y - radius) / TILE).floor() as i32, ((p.y + radius - 0.001) / TILE).floor() as i32);
        (y0..=y1).all(|y| (x0..=x1).all(|x| !run.layout.map.blocks(x, y, mover)))
            && !solids.iter().any(|s| (p.x - s.x).abs() < s.half + radius && (p.y - s.y).abs() < s.half + radius)
            && !run.players.iter().any(|q| q.alive && q.pos().dist(p) < radius + PLAYER_RADIUS)
            && !run.monsters.iter().any(|m| m.alive && m.pos.dist(p) < radius + m.radius)
    };
    let mut tiles: Vec<Vec2> = (area.y..area.y + area.h).flat_map(|y| (area.x..area.x + area.w).map(move |x| Map::center_of(x, y))).collect();
    tiles.sort_by(|a, b| a.dist(at).total_cmp(&b.dist(at))); // stable: row, then column among equals
    std::iter::once(at).chain(tiles).find(|&p| free(p)).unwrap_or(at) // shortcut: a hall without any free spot falls back to the spot itself; search beyond the hall if that ever happens
}

/// Immunity and wake-on-hit; false = the hit is refused.
pub fn on_hurt(run: &mut Run, mi: usize) -> bool {
    let immune = enc(run).behaviour.as_ref().map_or(false, |b| !b.can_be_damaged(run));
    if immune {
        let pos = run.monsters[mi].pos;
        run.event(Ev::Immune { x: pos.x as f32, y: pos.y as f32 }, Some(pos));
        return false;
    }
    enc_mut(run).awake = true;
    run.monsters[mi].dormant = false;
    true
}

/// Killing the boss wins the run.
pub fn on_killed(run: &mut Run, id: u32) {
    if id == enc(run).boss_ent && run.ended.is_none() {
        run.ended = Some((true, run.time + END_DELAY));
        run.event(Ev::Msg { text: "The boss is defeated!".into() }, None);
    }
}

/// The boss while it lives, else the arena centre.
pub fn debug_target(run: &Run) -> Vec2 {
    let e = enc(run);
    run.monsters.iter().find(|m| m.id == e.boss_ent && m.alive).map_or_else(|| e.arena.center_px(), |m| m.pos)
}

pub fn bar(run: &Run) -> Option<BossBar> {
    let e = enc(run);
    if !e.awake {
        return None;
    }
    let immune = e.behaviour.as_ref().map_or(false, |b| !b.can_be_damaged(run));
    let (hp, max) = run.monsters.iter().find(|m| m.id == e.boss_ent).map_or((0.0, 1.0), |m| (m.hp, m.max_hp));
    Some(BossBar { kind: e.boss_id, hp: hp as f32, max_hp: max as f32, immune })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::collision::MoveState;
    use crate::defs::loadout::Build;
    use crate::defs::kinds::EntityKind;
    use crate::protocol::ClassId;
    use crate::run::objects::{Barrel, ObjState};
    use crate::run::tests::test_run_with;

    const R: f64 = 17.0;

    /// An empty hall with one Paladin, standing at the hall's corner.
    fn hall() -> (Run, Rect) {
        let mut run = test_run_with(&[(ClassId::Paladin, Build::start(ClassId::Paladin))], BossId::FireDemon);
        run.monsters.clear();
        let arena = run.level.boss().unwrap().arena;
        let corner = Vec2::new((arena.x as f64 + 1.5) * TILE, (arena.y as f64 + 1.5) * TILE);
        run.players[0].mv = MoveState::at(corner.x, corner.y);
        (run, arena)
    }

    fn box_clear(run: &Run, p: Vec2) -> bool {
        let (x0, x1) = (((p.x - R) / TILE).floor() as i32, ((p.x + R - 0.001) / TILE).floor() as i32);
        let (y0, y1) = (((p.y - R) / TILE).floor() as i32, ((p.y + R - 0.001) / TILE).floor() as i32);
        (y0..=y1).all(|y| (x0..=x1).all(|x| !run.layout.map.blocks(x, y, Mover::Enemy)))
    }

    #[test]
    fn free_spot_keeps_a_free_spot() {
        let (run, arena) = hall();
        let c = arena.center_px();
        assert_eq!(free_spot(&run, c, R, Mover::Enemy, arena), c);
    }

    #[test]
    fn free_spot_steps_off_a_hero() {
        let (mut run, arena) = hall();
        let c = arena.center_px();
        run.players[0].mv = MoveState::at(c.x, c.y);
        let p = free_spot(&run, c, R, Mover::Enemy, arena);
        assert_ne!(p, c);
        assert!(p.dist(c) >= R + PLAYER_RADIUS);
        assert!(box_clear(&run, p));
        assert_eq!(run.players[0].pos(), c);
    }

    #[test]
    fn free_spot_avoids_walls_and_solids() {
        let (mut run, arena) = hall();
        let c = arena.center_px();
        run.spawn_object(EntityKind::Barrel, c, ObjState::Barrel(Barrel::new()));
        let p = free_spot(&run, c, R, Mover::Enemy, arena);
        let half = run.solids(None)[0].half;
        assert!((p.x - c.x).abs() >= half + R || (p.y - c.y).abs() >= half + R);
        assert!(box_clear(&run, p));
    }
}
