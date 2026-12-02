//! Enemy AI: perception (sight radius + line of sight), chase/attack,
//! search last known position, return home, and A* pathfinding.

use super::ai_shapes::{reach_of, worth_using};
use super::targets;
use super::abilities::{announce_cast, monster_use, tick_monster_slam};
use super::effects::Creature;
use super::entities::{AiState, Glance, Target, Windup};
use super::Run;
use crate::collision::{line_of_sight, move_box, terrain_line, walk_line};
use crate::defs::attributes::Attr;
use crate::defs::smarts::Smart;
use crate::defs::classes::PLAYER_RADIUS;
use crate::defs::abilities::{self as ab, Shape};
use crate::defs::enemies::{self, BaseAi, EnemyType};
use crate::defs::kinds::Anim;
use crate::dungeon::{Map, Mover, TILE};
use crate::math::Vec2;
use crate::defs::effects::EffectKind;
use crate::defs::races::Sight;
use rand::RngExt;
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap, HashSet};

/// Nearest living hero the monster can see right now, among those a creature of `side` fights (a hero an
/// enemy's Charm turned is no foe of the enemies).
pub fn find_visible_hero(run: &Run, from: Vec2, sight: Sight, dir: f64, side: targets::Side) -> Option<usize> {
    run.players
        .iter()
        .enumerate()
        .filter(|(i, p)| targets::foes(side, p.side) && p.alive && !run.under(Creature::Player(*i)) && !p.effects.has(EffectKind::Invisible))
        .filter(|(_, p)| super::perception::sees(run, sight, from, dir, p.pos()))
        .map(|(i, p)| (i, p.pos().dist(from)))
        .min_by(|a, b| a.1.total_cmp(&b.1))
        .map(|(i, _)| i)
}

/// Nearest living creature that monster `mi` fights (`targets::fights`: the heroes and their allies for an
/// enemy, plus its grudges) and can see right now; a hero wins a tie.
pub fn find_visible_foe(run: &Run, mi: usize) -> Option<Creature> {
    let (from, sight, dir) = (run.monsters[mi].pos, run.monsters[mi].sight_now(), run.monsters[mi].gaze_dir());
    let me = targets::stance(run, Creature::Monster(mi));
    let heroes = (0..run.players.len()).filter(|&i| run.players[i].alive).map(Creature::Player);
    let others = (0..run.monsters.len()).filter(|&i| run.monsters[i].alive && run.monsters[i].sinking.is_none()).map(Creature::Monster);
    heroes
        .chain(others)
        .filter(|&c| targets::fights(&me, &targets::stance(run, c)) && !run.under(c) && !run.has_effect(c, EffectKind::Invisible))
        .map(|c| (c, run.creature_pos(c)))
        .filter(|&(_, p)| super::perception::sees(run, sight, from, dir, p))
        .map(|(c, p)| (c, p.dist(from)))
        .min_by(|a, b| a.1.total_cmp(&b.1))
        .map(|(c, _)| c)
}

pub(crate) fn set_anim(run: &mut Run, mi: usize, a: Anim) {
    let m = &mut run.monsters[mi];
    if m.anim != a {
        m.anim = a;
        m.anim_start = run.time;
    }
}

/// A monster on ground it cannot walk (blown into lava): it walks straight
/// to the nearest tile it can, ignoring heroes until it is out.
pub fn escape_terrain(run: &mut Run, mi: usize, dt: f64) {
    let (pos, mover, speed) = (run.monsters[mi].pos, run.monsters[mi].mover, run.monsters[mi].speed * run.monsters[mi].effects.speed_mul() * run.monsters[mi].water_mul(&run.layout.map));
    if speed <= 0.0 {
        return;
    }
    let (tx, ty) = Map::tile_of(pos);
    let mut best: Option<(f64, Vec2)> = None;
    // The nearest walkable tile within 3 tiles; none there (a wide lava field), then a wider search.
    for reach in [3, 12] {
        for dy in -reach..=reach {
            for dx in -reach..=reach {
                let c = Map::center_of(tx + dx, ty + dy);
                if !run.layout.map.blocks(tx + dx, ty + dy, mover) && best.map_or(true, |(d, _)| c.dist(pos) < d) {
                    best = Some((c.dist(pos), c));
                }
            }
        }
        if best.is_some() {
            break;
        }
    }
    if let Some((_, to)) = best {
        let solids = run.solids_for(run.monsters[mi].mover, None);
        let m = &run.monsters[mi];
        let v = (to - pos).norm() * (speed.max(20.0) * dt).min(to.dist(pos));
        // Out of the lava: the Dash mover lets it cross the blocked tiles it stands on.
        let (x, y) = move_box(&run.layout.map, pos.x, pos.y, v.x, v.y, m.radius, Mover::Dash, &solids);
        run.monsters[mi].pos = Vec2::new(x, y);
        set_anim(run, mi, Anim::Move);
    }
}

/// Where the living hero or monster `id` stands, if there is one.
pub fn living_pos(run: &Run, id: u32) -> Option<Vec2> {
    run.players.iter().find(|p| p.alive && p.id == id).map(|p| p.pos()).or_else(|| run.monsters.iter().find(|o| o.alive && o.id == id).map(|o| o.pos))
}

/// A frightened monster: no attacks, no wind-up; it walks straight away from the one who
/// frightened it (the source's position is read each tick; once the source is gone, from
/// where it was last seen). Its normal movement, so walls slide it and chasms stop it.
pub fn flee(run: &mut Run, mi: usize, dt: f64) {
    run.monsters[mi].ai.windup = None;
    run.monsters[mi].ai.cast = None;
    run.monsters[mi].announced = None;
    let Some((source, last)) = run.monsters[mi].effects.fear_from() else { return };
    let now = source.and_then(|id| living_pos(run, id));
    // A source standing on the creature gives no direction: keep the remembered spot.
    let mut from = last;
    if let Some(p) = now.filter(|p| p.dist(run.monsters[mi].pos) >= 1.0) {
        from = p;
        run.monsters[mi].effects.set_fear_from(p);
    }
    if let Some(behind) = flee_from(run, mi, from, dt) {
        run.monsters[mi].effects.set_fear_from(behind);
    }
}

/// One step of running away from the spot `from`: no attacks, no wind-up, the creature's normal movement
/// (walls slide it, chasms stop it). Fear and the wild animals' fright both use it. When the creature
/// stands on `from` it turns around once and returns a spot behind it, to flee from on the next tick.
pub fn flee_from(run: &mut Run, mi: usize, from: Vec2, dt: f64) -> Option<Vec2> {
    run.monsters[mi].ai.windup = None;
    run.monsters[mi].ai.cast = None;
    run.monsters[mi].announced = None;
    let m = &run.monsters[mi];
    let away = m.pos - from;
    let (dir, behind) = if away.len() < 1.0 {
        let dir = Vec2::new(-m.aim.cos(), -m.aim.sin());
        (dir, Some(m.pos - dir * 2.0))
    } else {
        (away.norm(), None)
    };
    let m = &run.monsters[mi];
    let pos = m.pos;
    let speed = gait(run, mi, m.speed);
    move_toward(run, mi, pos + dir * 24.0, speed, dt);
    let moved = run.monsters[mi].pos.dist(pos) > 1e-9;
    set_anim(run, mi, if moved { Anim::Move } else { Anim::Idle });
    behind
}

/// Move a monster toward `to` with wall sliding. Returns true when arrived.
pub fn move_toward(run: &mut Run, mi: usize, to: Vec2, speed: f64, dt: f64) -> bool {
    let m = &run.monsters[mi];
    let d = to - m.pos;
    let dist = d.len();
    if dist < 2.0 {
        return true;
    }
    let mover = m.mover_now();
    // Walking off the facing is slower; a flying creature (a dash) goes where it likes.
    let off = if mover == Mover::Dash { 1.0 } else { super::facing::off_facing_mul(d.angle(), m.aim) };
    let speed = speed * m.effects.speed_mul() * m.water_mul(&run.layout.map) * off;
    if speed <= 0.0 {
        return false;
    }
    let step = (speed * dt).min(dist);
    let v = d.norm() * step;
    // A phantom drifts through solid objects too.
    let solids = run.solids_for(mover, None);
    let (x, y) = move_box(&run.layout.map, m.pos.x, m.pos.y, v.x, v.y, m.radius, mover, &solids);
    let m = &mut run.monsters[mi];
    m.pos = Vec2::new(x, y);
    false
}

/// How a creature walks to its foe.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Chase {
    /// A straight walk that slides along walls.
    Straight,
    /// A* around walls, chasms, water, lava and barrels.
    Pathfind,
}

/// The escorts (the wolf, a recruited knight) and the figures wider than a tile (the ogre) always find their way.
fn smart_chaser(m: &super::entities::Monster) -> bool {
    super::behaviour::role(m) == super::behaviour::Role::Escort || m.radius > TILE / 2.0
}

/// How this creature chases `goal`. The smart chasers (above) find their way; the rest walk straight, until
/// terrain they cannot enter (water, a chasm, lava) lies on the line to the goal.
pub(crate) fn chase_of(run: &Run, mi: usize, goal: Vec2) -> Chase {
    let m = &run.monsters[mi];
    if smart_chaser(m) || !terrain_line(&run.layout.map, m.pos, goal, m.mover_now()) {
        Chase::Pathfind
    } else {
        Chase::Straight
    }
}

/// One step of a chase toward `goal`, the way `chase_of` says. True when arrived.
pub(crate) fn chase_step(run: &mut Run, mi: usize, goal: Vec2, speed: f64, dt: f64) -> bool {
    match chase_of(run, mi, goal) {
        Chase::Straight => {
            run.monsters[mi].ai.path.clear(); // a later detour plans anew instead of following old waypoints
            move_toward(run, mi, goal, speed, dt)
        }
        // A straight walker that finds no way keeps walking at the goal, as it always did.
        Chase::Pathfind => path_step(run, mi, goal, speed, dt, !smart_chaser(&run.monsters[mi])),
    }
}

/// How many nodes one A* search may open.
pub const PATH_NODES: usize = 3000; // balancing: the longest river detour needs 2557

/// The body a path is planned for: any creature, a monster or a charmed hero.
#[derive(Clone, Copy)]
pub struct Walker {
    pub pos: Vec2,
    pub mover: Mover,
    pub radius: f64,
    /// A boss that finds no path walks straight at the goal instead of giving up.
    pub boss: bool,
    /// Moves in 8 directions only (a hero's input): a straight line is used only along one of them, so the
    /// walk never drifts off the line into a corner; any other way goes by the path's waypoints.
    pub eight: bool,
    /// A search that fails sends it straight at the goal (and the next search comes after `repath_t`) instead of stopping.
    pub press_on: bool,
}

/// Where a walker goes next.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Step {
    /// There (within 4 px), or no way: stop.
    Done,
    /// Straight at the point (the goal; the path is cleared).
    Straight(Vec2),
    /// To the first waypoint of the path (the caller drops it once reached).
    Waypoint(Vec2),
}

/// How far (px) off an axis or a diagonal a line may run for an 8-direction walker to take it straight.
const EXACT_LINE: f64 = 1.0;

fn along_eight(d: Vec2) -> bool {
    let (x, y) = (d.x.abs(), d.y.abs());
    x < EXACT_LINE || y < EXACT_LINE || (x - y).abs() < EXACT_LINE
}

/// The one pathfinding of every creature: straight at `goal` when the line is free, else along an A* path
/// (kept in `path`, remade when empty or every `repath_t` run-out). A figure wider than a tile (the ogre, the
/// demon, the dragon) walks straight only where its whole body clears the line and paths over the places
/// its body stands (`astar_stand`); where it cannot stand at the goal, it arrives at the nearest place it can
/// and waits there (`arrived`, the goal it arrived for) until the goal moves or the timer runs out.
/// The path, its timer and `arrived` are the caller's.
pub fn plan_step(run: &Run, w: &Walker, path: &mut Vec<Vec2>, repath_t: &mut f64, arrived: &mut Option<Vec2>, goal: Vec2, dt: f64) -> Step {
    *repath_t -= dt;
    if let Some(at) = *arrived {
        if at.dist(goal) <= LATTICE && *repath_t > 0.0 {
            return Step::Done;
        }
        *arrived = None;
    }
    let need_repath = path.is_empty() || *repath_t <= 0.0;
    let pos = w.pos;
    if pos.dist(goal) < 4.0 {
        return Step::Done;
    }
    let wide = w.radius > TILE / 2.0;
    let side = (goal - pos).norm().perp() * w.radius;
    let map = &run.layout.map;
    // The solid objects' tiles, only where they are used: a wide body's planning, a small body's repath.
    let blocked = if wide && need_repath { run.object_tiles_for(w.mover) } else { HashSet::new() };
    // An 8-direction walker never slides along a wall, so its whole body must clear the line, not only its centre.
    let body_clear = !w.eight || along_eight(goal - pos) && walk_line(map, pos + side, goal + side, w.mover) && walk_line(map, pos - side, goal - side, w.mover);
    // A wide body tests the line when it plans (every tick while it walks straight), with the test its path is made
    // with: the straight way and the path agree.
    let line_free = if wide { need_repath && body_line(map, pos, goal, w.radius, w.mover, &blocked) } else { walk_line(map, pos, goal, w.mover) && (w.mover == Mover::Incorporeal || object_free_line(run, pos, goal, w.radius)) };
    if body_clear && line_free {
        path.clear();
        return Step::Straight(goal);
    }
    if need_repath {
        *repath_t = 0.6;
        let blocked = if wide { blocked } else { run.object_tiles_for(w.mover) };
        match wide.then(|| astar_stand(map, pos, goal, 4 * PATH_NODES, w.mover, w.radius, &blocked)).flatten() {
            // Already as near the goal as the body fits: arrived, until the goal moves or the timer runs out.
            Some(p) if p.is_empty() => {
                path.clear();
                *arrived = Some(goal);
                return Step::Done;
            }
            Some(p) => *path = p,
            None => *path = astar_clear(map, pos, goal, PATH_NODES, w.mover, wide, &blocked).unwrap_or_default(),
        }
        if path.is_empty() {
            if w.press_on {
                *path = vec![goal];
                return Step::Waypoint(goal);
            }
            return if w.boss { Step::Straight(goal) } else { Step::Done };
        }
    }
    path.first().map_or(Step::Done, |&next| Step::Waypoint(next))
}

/// The body stands all along the straight line from `a` to `b`: every tile its square sweeps over is free
/// (`Map::body_tile_free`). Row by row: the part of the line whose square reaches into the row, plus the body.
fn body_line(map: &Map, a: Vec2, b: Vec2, r: f64, mover: Mover, blocked: &HashSet<(i32, i32)>) -> bool {
    const EPS: f64 = 0.001;
    let tile = |v: f64| (v / TILE).floor() as i32;
    let d = b - a;
    (tile(a.y.min(b.y) - r)..=tile(a.y.max(b.y) + r - EPS)).all(|ty| {
        // The centre heights whose square overlaps row `ty`, as a span of the line (t from 0 to 1).
        let (lo, hi) = (ty as f64 * TILE - r + EPS, (ty + 1) as f64 * TILE + r - EPS);
        let (t0, t1) = if d.y.abs() < 1e-9 { (0.0, 1.0) } else { let (u, v) = ((lo - a.y) / d.y, (hi - a.y) / d.y); (u.min(v).max(0.0), u.max(v).min(1.0)) };
        if t0 > t1 {
            return true;
        }
        let (xa, xb) = (a.x + d.x * t0, a.x + d.x * t1);
        (tile(xa.min(xb) - r)..=tile(xa.max(xb) + r - EPS)).all(|tx| map.body_tile_free(tx, ty, mover, blocked))
    })
}

/// The lattice of a wide body's path: half a tile.
const LATTICE: f64 = TILE / 2.0;

/// A* for a body of radius `r` over the points of a half-tile lattice where it stands (`Map::body_stands`),
/// in 8 directions (a diagonal step only where both straight steps beside it stand, so no corner is cut).
/// The way leads to the goal, or where the body cannot stand there, to the reachable point nearest it.
/// Returns the waypoints after the start, with points along a straight run dropped (empty: the body is
/// already as near as it gets); None when the body stands at no lattice point within a tile of `from`.
fn astar_stand(map: &Map, from: Vec2, to: Vec2, max_nodes: usize, mover: Mover, r: f64, blocked: &HashSet<(i32, i32)>) -> Option<Vec<Vec2>> {
    let at = |p: (i32, i32)| Vec2::new(p.0 as f64 * LATTICE, p.1 as f64 * LATTICE);
    let near = |v: Vec2| ((v.x / LATTICE).round() as i32, (v.y / LATTICE).round() as i32);
    // Flat grids over the map's lattice (a hash map per node is too slow for a search every repath).
    let (nx, ny) = (2 * map.w + 1, 2 * map.h + 1);
    let idx = |p: (i32, i32)| (p.0 >= 0 && p.1 >= 0 && p.0 < nx && p.1 < ny).then(|| (p.1 * nx + p.0) as usize);
    // 0 not yet asked, 1 yes, 2 no: per tile (free for this mover, no object on it), per lattice point (stands).
    let mut free = vec![0u8; (map.w * map.h) as usize];
    let mut memo = vec![0u8; (nx * ny) as usize];
    let mut stands = |p: (i32, i32)| {
        idx(p).is_some_and(|i| {
            if memo[i] == 0 {
                let ok = Map::square_on(at(p), r, |x, y| {
                    if x < 0 || y < 0 || x >= map.w || y >= map.h {
                        return false;
                    }
                    let t = (y * map.w + x) as usize;
                    if free[t] == 0 {
                        free[t] = if map.body_tile_free(x, y, mover, blocked) { 1 } else { 2 };
                    }
                    free[t] == 1
                });
                memo[i] = if ok { 1 } else { 2 };
            }
            memo[i] == 1
        })
    };
    // The standing point nearest `v` within `reach` lattice steps.
    let mut nearest = |v: Vec2, reach: i32| {
        let c = near(v);
        let mut around: Vec<(i32, i32)> = (-reach..=reach).flat_map(|dy| (-reach..=reach).map(move |dx| (c.0 + dx, c.1 + dy))).collect();
        around.sort_by(|&p, &q| at(p).dist(v).total_cmp(&at(q).dist(v)));
        around.into_iter().find(|&p| stands(p))
    };
    let start = nearest(from, 2)?;
    // Where the search heads: the standing point nearest the goal within the body's reach plus two tiles.
    let target = nearest(to, ((r + 2.0 * TILE) / LATTICE).ceil() as i32).unwrap_or(near(to));
    let h = |p: (i32, i32)| {
        let (dx, dy) = ((p.0 - target.0).abs(), (p.1 - target.1).abs());
        10 * dx.max(dy) + 4 * dx.min(dy)
    };
    let mut open = BinaryHeap::from([Reverse((h(start), start))]);
    // Per lattice point, 0 for none (zeroed grids are cheap): the cost so far plus 1, and the index plus 1 of
    // the point it was reached from. `start` stands, so it has an index.
    let mut g = vec![0u32; (nx * ny) as usize];
    let mut came = vec![0u32; (nx * ny) as usize];
    g[idx(start).unwrap()] = 1;
    let mut best = start;
    let mut expanded = 0;
    while let Some(Reverse((f, cur))) = open.pop() {
        // A stale entry: the node was improved after this was pushed, and the better entry was already handled.
        if f != g[idx(cur).unwrap()] as i32 - 1 + h(cur) {
            continue;
        }
        if at(cur).dist(to) < at(best).dist(to) {
            best = cur;
        }
        expanded += 1;
        if cur == target || expanded > max_nodes {
            break;
        }
        let ci = idx(cur).unwrap();
        for (dx, dy) in [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)] {
            let nb = (cur.0 + dx, cur.1 + dy);
            if !stands(nb) || dx != 0 && dy != 0 && !(stands((cur.0 + dx, cur.1)) && stands((cur.0, cur.1 + dy))) {
                continue;
            }
            let (ng, i) = (g[ci] + if dx != 0 && dy != 0 { 14 } else { 10 }, idx(nb).unwrap());
            if g[i] == 0 || ng < g[i] {
                g[i] = ng;
                came[i] = ci as u32 + 1;
                open.push(Reverse((ng as i32 - 1 + h(nb), nb)));
            }
        }
    }
    let mut way = vec![best];
    let mut i = idx(best).unwrap();
    while came[i] != 0 {
        i = came[i] as usize - 1;
        way.push((i as i32 % nx, i as i32 / nx));
    }
    way.reverse();
    // Turn points only: a point stays where the step into it differs from the step out of it.
    let mut path: Vec<Vec2> = way.windows(3).filter(|s| (s[1].0 - s[0].0, s[1].1 - s[0].1) != (s[2].0 - s[1].0, s[2].1 - s[1].1)).map(|s| at(s[1])).collect();
    if way.len() > 1 {
        // The goal itself when the body stands there and its lattice point is the end.
        path.push(if best == near(to) && map.body_stands(to, r, mover, blocked) { to } else { at(best) });
    }
    Some(path)
}

/// Walk monster `mi` toward `goal` by `plan_step`. True when arrived or there is no way.
pub fn path_toward(run: &mut Run, mi: usize, goal: Vec2, speed: f64, dt: f64) -> bool {
    path_step(run, mi, goal, speed, dt, false)
}

fn path_step(run: &mut Run, mi: usize, goal: Vec2, speed: f64, dt: f64, press_on: bool) -> bool {
    let m = &mut run.monsters[mi];
    let walker = Walker { pos: m.pos, mover: m.mover_now(), radius: m.radius, boss: m.is_boss, eight: false, press_on };
    let (mut path, mut repath_t, mut arrived) = (std::mem::take(&mut m.ai.path), m.ai.repath_t, m.ai.arrived);
    let step = plan_step(run, &walker, &mut path, &mut repath_t, &mut arrived, goal, dt);
    let m = &mut run.monsters[mi];
    (m.ai.path, m.ai.repath_t, m.ai.arrived) = (path, repath_t, arrived);
    match step {
        Step::Done => true,
        Step::Straight(to) => move_toward(run, mi, to, speed, dt),
        Step::Waypoint(next) => {
            let before = run.monsters[mi].pos;
            let arrived = move_toward(run, mi, next, speed, dt);
            let stuck = walker.radius > TILE / 2.0 && run.monsters[mi].pos.dist(before) < speed * dt * 0.25;
            if arrived || stuck {
                run.monsters[mi].ai.path.remove(0);
            }
            false
        }
    }
}

/// No solid object (a barrel) within a body's reach of the straight line.
fn object_free_line(run: &Run, a: Vec2, b: Vec2, radius: f64) -> bool {
    let d = b - a;
    let l2 = d.dist2(Vec2::new(0.0, 0.0)).max(1e-9);
    run.objects.iter().filter(|o| o.blocks()).all(|o| {
        let t = (((o.pos.x - a.x) * d.x + (o.pos.y - a.y) * d.y) / l2).clamp(0.0, 1.0);
        (a + d * t).dist(o.pos) >= radius + o.radius + 6.0
    })
}

/// May this monster rest here (idle, wait, attack)? Ordinary monsters always may; a phantom may not
/// inside a wall, a closed door or a solid object, which it can only pass through; a breathless one not in deep water.
pub(crate) fn can_rest(run: &Run, mi: usize, p: Vec2) -> bool {
    let m = &run.monsters[mi];
    // A breathless creature never rests in deep water either (it would sit there untouchable once its head is under).
    match m.mover {
        Mover::Incorporeal => run.layout.map.can_stop_at(p, m.mover) && !run.objects.iter().any(|o| o.blocks() && (p.x - o.pos.x).abs() < o.radius && (p.y - o.pos.y).abs() < o.radius),
        Mover::Breathless => run.layout.map.can_stop_at(p, m.mover),
        _ => true,
    }
}

/// A phantom that is somewhere it may not rest walks straight to the nearest spot it may.
fn leave_wall(run: &mut Run, mi: usize, dt: f64) {
    let (pos, speed) = (run.monsters[mi].pos, run.monsters[mi].speed);
    let (tx, ty) = Map::tile_of(pos);
    let to = (-6..=6)
        .flat_map(|dy| (-6..=6).map(move |dx| Map::center_of(tx + dx, ty + dy)))
        .filter(|&c| can_rest(run, mi, c))
        .min_by(|a, b| a.dist(pos).total_cmp(&b.dist(pos)));
    if let Some(to) = to {
        // `move_toward` applies the slow once.
        move_toward(run, mi, to, speed.max(20.0), dt);
        set_anim(run, mi, Anim::Move);
    }
}

/// One AI tick. A phantom never starts an attack or a wind-up inside a wall or a solid object, and
/// when its tick leaves it standing in one, it moves out to the nearest open spot.
pub fn tick_monster(run: &mut Run, mi: usize, dt: f64) {
    let stuck = !can_rest(run, mi, run.monsters[mi].pos);
    if stuck {
        run.monsters[mi].ai.windup = None;
        run.monsters[mi].announced = None;
    }
    let before = run.monsters[mi].pos;
    tick_monster_inner(run, mi, dt);
    if stuck && run.monsters[mi].alive && run.monsters[mi].pos.dist2(before) < 1e-6 && run.monsters[mi].slam.is_none() {
        leave_wall(run, mi, dt);
    }
}

/// The attack cooldowns count down (a dodging creature's too: dodging does not pause them).
pub(crate) fn count_cooldowns(run: &mut Run, mi: usize, dt: f64) {
    let cdt = run.monsters[mi].effects.cooldown_dt(dt);
    let ai = &mut run.monsters[mi].ai;
    ai.cd -= cdt;
    ai.alt_cd -= cdt;
}

fn tick_monster_inner(run: &mut Run, mi: usize, dt: f64) {
    if run.monsters[mi].dormant || run.monsters[mi].hiding {
        return;
    }
    if run.monsters[mi].ai.hold > 0.0 {
        run.monsters[mi].ai.hold -= dt;
        return;
    }
    let (base_ai, base_speed, wanders) = (run.monsters[mi].base_ai, run.monsters[mi].base.speed, run.monsters[mi].wanders);
    let (pos, sight, dir) = (run.monsters[mi].pos, run.monsters[mi].sight_now(), run.monsters[mi].gaze_dir());
    count_cooldowns(run, mi, dt);

    // Perception: only players in sight radius with line of sight count. A companion sees only the prey
    // its escort script picked (run/companion.rs).
    let mut seen = match &run.monsters[mi].companion {
        Some(c) => c.prey.and_then(|id| run.creature_by_id(id)).filter(|&pc| run.creature_alive(pc) && !run.under(pc) && super::perception::sees(run, sight, pos, dir, run.creature_pos(pc))),
        None => find_visible_foe(run, mi),
    };
    // A chaser whose head glances at a blow keeps the target it is engaged with while it is in the open; a closer
    // foe the gaze sees takes its place and the head comes back. That goes on while the head swings back after a
    // glance: the first `GLANCE_HOLD` seconds of its deafness.
    let m = &run.monsters[mi];
    if m.ai.state == AiState::Chase && (m.ai.glance.is_some() || m.ai.deaf_t > super::facing::GLANCE_AGAIN - super::facing::GLANCE_HOLD) {
        let held = match run.monsters[mi].ai.target {
            Some(Target::Player(id) | Target::Monster(id)) => run
                .creature_by_id(id)
                .filter(|&c| run.creature_alive(c) && !run.under(c) && !run.has_effect(c, EffectKind::Invisible) && super::perception::in_open(run, sight, pos, run.creature_pos(c))),
            _ => None,
        };
        if let Some(t) = held {
            let closer = seen.is_some_and(|s| run.creature_id(s) != run.creature_id(t) && run.creature_pos(s).dist(pos) < run.creature_pos(t).dist(pos));
            if closer {
                run.monsters[mi].ai.glance = None;
            } else {
                seen = Some(t);
            }
        }
    }
    if let Some(foe) = seen {
        let (fid, fpos) = (run.creature_id(foe), run.creature_pos(foe));
        let tick = run.tick;
        let ai = &mut run.monsters[mi].ai;
        let target = match foe {
            Creature::Player(_) => Target::Player(fid),
            Creature::Monster(_) => Target::Monster(fid),
        };
        // A new chase or a new foe starts without the old path; a running chase keeps its path and its timer (#361: no search every tick).
        let fresh = ai.state != AiState::Chase || ai.target != Some(target);
        super::facing::see_target(ai, tick, dt, target, fpos);
        if ai.state != AiState::Chase {
            ai.glance = None;
            ai.search = None;
            ai.idle_look = None;
        }
        ai.state = AiState::Chase;
        if fresh {
            ai.path.clear();
        }
    } else if run.monsters[mi].ai.target.is_some() && run.monsters[mi].ai.windup.is_none() {
        // A running wind-up is committed: the loss counts when it ends. A target that left the cone but is
        // still in the open is turned toward (not walked to); a hidden one is searched.
        run.monsters[mi].announced = None;
        let lost = match run.monsters[mi].ai.target {
            // An invisible target is hidden, however open the ground between.
            Some(Target::Player(id) | Target::Monster(id)) => run
                .creature_by_id(id)
                .filter(|&c| run.creature_alive(c) && !run.under(c) && !run.has_effect(c, EffectKind::Invisible))
                .map(|c| run.creature_pos(c)),
            _ => None,
        };
        let open = lost.is_some_and(|p| super::perception::in_open(run, sight, pos, p));
        let ai = &mut run.monsters[mi].ai;
        ai.target = None;
        let (last, vel) = (ai.last_known, ai.last_vel);
        let g = Glance { wait: 0.0, dir: 0.0, hold: 0.0, around: false, body: false, search: None };
        ai.path.clear();
        if open {
            ai.state = AiState::Look;
            let lead = last + vel * super::facing::startle(&run.monsters[mi].attrs);
            super::facing::glance(run, mi, Glance { dir: pos.angle_to(lead), hold: super::facing::SEARCH_TIME, around: true, body: true, ..g });
        } else {
            ai.state = AiState::Search;
            ai.search_t = super::facing::SEARCH_TIME;
            super::facing::glance(run, mi, Glance { dir: pos.angle_to(last), ..g });
        }
    }
    if run.monsters[mi].ai.state == AiState::Look && run.monsters[mi].ai.glance.is_none() {
        // The look is over: a look with somewhere to go walks there, stationary creatures stand, the others go home.
        let ai = &mut run.monsters[mi].ai;
        ai.path.clear();
        if let Some(p) = ai.search.take() {
            ai.state = AiState::Search;
            ai.last_known = p;
            ai.search_t = super::facing::SEARCH_TIME;
        } else {
            ai.state = if base_ai == BaseAi::Stationary { AiState::Idle } else { AiState::Return };
        }
    }

    // The incorporeal ambushers (their kit holds Vanish) vanish, drift to the straggler and warn first.
    if super::modules::on_sight(run, mi, dt, seen) {
        return;
    }

    // The stationary (the Disciple) channel the lich and otherwise only shoot.
    if base_ai == BaseAi::Stationary {
        set_anim(run, mi, if run.monsters[mi].ai.windup.is_some() { Anim::Windup } else { Anim::Channel });
    }

    // A Ground Slam winding up: it stands still until the blow lands.
    if run.monsters[mi].slam.is_some() {
        tick_monster_slam(run, mi, dt);
        if run.monsters[mi].slam.is_none() {
            set_anim(run, mi, Anim::Idle);
        }
        return;
    }

    // Finish a wind-up: it is committed, so the blow is released at the foe's seen position, or at the last
    // known one, and never further off the body's facing than its gate.
    if let Some(w) = run.monsters[mi].ai.windup {
        let t = w.t - dt;
        if t > 0.0 {
            let m = &mut run.monsters[mi];
            m.ai.windup = Some(Windup { t, aim: w.aim, alt: w.alt, at: w.at, id: w.id });
            m.face_to = Some(pos.angle_to(m.ai.last_known));
            return;
        }
        run.monsters[mi].ai.windup = None;
        // A barrel aimed at that is still there and unlit; otherwise the seen hero.
        let barrel = match w.at {
            Some(Target::Object(id)) => run
                .objects
                .iter()
                .find(|o| o.id == id && !o.gone && matches!(&o.state, crate::run::objects::ObjState::Barrel(b) if b.fuse.is_none() && b.sinking.is_none()))
                .map(|o| o.pos),
            _ => None,
        };
        if let Some(id) = w.id {
            if super::modules::on_windup_end(run, mi, id, seen) {
                return;
            }
        }
        let foe = seen.or_else(|| match run.monsters[mi].ai.target {
            Some(Target::Player(id) | Target::Monster(id)) => run.creature_by_id(id).filter(|&c| run.creature_alive(c) && !run.under(c)),
            _ => None,
        });
        if let Some(foe) = foe {
            // An unseen foe is shot at exactly the remembered spot, on purpose: no scatter, no lead.
            let at = barrel.or_else(|| seen.is_none().then(|| run.monsters[mi].ai.last_known));
            perform_attack(run, mi, foe, w.alt, at);
        }
        return;
    }

    // The kit's modules act: a minion ability winding up or starting.
    if super::modules::on_act(run, mi, dt, seen) {
        return;
    }

    match run.monsters[mi].ai.state {
        AiState::Chase => {
            let Some(foe) = seen else { return };
            let ppos = run.creature_pos(foe);
            let foe_radius = run.creature_radius(foe);
            let d = pos.dist(ppos);
            let aim = pos.angle_to(ppos);
            let rest = can_rest(run, mi, pos);
            run.monsters[mi].face_to = Some(aim);
            run.monsters[mi].look_to = Some(aim);
            // Movement follows the main ability's reach (`reach_of`).
            let main = run.monsters[mi].kit.first().expect("a creature has its main ability").clone();
            let range = reach_of(&main, foe_radius);
            let preferred = match base_ai {
                BaseAi::Ranged { preferred } => preferred,
                BaseAi::Melee | BaseAi::Stationary => 0.0,
            };
            let alt = run.monsters[mi].kit.iter().nth(1).cloned();
            if let Some(alt) = alt {
                let alt_id = alt.id;
                // Second ability: used when the shape's rule says it is worth it (`worth_using`); the chase
                // keeps its own pacing on top: a bolt only from afar and beyond the main ability's reach.
                // An ability with a module is used by the module, not by the chase.
                let extra = match ab::def(alt_id).shape {
                    Shape::Projectile => d >= enemies::ALT_BOLT_MIN_DIST && d > range,
                    Shape::Swing | Shape::Blast | Shape::Ring | Shape::Dash | Shape::SelfArea | Shape::GroundArea | Shape::Buff | Shape::Summon | Shape::Breath | Shape::Gaze | Shape::FallenAlly => true,
                };
                let usable = ab::def(alt_id).module.is_none() && extra && worth_using(run, Creature::Monster(mi), &alt, foe, run.monsters[mi].ai.cd <= 0.0);
                if usable && rest && run.monsters[mi].ai.alt_cd <= 0.0 && run.monsters[mi].cds.ready(alt_id) && super::facing::faces(run, mi, ppos, super::facing::gate(&alt)) {
                    if ab::def(alt_id).shape == Shape::Ring {
                        // The slam's own wind-up runs in `monster_use`.
                        set_anim(run, mi, Anim::Slam);
                        perform_attack(run, mi, foe, true, None);
                    } else {
                        run.start_windup(mi, Windup { t: alt.windup, aim, alt: true, at: None, id: None });
                        announce_cast(run, Creature::Monster(mi), alt_id, alt.windup, aim);
                        set_anim(run, mi, ab::windup_anim(alt_id));
                    }
                    return;
                }
            }
            if d <= range && rest && run.monsters[mi].ai.cd <= 0.0 && run.monsters[mi].cds.ready(main.id) {
                let at = match ab::def(main.id).shape {
                    Shape::Projectile if !run.monsters[mi].is_boss => barrel_near(run, mi, ppos, main.range).map(Target::Object),
                    _ => None,
                };
                let aim = match at {
                    Some(Target::Object(id)) => run.objects.iter().find(|o| o.id == id).map_or(aim, |o| pos.angle_to(o.pos)),
                    _ => aim,
                };
                if super::facing::faces(run, mi, pos + Vec2::from_angle(aim) * d, super::facing::gate(&main)) {
                    run.start_windup(mi, Windup { t: main.windup, aim, alt: false, at, id: None });
                    announce_cast(run, Creature::Monster(mi), main.id, main.windup, aim);
                    set_anim(run, mi, ab::windup_anim(main.id));
                    return;
                }
            }
            if base_ai == BaseAi::Stationary {
                return;
            }
            let speed = gait(run, mi, base_speed);
            let int = run.monsters[mi].attrs.get(Attr::Int);
            if preferred > 0.0 && d < preferred - 25.0 && run.smarts.can(int, Smart::KeepDistance) {
                // Ranged enemies smart enough (INT tier) back off to their preferred distance.
                let away = pos + (pos - ppos).norm() * 16.0;
                move_toward(run, mi, away, speed, dt);
                set_anim(run, mi, Anim::Move);
            } else if d > range * 0.85 || preferred == 0.0 && d > range * 0.7 {
                chase_step(run, mi, ppos, speed, dt);
                set_anim(run, mi, Anim::Move);
            } else {
                set_anim(run, mi, Anim::Idle);
            }
        }
        AiState::Search => {
            if base_ai == BaseAi::Stationary {
                run.monsters[mi].ai.state = AiState::Idle;
                return;
            }
            // Startled: it stands until the glance's wait is over.
            if run.monsters[mi].ai.glance.is_some_and(|g| g.wait > 0.0) {
                set_anim(run, mi, Anim::Idle);
                return;
            }
            let goal = run.monsters[mi].ai.last_known;
            let speed = gait(run, mi, base_speed);
            let arrived = path_toward(run, mi, goal, speed, dt);
            if arrived {
                set_anim(run, mi, Anim::Idle);
                let m = &mut run.monsters[mi];
                // `search_t > 0` marks a search that has not looked around yet (set when a search starts).
                if m.ai.search_t > 0.0 {
                    // At the spot: look where the target was heading, to one side and the other.
                    m.ai.search_t = 0.0;
                    let dir = if m.ai.last_vel.len() > super::facing::WALK_MIN { m.ai.last_vel.angle() } else { m.aim };
                    m.ai.glance = Some(Glance { wait: 0.0, dir, hold: super::facing::SEARCH_TIME, around: true, body: false, search: None });
                } else if m.ai.glance.is_none() {
                    m.ai.state = AiState::Return;
                    m.ai.path.clear();
                }
            } else {
                set_anim(run, mi, Anim::Move);
            }
        }
        AiState::Look => set_anim(run, mi, Anim::Idle),
        AiState::Return => {
            let home = run.monsters[mi].ai.home;
            let speed = gait(run, mi, base_speed * 0.7);
            if path_toward(run, mi, home, speed, dt) {
                run.monsters[mi].ai.state = AiState::Idle;
                run.monsters[mi].ai.turn_home = true;
                set_anim(run, mi, Anim::Idle);
            } else {
                set_anim(run, mi, Anim::Move);
            }
        }
        AiState::Idle => {
            // Back home: turn to the facing it was placed with.
            if run.monsters[mi].ai.turn_home {
                if super::facing::at_home_facing(&run.monsters[mi]) {
                    run.monsters[mi].ai.turn_home = false;
                } else {
                    run.monsters[mi].face_to = Some(run.monsters[mi].ai.home_aim);
                }
            }
            super::facing::idle_look(run, mi, dt);
            // The Disciple stands still; an awake mimic waits where it was found.
            if base_ai == BaseAi::Stationary || !wanders {
                return;
            }
            let home = run.monsters[mi].ai.home;
            run.monsters[mi].ai.wander_t -= dt;
            if run.monsters[mi].ai.wander_t <= 0.0 {
                let off = Vec2::new(run.rng.random_range(-24.0..24.0), run.rng.random_range(-24.0..24.0));
                let ai = &mut run.monsters[mi].ai;
                ai.wander_t = 3.0 + (off.x.abs() / 8.0);
                ai.wander_to = Some(home + off);
                if !can_rest(run, mi, home + off) {
                    run.monsters[mi].ai.wander_to = None; // a phantom does not wander into a wall
                }
            }
            if let Some(to) = run.monsters[mi].ai.wander_to {
                let before = run.monsters[mi].pos;
                if move_toward(run, mi, to, base_speed * 0.4, dt) || run.monsters[mi].pos.dist2(before) < 1e-6 {
                    run.monsters[mi].ai.wander_to = None;
                    set_anim(run, mi, Anim::Idle);
                } else {
                    set_anim(run, mi, Anim::Move);
                }
            }
        }
    }
}

/// Movement speed for this tick. Mimics hop: no movement on the ground
/// (crouch, landing, rest), and the average speed packed into the airborne
/// part of each cycle. The hop clock is the Move animation clock, so the
/// client can draw the same phases.
pub(crate) fn gait(run: &Run, mi: usize, speed: f64) -> f64 {
    let m = &run.monsters[mi];
    if m.etype != Some(EnemyType::Mimic) {
        return speed;
    }
    if m.anim != Anim::Move {
        return 0.0; // the hop starts next tick, with a fresh clock
    }
    let phase = ((run.time - m.anim_start) / enemies::MIMIC_HOP_CYCLE).fract();
    let (a, b) = enemies::MIMIC_HOP_AIR;
    if phase >= a && phase < b {
        speed / (b - a)
    } else {
        0.0
    }
}

/// A barrel worth shooting instead of the hero: unlit, solid, in range and
/// sight of the shooter, close enough to the hero for the blast to catch
/// them, and far enough that the blast spares the shooter. The one closest
/// to the hero.
fn barrel_near(run: &Run, mi: usize, hero: Vec2, range: f64) -> Option<u32> {
    use crate::defs::objects::BARREL_BLAST_R;
    let m = &run.monsters[mi];
    run.objects
        .iter()
        .filter(|o| !o.gone && matches!(&o.state, crate::run::objects::ObjState::Barrel(b) if b.fuse.is_none() && b.sinking.is_none()))
        .filter(|o| o.pos.dist(hero) < BARREL_BLAST_R + PLAYER_RADIUS)
        .filter(|o| o.pos.dist(m.pos) > BARREL_BLAST_R + m.radius + 8.0 && o.pos.dist(m.pos) <= range)
        .filter(|o| line_of_sight(&run.layout.map, m.pos, o.pos))
        .min_by(|a, b| a.pos.dist(hero).total_cmp(&b.pos.dist(hero)))
        .map(|o| o.id)
}

/// Minimum pause (s) between a monster's two different attacks.
const ATTACK_GAP: f64 = 0.4;

/// A swing starts this far (px) inside its reach, so it still lands on a foe who steps back during the wind-up.
pub(crate) const SWING_SLACK: f64 = 4.0;

/// The AI waits up to this share of a shot's cooldown on top of it, so a group never fires in step and
/// the AI is never faster than the ability.
const SHOT_PACE_JITTER: f64 = 0.3;

/// Uses the creature's main ability (kit entry 0), or its alt one (`alt`, kit entry 1) with its own cooldown, at the foe (or at `at`,
/// a barrel). Either one also keeps the other back for a moment, so they never land at once.
pub(crate) fn perform_attack(run: &mut Run, mi: usize, foe: Creature, alt: bool, at: Option<Vec2>) {
    let id = run.monsters[mi].kit.iter().nth(alt as usize).expect("the kit holds the main and the alt ability").id;
    let mut target = at.unwrap_or_else(|| run.creature_pos(foe));
    // An arcing shot is aimed with scatter, range finding and lead (`aim.rs`); `spawn_shot` clamps the distance.
    if ab::def(id).arcs && at.is_none() {
        let a = run.monsters[mi].kit.get(id).expect("the kit holds it").clone();
        target = super::aim::creature_aim(run, Creature::Monster(mi), foe, &a);
    }
    // Revive goes to the fallen of its side, not to the foe.
    if ab::def(id).shape == Shape::FallenAlly {
        let radius = run.monsters[mi].kit.get(id).expect("the kit holds it").radius;
        let Some(body) = super::revive::nearest_body(run, Creature::Monster(mi), radius) else { return };
        target = body;
    }
    // A shot at a barrel is no shot at the foe: it must not count as a miss for range finding.
    let kept = at.map(|_| std::mem::take(&mut run.monsters[mi].ai.aim.target));
    let used = monster_use(run, mi, id, target);
    if let Some(t) = kept {
        run.monsters[mi].ai.aim.target = t;
    }
    if !used {
        return;
    }
    let a = run.monsters[mi].kit.get(id).expect("monster_use found it").clone();
    let pace = if ab::def(id).shape == Shape::Projectile { a.cooldown * (1.0 + run.rng.random_range(0.0..SHOT_PACE_JITTER)) } else { a.cooldown };
    let ai = &mut run.monsters[mi].ai;
    if alt {
        ai.alt_cd = pace;
        ai.cd = ai.cd.max(ATTACK_GAP);
    } else {
        ai.cd = pace;
        ai.alt_cd = ai.alt_cd.max(ATTACK_GAP);
    }
}

/// Push overlapping monsters apart so groups don't stack on one spot.
pub fn separate_monsters(run: &mut Run) {
    let n = run.monsters.len();
    for i in 0..n {
        if !run.monsters[i].alive || run.monsters[i].speed <= 0.0 || run.monsters[i].dormant || run.monsters[i].hiding || run.monsters[i].effects.no_move() || super::behaviour::role(&run.monsters[i]) == super::behaviour::Role::Waiting {
            continue; // a creature waiting where it was placed, or held (asleep, petrified, frozen, entangled), stays there
        }
        for j in 0..n {
            if i == j || !run.monsters[j].alive {
                continue;
            }
            let (a, b) = (run.monsters[i].pos, run.monsters[j].pos);
            let min = run.monsters[i].radius + run.monsters[j].radius;
            let d2 = a.dist2(b);
            if d2 < min * min && d2 > 1e-6 {
                let d = d2.sqrt();
                let push = (a - b) * ((min - d) / d * 0.5);
                let (r, mover) = (run.monsters[i].radius, run.monsters[i].mover);
                let solids = run.solids_for(mover, None);
                let (x, y) = move_box(&run.layout.map, a.x, a.y, push.x.clamp(-2.0, 2.0), push.y.clamp(-2.0, 2.0), r, mover, &solids);
                run.monsters[i].pos = Vec2::new(x, y);
            }
        }
    }
}

/// 4-directional A* on the tiles this mover can walk. Returns waypoints
/// (tile centers), excluding the start tile.
pub fn astar(map: &Map, from: Vec2, to: Vec2, max_nodes: usize, mover: Mover) -> Option<Vec<Vec2>> {
    astar_clear(map, from, to, max_nodes, mover, false, &HashSet::new())
}

/// A* as above; with `clear`, tiles next to anything this mover cannot enter
/// cost extra, so figures wider than a tile keep their distance where they can.
fn astar_clear(map: &Map, from: Vec2, to: Vec2, max_nodes: usize, mover: Mover, clear: bool, blocked: &HashSet<(i32, i32)>) -> Option<Vec<Vec2>> {
    let near_blocked = |x: i32, y: i32| (-1..=1).any(|dy| (-1..=1).any(|dx| map.blocks(x + dx, y + dy, mover)));
    let start = Map::tile_of(from);
    let goal = Map::tile_of(to);
    if map.blocks(goal.0, goal.1, mover) {
        return None;
    }
    let h = |p: (i32, i32)| (p.0 - goal.0).abs() + (p.1 - goal.1).abs();
    let mut open = BinaryHeap::new();
    let mut came: HashMap<(i32, i32), (i32, i32)> = HashMap::new();
    let mut g: HashMap<(i32, i32), i32> = HashMap::new();
    g.insert(start, 0);
    open.push(Reverse((h(start), start)));
    let mut expanded = 0;
    while let Some(Reverse((_, cur))) = open.pop() {
        if cur == goal {
            let mut path = vec![to];
            let mut c = cur;
            while let Some(&prev) = came.get(&c) {
                if prev == start {
                    break;
                }
                path.push(Map::center_of(prev.0, prev.1));
                c = prev;
            }
            path.reverse();
            return Some(path);
        }
        expanded += 1;
        if expanded > max_nodes {
            return None;
        }
        let cg = g[&cur];
        for (dx, dy) in [(1, 0), (-1, 0), (0, 1), (0, -1)] {
            let nb = (cur.0 + dx, cur.1 + dy);
            if map.blocks(nb.0, nb.1, mover) || (blocked.contains(&nb) && nb != goal) {
                continue;
            }
            // Tiles beside a barrel are a tight squeeze for a wide body only: go around when there is room.
            let squeeze = clear && nb != goal && (-1..=1).any(|dy| (-1..=1).any(|dx| blocked.contains(&(nb.0 + dx, nb.1 + dy))));
            // A wade is slow and cannot be rested in: worth it only against a clearly longer way round.
            let wade = if mover == Mover::Breathless && map.get(nb.0, nb.1) == crate::dungeon::Tile::DeepWater as u8 { 3 } else { 0 };
            let ng = cg + wade + if squeeze { 8 } else if clear && nb != goal && near_blocked(nb.0, nb.1) { 5 } else { 1 };
            if g.get(&nb).map_or(true, |&old| ng < old) {
                g.insert(nb, ng);
                came.insert(nb, cur);
                open.push(Reverse((ng + h(nb), nb)));
            }
        }
    }
    None
}

#[cfg(test)]
pub(crate) mod tests {
    use super::super::tests::{test_run, test_run_seed};
    use crate::defs::abilities::AbilityId;
    use super::*;
    use super::targets::Side;
    use crate::defs::damage::Damage;
    use crate::defs::kinds::EntityKind;
    use crate::dungeon::Tile;
    use crate::protocol::{BossId, ClassId, Ev};
    use crate::defs::smarts::Smart;

    #[test]
    fn an_airborne_monster_crosses_a_chasm_and_stops_at_a_wall() {
        let mut run = test_run(&[ClassId::Paladin], BossId::FireDemon);
        crate::run::levels::boss::start(&mut run);
        run.objects.clear();
        let bi = run.monsters.iter().position(|m| m.is_boss).unwrap();
        let (tx, ty) = Map::tile_of(run.level.boss().unwrap().arena.center_px());
        // A strip of floor, five tiles long, with the tile two from the west end painted over.
        let strip = |run: &mut Run, middle: Tile| {
            for dy in -1..=1 {
                for dx in 0..5 {
                    run.layout.map.set(tx + dx, ty + dy, if dx == 2 { middle } else { Tile::Floor });
                }
            }
        };
        let walk = |run: &mut Run, airborne: bool| -> f64 {
            let m = &mut run.monsters[bi];
            m.mover = Mover::Enemy;
            m.radius = 6.0;
            m.airborne = airborne;
            m.pos = Map::center_of(tx, ty);
            for _ in 0..200 {
                move_toward(run, bi, Map::center_of(tx + 4, ty), 120.0, crate::run::DT);
            }
            run.monsters[bi].pos.x
        };
        let across = Map::center_of(tx + 3, ty).x;
        strip(&mut run, Tile::Chasm);
        assert!(walk(&mut run, false) < Map::center_of(tx + 2, ty).x - TILE / 2.0, "grounded, the chasm stops it");
        assert!(walk(&mut run, true) > across, "airborne, it crosses the chasm");
        strip(&mut run, Tile::Wall);
        assert!(walk(&mut run, false) < Map::center_of(tx + 2, ty).x - TILE / 2.0, "grounded, the wall stops it");
        assert!(walk(&mut run, true) < Map::center_of(tx + 2, ty).x - TILE / 2.0, "airborne, the wall stops it too");
    }

    #[test]
    fn wide_bosses_reach_every_spot_of_their_hall_around_the_chasms() {
        for seed in 0..24u64 {
            for boss in [BossId::FireDemon, BossId::RedDragon, BossId::WhiteDragon] {
                let mut run = test_run_seed(&[ClassId::Paladin], boss, seed);
                crate::run::levels::boss::start(&mut run);
                let bi = run.monsters.iter().position(|m| m.is_boss).unwrap();
                let r = run.level.boss().unwrap().arena;
                let home = r.center_px();
                let speed = run.monsters[bi].speed;
                for (x, y) in (r.y..r.y + r.h).flat_map(|y| (r.x..r.x + r.w).map(move |x| (x, y))).filter(|(x, y)| (x + y) % 3 == 0) {
                    if !run.layout.map.safe(x, y) {
                        continue;
                    }
                    let goal = Map::center_of(x, y);
                    run.monsters[bi].pos = home;
                    run.monsters[bi].ai.path.clear();
                    // Close enough to fight: a pocket by a wall-side chasm may keep a wide boss a little off.
                    let near = run.monsters[bi].radius + 2.0 * TILE;
                    // 40 s: the dragons walk 34 px/s through a 38 x 28 hall (the demon 50 px/s through 26 x 20).
                    for _ in 0..(40.0 / super::super::DT) as usize {
                        if run.monsters[bi].pos.dist(goal) < near {
                            break;
                        }
                        // A boss walks facing where it goes (walking off the facing is slow).
                        let next = run.monsters[bi].ai.path.first().copied().unwrap_or(goal);
                        super::super::tests::face(&mut run, bi, next);
                        path_toward(&mut run, bi, goal, speed, super::super::DT);
                    }
                    let at = run.monsters[bi].pos;
                    assert!(at.dist(goal) < near, "seed {seed} {boss:?}: stuck at {at:?} on the way to {goal:?}");
                }
            }
        }
    }

    #[test]
    fn a_demons_claw_burns_a_fifth_of_its_damage() {
        use crate::defs::damage::{DamageType, Resistances};
        let hit = |res: Resistances| {
            let mut run = test_run(&[ClassId::Paladin], BossId::FireDemon);
            run.players[0].res = res;
            let hp = run.players[0].hp;
            let ppos = run.players[0].pos();
            let id = run.spawn_enemy(EnemyType::Chort, ppos - Vec2::new(12.0, 0.0), None);
            let mi = run.monster_idx(id).unwrap();
            perform_attack(&mut run, mi, Creature::Player(0), false, None);
            hp - run.players[0].hp
        };
        assert!((hit(Resistances::NONE) - 9.0).abs() < 1e-9);
        assert!((hit(Resistances::of(&[(DamageType::Heat, 1.0)])) - 9.0 * 0.8).abs() < 1e-9, "the heat fifth is shrugged off");
    }

    #[test]
    fn an_archer_punches_a_hero_in_reach() {
        let mut run = test_run(&[ClassId::Paladin], BossId::FireDemon);
        run.monsters.retain(|m| m.is_boss || m.owner.is_some());
        let ppos = run.players[0].pos();
        let id = run.spawn_enemy(EnemyType::GoblinArcher, ppos - Vec2::new(10.0, 0.0), None);
        let mi = run.monster_idx(id).unwrap();
        run.monsters[mi].ai.cd = 0.0;
        run.monsters[mi].ai.alt_cd = 0.0;
        run.projectiles.clear();
        let hp = run.players[0].hp;
        let mut first = None;
        for _ in 0..120 {
            run.step();
            if first.is_none() {
                first = run.monsters[mi].ai.windup.map(|w| w.alt);
            }
            if run.players[0].hp < hp {
                break;
            }
        }
        assert_eq!(first, Some(true), "the first wind-up is the melee alt");
        assert!(run.players[0].hp < hp, "the punch lands");
        assert!(run.projectiles.is_empty(), "no arrow is shot");
    }

    #[test]
    fn only_strong_melee_pushes() {
        let pushes = |t: EnemyType, alt: bool| {
            let mut run = test_run(&[ClassId::Paladin], BossId::FireDemon);
            let ppos = run.players[0].pos();
            let id = run.spawn_enemy(t, ppos - Vec2::new(12.0, 0.0), None);
            let mi = run.monster_idx(id).unwrap();
            perform_attack(&mut run, mi, Creature::Player(0), alt, None);
            // A slam lands after its wind-up.
            while run.monsters[mi].slam.is_some() {
                tick_monster_slam(&mut run, mi, crate::run::DT);
            }
            run.players[0].mv.knocked()
        };
        assert!(pushes(EnemyType::OrcWarrior, false));
        assert!(pushes(EnemyType::Ogre, false), "ogre club");
        assert!(pushes(EnemyType::Ogre, true), "ogre slam");
        assert!(pushes(EnemyType::Chort, false), "chort claw");
        assert!(!pushes(EnemyType::Chort, true), "chort fire bolt");
        assert!(!pushes(EnemyType::Imp, true), "imp claw");
        assert!(!pushes(EnemyType::SkeletonWarrior, false));
        assert!(!pushes(EnemyType::OrcArcher, false));
    }

    #[test]
    fn enemy_ignores_player_without_line_of_sight() {
        const SIGHT: Sight = Sight { vision: 7.5, darkvision: 1.0, cone: 150.0, neck: 80.0 };
        // The viewer stands east of the hero, looking west.
        const WEST: f64 = std::f64::consts::PI;
        let mut run = test_run(&[ClassId::ElvenRanger], BossId::FireDemon);
        let ppos = run.players[0].pos();
        // Open line of sight: seen.
        assert!(find_visible_hero(&run, ppos + Vec2::new(40.0, 0.0), SIGHT, WEST, Side::Hostile).is_some());
        // A hero on the enemies' own side is no foe: not looked for.
        run.players[0].side = Side::Hostile;
        assert!(find_visible_hero(&run, ppos + Vec2::new(40.0, 0.0), SIGHT, WEST, Side::Hostile).is_none());
        run.players[0].side = Side::Friendly;
        // Wall in between: not seen.
        let (tx, ty) = Map::tile_of(ppos);
        for dy in -3..=3 {
            run.layout.map.set(tx + 1, ty + dy, Tile::Wall);
        }
        assert!(find_visible_hero(&run, ppos + Vec2::new(40.0, 0.0), SIGHT, WEST, Side::Hostile).is_none());
        // Out of sight radius: not seen.
        assert!(find_visible_hero(&run, ppos + Vec2::new(-200.0, 0.0), SIGHT, 0.0, Side::Hostile).is_none());
    }

    #[test]
    fn enemy_never_attacks_unseen_player() {
        let mut run = test_run(&[ClassId::Paladin], BossId::FireDemon);
        let ppos = run.players[0].pos();
        run.monsters.retain(|m| m.is_boss || m.owner.is_some());
        let mi_pos = ppos + Vec2::new(30.0, 0.0);
        run.spawn_enemy(EnemyType::GoblinArcher, mi_pos, None);
        let (tx, ty) = Map::tile_of(ppos);
        for dy in -4..=4 {
            run.layout.map.set(tx + 1, ty + dy, Tile::Wall);
        }
        let hp = run.players[0].hp;
        for _ in 0..300 {
            run.step();
        }
        assert_eq!(run.players[0].hp, hp, "no damage through walls");
        assert!(run.projectiles.is_empty());
    }

    #[test]
    fn demon_dungeon_has_demons_instead_of_skeletons() {
        let count = |run: &Run, t: EnemyType| run.monsters.iter().filter(|m| m.etype == Some(t)).count();
        let lich = test_run(&[ClassId::Wizard], BossId::Lich);
        let demon = test_run(&[ClassId::Wizard], BossId::FireDemon);
        // Same seed, same map and spawn spots: only the enemy types differ.
        assert_eq!(lich.layout.spawns.len(), demon.layout.spawns.len());
        assert!(count(&lich, EnemyType::SkeletonArcher) + count(&lich, EnemyType::SkeletonWarrior) > 0, "seed has skeletons");
        assert_eq!(count(&demon, EnemyType::Imp), count(&lich, EnemyType::SkeletonArcher));
        assert_eq!(count(&demon, EnemyType::Chort), count(&lich, EnemyType::SkeletonWarrior));
        assert_eq!(count(&demon, EnemyType::Summoner), count(&lich, EnemyType::Necromancer));
        for t in [EnemyType::SkeletonArcher, EnemyType::SkeletonWarrior, EnemyType::Necromancer] {
            assert_eq!(count(&demon, t), 0, "{t:?} in the demon's dungeon");
        }
        for t in [EnemyType::Imp, EnemyType::Chort, EnemyType::Summoner] {
            assert_eq!(count(&lich, t), 0, "{t:?} outside the demon's dungeon");
        }
    }

    /// Open floor around player 0, so test monsters always see it.
    pub(crate) fn open_floor(run: &mut Run) {
        run.lights.fill(); // these tests are not about darkness
        let (tx, ty) = Map::tile_of(run.players[0].pos());
        for y in ty - 3..=ty + 3 {
            for x in tx - 8..=tx + 8 {
                run.layout.map.set(x, y, Tile::Floor);
            }
        }
    }

    /// A lone monster of type `t` at `off` from player 0, attacks ready.
    /// Returns which attack its first wind-up leads to (`Some(alt)`).
    fn first_windup(t: EnemyType, off: Vec2) -> Option<bool> {
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        open_floor(&mut run);
        let ppos = run.players[0].pos();
        run.monsters.retain(|m| m.is_boss);
        let id = run.spawn_enemy(t, ppos + off, None);
        let mi = run.monster_idx(id).unwrap();
        run.monsters[mi].ai.cd = 0.0;
        run.monsters[mi].ai.alt_cd = 0.0;
        crate::run::tests::face(&mut run, mi, ppos);
        tick_monster(&mut run, mi, 1.0 / 60.0);
        run.monsters[mi].ai.windup.map(|w| w.alt)
    }

    #[test]
    fn imp_claws_up_close_and_shoots_from_afar() {
        assert_eq!(first_windup(EnemyType::Imp, Vec2::new(12.0, 0.0)), Some(true), "claw");
        assert_eq!(first_windup(EnemyType::Imp, Vec2::new(80.0, 0.0)), Some(false), "fire bolt");
    }

    #[test]
    fn chort_claws_up_close_and_throws_bolts_from_afar() {
        assert_eq!(first_windup(EnemyType::Chort, Vec2::new(12.0, 0.0)), Some(false), "claw");
        assert_eq!(first_windup(EnemyType::Chort, Vec2::new(30.0, 0.0)), None, "too close for a bolt, too far for a claw");
        assert_eq!(first_windup(EnemyType::Chort, Vec2::new(80.0, 0.0)), Some(true), "fire bolt");
    }

    /// Players 0.. stand at `offs` from a lone ogre on open floor, attacks ready.
    pub(crate) fn ogre_among(offs: &[Vec2]) -> (Run, usize) {
        let classes = vec![ClassId::Paladin; offs.len()];
        let mut run = test_run(&classes, BossId::Lich);
        open_floor(&mut run);
        let at = run.players[0].pos();
        run.monsters.retain(|m| m.is_boss);
        let id = run.spawn_enemy(EnemyType::Ogre, at, None);
        let mi = run.monster_idx(id).unwrap();
        for (p, off) in run.players.iter_mut().zip(offs) {
            p.mv.x = at.x + off.x;
            p.mv.y = at.y + off.y;
        }
        run.monsters[mi].ai.cd = 0.0;
        run.monsters[mi].ai.alt_cd = 0.0;
        (run, mi)
    }

    /// The radius of the ogre's Ground Slam.
    pub(crate) fn slam_radius() -> f64 {
        crate::sheet::kit_for(crate::sheet::KitSource::Enemy(EnemyType::Ogre), &crate::defs::enemies::attr_sources(EnemyType::Ogre).total(), &[]).get(ab::AbilityId::GroundSlam).unwrap().radius
    }

    #[test]
    fn ogre_slams_a_crowd_and_clubs_a_lone_hero() {
        let (mut run, mi) = ogre_among(&[Vec2::new(20.0, 0.0), Vec2::new(-16.0, 8.0)]);
        tick_monster(&mut run, mi, 1.0 / 60.0);
        assert!(run.monsters[mi].slam.is_some() && run.monsters[mi].ai.windup.is_none(), "two heroes near: slam (its wind-up runs in the use)");
        assert_eq!(run.monsters[mi].anim, Anim::Slam, "the slam has its own telegraph");

        let (mut run, mi) = ogre_among(&[Vec2::new(20.0, 0.0)]);
        tick_monster(&mut run, mi, 1.0 / 60.0);
        assert_eq!(run.monsters[mi].ai.windup.map(|w| w.alt), Some(false), "one hero, club ready: club");
        assert!(run.monsters[mi].slam.is_none());

        let (mut run, mi) = ogre_among(&[Vec2::new(20.0, 0.0)]);
        run.monsters[mi].ai.cd = 1.0;
        tick_monster(&mut run, mi, 1.0 / 60.0);
        assert!(run.monsters[mi].slam.is_some(), "one hero while the club recovers: slam");
    }

    #[test]
    fn ogre_slam_hits_and_pushes_every_hero_in_reach_away_from_it() {
        let r = slam_radius();
        let (mut run, mi) = ogre_among(&[Vec2::new(20.0, 0.0), Vec2::new(0.0, -(r - 2.0)), Vec2::new(-(r + 6.0), 0.0)]);
        let hp: Vec<f64> = run.players.iter().map(|p| p.hp).collect();
        run.events.clear();
        perform_attack(&mut run, mi, Creature::Player(0), true, None);
        assert!(run.players.iter().zip(&hp).all(|(p, &h)| p.hp == h), "nothing lands during the wind-up");
        while run.monsters[mi].slam.is_some() {
            tick_monster_slam(&mut run, mi, crate::run::DT);
        }
        let p = &run.players;
        assert!(p[0].hp < hp[0] && p[0].mv.knock_vx > 0.0 && p[0].mv.knock_vy.abs() < 1e-9, "east hero pushed east");
        assert!(p[1].hp < hp[1] && p[1].mv.knock_vy < 0.0 && p[1].mv.knock_vx.abs() < 1e-9, "north hero pushed north");
        assert!(p[2].hp == hp[2] && !p[2].mv.knocked(), "hero outside the radius is spared");
        assert!(run.events.iter().any(|e| matches!(e.0, Ev::Boom { k: 5, .. })), "shockwave event");
        assert!(run.monsters[mi].ai.alt_cd > 1.0, "slam cooldown started");
    }

    #[test]
    fn ogre_slam_lights_barrels_in_its_radius() {
        use crate::run::objects::{Barrel, ObjState};
        let r = slam_radius();
        let (mut run, mi) = ogre_among(&[Vec2::new(20.0, 0.0)]);
        run.objects.retain(|o| o.kind != EntityKind::Barrel);
        let at = run.monsters[mi].pos;
        run.spawn_object(EntityKind::Barrel, at + Vec2::new(0.0, r), ObjState::Barrel(Barrel::new()));
        run.spawn_object(EntityKind::Barrel, at + Vec2::new(0.0, -(r + 10.0)), ObjState::Barrel(Barrel::new()));
        perform_attack(&mut run, mi, Creature::Player(0), true, None);
        while run.monsters[mi].slam.is_some() {
            tick_monster_slam(&mut run, mi, crate::run::DT);
        }
        let lit: Vec<bool> = run.objects.iter().filter(|o| o.kind == EntityKind::Barrel).map(|o| matches!(&o.state, ObjState::Barrel(b) if b.fuse.is_some())).collect();
        assert_eq!(lit, vec![true, false], "the slam lights the barrel in its radius, not the one outside");
    }

    #[test]
    fn a_sleeping_monster_is_not_pushed_apart() {
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        open_floor(&mut run);
        let at = run.players[0].pos() + Vec2::new(100.0, 0.0);
        run.monsters.retain(|m| m.is_boss);
        let a = run.spawn_enemy(EnemyType::Chort, at, None);
        let b = run.spawn_enemy(EnemyType::Chort, at + Vec2::new(2.0, 0.0), None);
        let (a, b) = (run.monster_idx(a).unwrap(), run.monster_idx(b).unwrap());
        run.apply_effect(Creature::Monster(a), EffectKind::Sleep, Some(5.0));
        let (pa, pb) = (run.monsters[a].pos, run.monsters[b].pos);
        separate_monsters(&mut run);
        assert_eq!(run.monsters[a].pos, pa, "the sleeper stays");
        assert_ne!(run.monsters[b].pos, pb, "the awake one is pushed");
    }

    #[test]
    fn alt_attack_uses_its_own_cooldown_and_projectile() {
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        open_floor(&mut run);
        let ppos = run.players[0].pos();
        run.monsters.retain(|m| m.is_boss);
        let id = run.spawn_enemy(EnemyType::Chort, ppos + Vec2::new(80.0, 0.0), None);
        let mi = run.monster_idx(id).unwrap();
        run.monsters[mi].ai.alt_cd = 0.0;
        crate::run::tests::face(&mut run, mi, ppos);
        for _ in 0..60 {
            tick_monster(&mut run, mi, 1.0 / 60.0);
            if !run.projectiles.is_empty() {
                break;
            }
        }
        assert_eq!(run.projectiles.len(), 1);
        assert_eq!(run.projectiles[0].kind, EntityKind::FireBolt);
        let ai = &run.monsters[mi].ai;
        assert!(ai.alt_cd >= 2.0, "bolt cooldown started");
        assert!(ai.cd < 1.0, "claw cooldown untouched (only the short gap)");
    }

    /// A run with a necromancer 60 px from the hero and nothing else but the boss.
    fn necro_in_sight() -> (Run, u32, usize) {
        let mut run = test_run(&[ClassId::Wizard], BossId::FireDemon);
        open_floor(&mut run);
        let ppos = run.players[0].pos();
        run.monsters.retain(|m| m.is_boss || m.owner.is_some());
        let id = run.spawn_enemy(EnemyType::Necromancer, ppos + Vec2::new(60.0, 0.0), None);
        let mi = run.monster_idx(id).unwrap();
        crate::run::tests::face(&mut run, mi, ppos);
        (run, id, mi)
    }

    fn raised(run: &Run, id: u32) -> usize {
        run.monsters.iter().filter(|m| m.owner == Some(id) && m.alive).count()
    }

    #[test]
    fn a_necromancer_that_sees_a_hero_winds_up_then_raises() {
        let (mut run, id, mi) = necro_in_sight();
        tick_monster(&mut run, mi, 1.0 / 60.0);
        assert!(matches!(run.monsters[mi].ai.cast, Some((AbilityId::RaiseDead, _))));
        assert_eq!(run.monsters[mi].anim, Anim::Summon);
        assert_eq!(raised(&run, id), 0);
        let mut ticks = 0;
        while run.monsters[mi].ai.cast.is_some() {
            tick_monster(&mut run, mi, 1.0 / 60.0);
            ticks += 1;
        }
        assert!((41..=43).contains(&ticks), "0.7 s of wind-up: {ticks} ticks");
        assert_eq!(raised(&run, id), 2);
        assert_eq!(run.monsters[mi].anim, Anim::Cast);
        assert!(run.monsters[mi].aim.cos() < 0.0, "still facing the hero, to its west: {}", run.monsters[mi].aim);
    }

    #[test]
    fn a_necromancer_at_its_limit_does_not_wind_up_a_raise() {
        let (mut run, id, mi) = necro_in_sight();
        let pos = run.monsters[mi].pos;
        for t in [EnemyType::RaisedSkeleton, EnemyType::RaisedArcher, EnemyType::RaisedSkeleton, EnemyType::RaisedArcher] {
            run.spawn_enemy(t, pos, Some(id));
        }
        let mut aimed = false;
        // Past its short opening gap, so it has time to start a shot.
        for _ in 0..120 {
            tick_monster(&mut run, mi, 1.0 / 60.0);
            assert_eq!(run.monsters[mi].ai.cast, None);
            aimed |= run.monsters[mi].ai.windup.is_some();
        }
        assert!(aimed, "it winds up a shot instead");
        assert_eq!(raised(&run, id), 4);
    }

    #[test]
    fn a_necromancer_killed_during_the_wind_up_raises_nothing() {
        let (mut run, id, mi) = necro_in_sight();
        tick_monster(&mut run, mi, 1.0 / 60.0);
        assert!(run.monsters[mi].ai.cast.is_some());
        run.kill_monster(mi);
        for _ in 0..60 {
            run.step();
        }
        assert_eq!(raised(&run, id), 0);
    }

    /// A necromancer 0.5 s into its wind-up (0.2 s left), then `kind` applied for a second. Once the
    /// effect has lapsed the wind-up must start over (or not be running), never resume where it was.
    fn crowd_control_cancels_the_raise(kind: EffectKind, still: fn(&crate::run::entities::Monster) -> bool) {
        let (mut run, id, mi) = necro_in_sight();
        tick_monster(&mut run, mi, 1.0 / 60.0);
        for _ in 0..30 {
            tick_monster(&mut run, mi, 1.0 / 60.0);
        }
        assert!(run.monsters[mi].ai.cast.is_some());
        run.monsters[mi].effects.add(kind, 1.0);
        let mut steps = 0;
        while still(&run.monsters[mi]) {
            run.step();
            steps += 1;
            assert!(steps < 200);
        }
        assert_eq!(raised(&run, id), 0, "nothing raised by the old wind-up");
        let left = run.monsters[mi].ai.cast.map(|(_, t)| t);
        assert!(left.map_or(true, |t| t > 0.6), "no wind-up resumed: {left:?}");
    }

    #[test]
    fn a_frozen_necromancer_loses_its_wind_up() {
        crowd_control_cancels_the_raise(EffectKind::Frozen, |m| m.effects.no_act());
    }

    #[test]
    fn a_frightened_necromancer_loses_its_wind_up() {
        crowd_control_cancels_the_raise(EffectKind::Fear, |m| m.effects.fear_from().is_some());
    }

    #[test]
    fn astar_keeps_enemies_out_of_terrain() {
        let mut m = Map::new(12, 12);
        for y in 1..11 {
            for x in 1..11 {
                m.set(x, y, Tile::Floor);
            }
        }
        for y in 1..10 {
            m.set(5, y, Tile::Lava);
            m.set(7, y, Tile::Chasm);
        }
        let (from, to) = (Map::center_of(2, 2), Map::center_of(6, 2));
        let around = |p: &Vec<Vec2>| p.iter().any(|w| Map::tile_of(*w).1 >= 10);
        assert!(around(&astar(&m, from, to, 1000, Mover::Enemy).unwrap()), "enemies go around lava");
        assert!(!around(&astar(&m, from, to, 1000, Mover::Demon).unwrap()), "demons walk through lava");
        let past = Map::center_of(9, 2);
        assert!(around(&astar(&m, from, past, 1000, Mover::Demon).unwrap()), "demons go around chasms");
    }

    #[test]
    fn a_skeleton_paths_through_deep_water_but_never_stops_in_it() {
        // A wall column at x = 5 with one deep tile at (5, 2); `gap` rows of floor open the way round.
        let wall = |gap_from: i32| {
            let mut m = Map::new(12, 14);
            for y in 1..13 {
                for x in 1..11 {
                    m.set(x, y, Tile::Floor);
                }
            }
            for y in 1..gap_from {
                m.set(5, y, Tile::Wall);
            }
            m.set(5, 2, Tile::DeepWater);
            m
        };
        let (from, to) = (Map::center_of(2, 2), Map::center_of(8, 2));
        let wades = |p: &Vec<Vec2>| p.iter().any(|w| Map::tile_of(*w) == (5, 2));
        // The dry way round is much longer: through the moat.
        let far = wall(12);
        let p = astar(&far, from, to, 1000, Mover::Breathless).unwrap();
        assert!(wades(&p), "wades the moat");
        assert!(!far.can_stop(5, 2, Mover::Breathless), "but never rests in it");
        assert!(astar(&far, from, to, 1000, Mover::Enemy).is_some_and(|p| !wades(&p)), "an ordinary enemy goes round");
        // The way round is one step shorter than the wade: round.
        let near = wall(3);
        assert!(!wades(&astar(&near, from, to, 1000, Mover::Breathless).unwrap()), "round when it is shorter");
    }

    #[test]
    fn a_monster_without_an_enemy_type_fights_with_its_kit() {
        use crate::defs::items::ItemId;
        use crate::sheet::{monster_kit, Body};
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        open_floor(&mut run);
        run.monsters.retain(|m| m.is_boss);
        let hero = run.players[0].pos();
        let id = run.spawn_enemy(EnemyType::OrcWarrior, hero + Vec2::new(30.0, 0.0), None);
        let mi = run.monster_idx(id).unwrap();
        crate::run::tests::face(&mut run, mi, hero);
        // The wolf's kit with Pounce taken out.
        let (attrs, radius) = (run.monsters[mi].base.sources.total(), run.monsters[mi].radius);
        let m = &mut run.monsters[mi];
        m.etype = None;
        m.base_ai = BaseAi::Melee;
        m.kit = monster_kit(&[ab::AbilityId::Bite], &attrs, &[ItemId::BeastBite], Body::of(radius), &[]);
        let (hp, before, speed) = (run.players[0].hp, run.monsters[mi].pos, run.monsters[mi].base.speed);
        let dt = crate::run::DT;
        tick_monster(&mut run, mi, dt);
        let moved = run.monsters[mi].pos.dist(before);
        assert!((moved - speed * dt).abs() < 1e-6, "it walked at base.speed: {moved} vs {}", speed * dt);
        for _ in 0..(3.0 / dt) as usize {
            tick_monster(&mut run, mi, dt);
        }
        assert!(run.players[0].hp < hp, "the bite landed");
    }

    #[test]
    fn chase_picks_pathfind_for_escorts_and_wide_figures() {
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        open_floor(&mut run);
        run.monsters.retain(|m| m.is_boss);
        let at = run.players[0].pos();
        let spawn = |run: &mut Run, t: EnemyType| {
            let id = run.spawn_enemy(t, at + Vec2::new(40.0, 0.0), None);
            run.monster_idx(id).unwrap()
        };
        let (orc, archer, ogre, knight) = (spawn(&mut run, EnemyType::OrcWarrior), spawn(&mut run, EnemyType::GoblinArcher), spawn(&mut run, EnemyType::Ogre), spawn(&mut run, EnemyType::Knight));
        let wolf = crate::run::wolf::spawn_wolf(&mut run, 0);
        let wolf = run.monster_idx(wolf).unwrap();
        run.monsters[knight].side = Side::Neutral;
        assert_eq!(chase_of(&run, knight, at), Chase::Straight, "the unrecruited knight");
        let hero = run.players[0].id;
        let m = &mut run.monsters[knight];
        m.side = Side::Friendly;
        m.companion = Some(crate::run::entities::Companion { escort: &crate::defs::companions::KNIGHT_ESCORT, leader: hero, recruiter: hero, summoned: false, prey: None, following: false, reach_t: 0.0 });
        assert_eq!(chase_of(&run, knight, at), Chase::Pathfind, "the recruited knight");
        assert_eq!(chase_of(&run, wolf, at), Chase::Pathfind, "the wolf");
        assert_eq!(chase_of(&run, ogre, at), Chase::Pathfind, "a wide figure");
        assert_eq!(chase_of(&run, orc, at), Chase::Straight);
        assert_eq!(chase_of(&run, archer, at), Chase::Straight);
    }

    /// An orc at the left of a 13-tile row of open floor and the goal at its right, with `tile` in a 3 x 5 block between.
    fn across(tile: Tile) -> (Run, usize, Vec2) {
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        open_floor(&mut run);
        run.monsters.retain(|m| m.is_boss);
        let (tx, ty) = Map::tile_of(run.players[0].pos());
        for y in ty - 2..=ty + 2 {
            for x in tx - 1..=tx + 1 {
                run.layout.map.set(x, y, tile);
            }
        }
        let from = Map::center_of(tx - 6, ty);
        let id = run.spawn_enemy(EnemyType::OrcWarrior, from, None);
        let mi = run.monster_idx(id).unwrap();
        (run, mi, Map::center_of(tx + 6, ty))
    }

    /// Chase for `secs`; false if the monster ever stood on `tile`.
    fn chase_for(run: &mut Run, mi: usize, goal: Vec2, tile: Tile, secs: f64) -> bool {
        let dt = crate::run::DT;
        let speed = run.monsters[mi].base.speed;
        for _ in 0..(secs / dt) as usize {
            chase_step(run, mi, goal, speed, dt);
            let (x, y) = Map::tile_of(run.monsters[mi].pos);
            if run.layout.map.get(x, y) == tile as u8 {
                return false;
            }
        }
        true
    }

    #[test]
    fn a_straight_chaser_walks_round_a_pool() {
        let (mut run, mi, goal) = across(Tile::DeepWater);
        assert!(chase_for(&mut run, mi, goal, Tile::DeepWater, 6.0), "never stood in the water");
        assert!(run.monsters[mi].pos.dist(goal) < 2.0 * TILE, "got to the far side");
    }

    #[test]
    fn the_same_round_a_chasm_and_round_lava() {
        let (mut run, mi, goal) = across(Tile::Chasm);
        assert!(chase_for(&mut run, mi, goal, Tile::Chasm, 6.0) && run.monsters[mi].pos.dist(goal) < 2.0 * TILE, "round the chasm");
        let (mut run, mi, goal) = across(Tile::Lava);
        assert!(chase_for(&mut run, mi, goal, Tile::Lava, 6.0) && run.monsters[mi].pos.dist(goal) < 2.0 * TILE, "round the lava");
        run.monsters[mi].mover = Mover::Demon;
        assert_eq!(chase_of(&run, mi, goal), Chase::Straight, "a demon walks through the lava");
    }

    #[test]
    fn chase_of_is_straight_while_the_line_is_free_and_again_after() {
        let (mut run, mi, goal) = across(Tile::DeepWater);
        let (tx, ty) = Map::tile_of(run.players[0].pos());
        assert_eq!(chase_of(&run, mi, Map::center_of(tx - 3, ty)), Chase::Straight, "in the open");
        assert_eq!(chase_of(&run, mi, goal), Chase::Pathfind, "with the pool between");
        run.monsters[mi].pos = Map::center_of(tx + 3, ty);
        assert_eq!(chase_of(&run, mi, goal), Chase::Straight, "past it");
    }

    #[test]
    fn a_wall_does_not_trigger_the_path() {
        let (run, mi, goal) = across(Tile::Wall);
        assert_eq!(chase_of(&run, mi, goal), Chase::Straight);
    }

    #[test]
    fn a_ghost_and_a_dashing_creature_never_trigger_it() {
        let (mut run, mi, goal) = across(Tile::DeepWater);
        run.monsters[mi].mover = Mover::Incorporeal;
        assert_eq!(chase_of(&run, mi, goal), Chase::Straight, "a ghost");
        run.monsters[mi].mover = Mover::Enemy;
        run.monsters[mi].airborne = true;
        assert_eq!(chase_of(&run, mi, goal), Chase::Straight, "a dash");
    }

    #[test]
    fn with_no_way_it_walks_to_the_bank_and_searches_once() {
        let (mut run, mi, _) = across(Tile::DeepWater);
        let (tx, ty) = Map::tile_of(run.players[0].pos());
        // The goal on an island: a ring of water round it.
        for y in ty - 1..=ty + 1 {
            for x in tx + 5..=tx + 7 {
                run.layout.map.set(x, y, Tile::DeepWater);
            }
        }
        run.layout.map.set(tx + 6, ty, Tile::Floor);
        let goal = Map::center_of(tx + 6, ty);
        let (dt, speed, before) = (crate::run::DT, run.monsters[mi].base.speed, run.monsters[mi].pos);
        chase_step(&mut run, mi, goal, speed, dt);
        assert_eq!(run.monsters[mi].ai.path, vec![goal], "it presses on at the goal");
        assert!(run.monsters[mi].pos.x > before.x, "toward the bank");
        let t = run.monsters[mi].ai.repath_t;
        chase_step(&mut run, mi, goal, speed, dt);
        assert_eq!(run.monsters[mi].ai.path, vec![goal], "no new search");
        assert!(run.monsters[mi].ai.repath_t < t && t > 0.5, "the timer runs, a search every 0.6 s");
    }

    /// The whole tick, not only `chase_step`: seeing the foe every tick must not throw the path away and search again (#361, review).
    #[test]
    fn a_seen_hero_on_an_island_is_searched_for_once_not_every_tick() {
        let (mut run, mi, _) = across(Tile::DeepWater);
        let hero = run.players[0].pos();
        let (tx, ty) = Map::tile_of(hero);
        run.layout.map.set(tx, ty, Tile::Floor);
        crate::run::tests::face(&mut run, mi, hero);
        for _ in 0..12 {
            tick_monster(&mut run, mi, crate::run::DT);
        }
        assert_eq!(run.monsters[mi].ai.state, AiState::Chase);
        assert_eq!(run.monsters[mi].ai.path, vec![hero], "it presses on at the hero");
        assert!(run.monsters[mi].ai.repath_t < 0.6 - 5.0 * crate::run::DT, "one search, then the timer runs: {}", run.monsters[mi].ai.repath_t);
    }

    #[test]
    fn astar_finds_path_around_wall() {
        let mut m = Map::new(12, 12);
        for y in 1..11 {
            for x in 1..11 {
                m.set(x, y, Tile::Floor);
            }
        }
        for y in 1..9 {
            m.set(5, y, Tile::Wall);
        }
        let p = astar(&m, Map::center_of(2, 2), Map::center_of(8, 2), 1000, Mover::Enemy).unwrap();
        assert!(p.iter().any(|w| Map::tile_of(*w).1 >= 9));
    }

    /// Every river seed's crossings: from each clearing's middle to the Floor tile mirrored across the river.
    fn bridge_searches(mut f: impl FnMut(u64, &Map, Vec2, Vec2)) {
        for seed in 1..=100 {
            let (l, w) = crate::dungeon::woodland::generate(seed);
            let Some(r) = &w.river else { continue };
            for c in &w.clearings {
                let (cx, cy) = c.center();
                let line = r.shape.line[cy as usize];
                // a chase never reaches farther than the aggro range: only clearings within 40 tiles of the river
                if (cx as f64 - line).abs() > 40.0 {
                    continue;
                }
                let mx = (2.0 * line).round() as i32 - cx;
                let to = (0..20).flat_map(|d| [mx - d, mx + d]).find(|&x| l.map.get(x, cy) == Tile::Floor as u8).unwrap_or_else(|| panic!("seed {seed}: no Floor near {mx},{cy}"));
                f(seed, &l.map, Map::center_of(cx, cy), Map::center_of(to, cy));
            }
        }
    }

    #[test]
    fn enemies_find_the_bridge() {
        bridge_searches(|seed, map, from, to| {
            assert!(astar(map, from, to, PATH_NODES, Mover::Enemy).is_some(), "seed {seed}: no path from {from:?} to {to:?} within {PATH_NODES} nodes");
        });
    }

    #[test]
    #[ignore]
    fn worst_river_search_time() {
        let mut worst = (std::time::Duration::ZERO, 0, 0);
        bridge_searches(|seed, map, from, to| {
            let t = std::time::Instant::now();
            astar(map, from, to, usize::MAX, Mover::Enemy);
            let dt = t.elapsed();
            // nodes: the smallest cap that still finds it
            let (mut lo, mut hi) = (0, 200_000);
            while lo + 1 < hi {
                let mid = (lo + hi) / 2;
                if astar(map, from, to, mid, Mover::Enemy).is_some() { hi = mid } else { lo = mid }
            }
            worst = (worst.0.max(dt), worst.1.max(hi), worst.2.max(seed as usize));
        });
        println!("worst search {:?}, most nodes needed {}, last seed {}", worst.0, worst.1, worst.2);
    }

    #[test]
    fn a_seen_hero_becomes_the_target() {
        let mut run = test_run(&[ClassId::ElvenRanger], BossId::Lich);
        open_floor(&mut run);
        run.monsters.retain(|m| m.is_boss);
        let id = run.spawn_enemy(EnemyType::OrcWarrior, run.players[0].pos() + Vec2::new(60.0, 0.0), None);
        let mi = run.monster_idx(id).unwrap();
        let hero = run.players[0].pos();
        crate::run::tests::face(&mut run, mi, hero);
        tick_monster(&mut run, mi, 1.0 / 60.0);
        assert_eq!(run.monsters[mi].ai.target, Some(crate::run::entities::Target::Player(run.players[0].id)));
    }

    #[test]
    fn astar_goes_around_tiles_under_barrels() {
        let mut m = Map::new(12, 12);
        for y in 1..11 {
            for x in 1..11 {
                m.set(x, y, Tile::Floor);
            }
        }
        let blocked: std::collections::HashSet<(i32, i32)> = (1..10).map(|y| (5, y)).collect();
        let p = astar_clear(&m, Map::center_of(2, 2), Map::center_of(8, 2), 1000, Mover::Enemy, false, &blocked).unwrap();
        assert!(p.iter().any(|w| Map::tile_of(*w).1 >= 10));
    }

    /// An orc turned into a phantom: the phasing trait and mover a ghost gets from its race.
    pub(crate) fn make_phantom(run: &mut Run, mi: usize) {
        run.monsters[mi].traits.phasing = true;
        run.monsters[mi].mover = Mover::Incorporeal;
    }

    #[test]
    fn phasing_path_goes_straight_through_a_wall() {
        let mut m = Map::new(12, 7);
        for y in 1..6 {
            for x in 1..11 {
                m.set(x, y, if x == 5 { Tile::Wall } else { Tile::Floor });
            }
        }
        let (from, to) = (Map::center_of(2, 3), Map::center_of(8, 3));
        assert!(m.blocks(5, 3, Mover::Enemy));
        let p = astar(&m, from, to, 1000, Mover::Incorporeal).unwrap();
        assert!(p.iter().all(|w| Map::tile_of(*w).1 == 3), "a straight run: {p:?}");
        assert_eq!(p.len(), 6);
    }

    #[test]
    fn phasing_monster_passes_through_a_barrel() {
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        open_floor(&mut run);
        run.monsters.retain(|m| m.is_boss);
        let p = run.players[0].pos();
        // The barrel sits right in the orc's way to the hero.
        let id = run.spawn_enemy(EnemyType::OrcWarrior, p - Vec2::new(120.0, 0.0), None);
        let mi = run.monster_idx(id).unwrap();
        make_phantom(&mut run, mi);
        let barrel = p - Vec2::new(70.0, 0.0);
        run.spawn_object(EntityKind::Barrel, barrel, crate::run::objects::ObjState::Barrel(crate::run::objects::Barrel::new()));
        let mut passed = false;
        for _ in 0..600 {
            tick_monster(&mut run, mi, 1.0 / 60.0);
            passed |= run.monsters[mi].pos.x > barrel.x + 10.0;
        }
        assert!(passed, "x {} barrel {}", run.monsters[mi].pos.x, barrel.x);
    }

    /// The solid object kinds the run can spawn: every `EntityKind` with a solid object definition, so a new
    /// obstacle is covered without touching the test (a new solid kind needs a state here).
    fn solid_object_kinds() -> Vec<(EntityKind, crate::run::objects::ObjState)> {
        use crate::run::objects::{Barrel, ObjState};
        let mut out = Vec::new();
        for &k in EntityKind::ALL.iter() {
            // `def` panics for kinds that are not objects.
            let Ok(d) = std::panic::catch_unwind(|| crate::defs::objects::def(k)) else { continue };
            if !d.solid {
                continue;
            }
            let state = match k {
                EntityKind::Barrel => ObjState::Barrel(Barrel::new()),
                _ => panic!("{k:?} is a solid object: give it a state in this test"),
            };
            out.push((k, state));
        }
        assert!(!out.is_empty());
        out
    }

    #[test]
    fn phaser_passes_every_blocking_object() {
        for (kind, state) in solid_object_kinds() {
            let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
            open_floor(&mut run);
            run.monsters.retain(|m| m.is_boss);
            let p = run.players[0].pos();
            let id = run.spawn_enemy(EnemyType::OrcWarrior, p - Vec2::new(120.0, 0.0), None);
            let mi = run.monster_idx(id).unwrap();
            make_phantom(&mut run, mi);
            let at = p - Vec2::new(70.0, 0.0);
            let oi = run.objects.len();
            run.spawn_object(kind, at, state);
            assert!(run.objects[oi].blocks(), "{kind:?} blocks");
            // Solid to a walker, nothing to a phaser.
            assert!(!run.solids_for(Mover::Enemy, None).is_empty(), "{kind:?}");
            assert!(!run.object_tiles_for(Mover::Enemy).is_empty(), "{kind:?}");
            assert!(run.solids_for(Mover::Incorporeal, None).is_empty(), "{kind:?}");
            assert!(run.object_tiles_for(Mover::Incorporeal).is_empty(), "{kind:?}");
            let mut passed = false;
            for _ in 0..600 {
                tick_monster(&mut run, mi, 1.0 / 60.0);
                passed |= run.monsters[mi].pos.x > at.x + 10.0;
            }
            assert!(passed, "{kind:?}: x {} object {}", run.monsters[mi].pos.x, at.x);
        }
    }

    #[test]
    fn phasing_monster_never_attacks_from_a_wall() {
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        open_floor(&mut run);
        run.monsters.retain(|m| m.is_boss);
        let ppos = run.players[0].pos();
        let (tx, ty) = Map::tile_of(ppos);
        for dy in -2..=2 {
            run.layout.map.set(tx + 1, ty + dy, Tile::Wall);
        }
        let id = run.spawn_enemy(EnemyType::OrcWarrior, Vec2::new((tx + 1) as f64 * TILE + 2.0, ppos.y), None);
        let mi = run.monster_idx(id).unwrap();
        make_phantom(&mut run, mi);
        run.monsters[mi].ai.cd = 0.0;
        crate::run::tests::face(&mut run, mi, ppos);
        let mut attacked = false;
        for tick in 0..120 {
            tick_monster(&mut run, mi, 1.0 / 60.0);
            let m = &run.monsters[mi];
            let in_wall = !run.layout.map.can_stop_at(m.pos, m.mover);
            assert!(!(in_wall && m.ai.windup.is_some()), "tick {tick}: wind-up inside the wall");
            if tick == 60 {
                assert!(!in_wall, "out of the wall within a second");
            }
            attacked |= m.ai.windup.is_some();
        }
        assert!(attacked, "then it attacks");
    }

    #[test]
    fn a_slowed_phaser_leaves_a_wall_at_the_slowed_speed_once() {
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        open_floor(&mut run);
        run.monsters.retain(|m| m.is_boss);
        let ppos = run.players[0].pos();
        let (tx, ty) = Map::tile_of(ppos);
        for dy in -3..=3 {
            for dx in 1..=4 {
                run.layout.map.set(tx + dx, ty + dy, Tile::Wall);
            }
        }
        let at = Vec2::new((tx + 3) as f64 * TILE + 8.0, ppos.y);
        let id = run.spawn_enemy(EnemyType::OrcWarrior, at, None);
        let mi = run.monster_idx(id).unwrap();
        make_phantom(&mut run, mi);
        run.monsters[mi].effects.add(EffectKind::Slowed, 30.0);
        let (mul, speed) = (run.monsters[mi].effects.speed_mul(), run.monsters[mi].speed.max(20.0));
        assert!(mul < 1.0);
        let before = run.monsters[mi].pos;
        leave_wall(&mut run, mi, 1.0 / 60.0);
        let moved = run.monsters[mi].pos.dist(before);
        assert!((moved - speed * mul / 60.0).abs() < 1e-6, "moved {moved}, want {}", speed * mul / 60.0);
    }

    /// A lone orc archer 30 px west of the hero (closer than `preferred - 25`), unable to shoot or punch.
    /// Returns the distance to the hero after a few ticks, with `tweak` applied to the run first.
    fn archer_distance_after_ticks(tweak: impl Fn(&mut Run)) -> (f64, f64) {
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        open_floor(&mut run);
        run.monsters.retain(|m| m.is_boss);
        tweak(&mut run);
        let ppos = run.players[0].pos();
        let id = run.spawn_enemy(EnemyType::OrcArcher, ppos - Vec2::new(30.0, 0.0), None);
        let mi = run.monster_idx(id).unwrap();
        run.monsters[mi].ai.cd = 100.0;
        run.monsters[mi].ai.alt_cd = 100.0;
        let before = run.monsters[mi].pos.dist(ppos);
        for _ in 0..20 {
            tick_monster(&mut run, mi, 1.0 / 60.0);
        }
        (before, run.monsters[mi].pos.dist(ppos))
    }

    #[test]
    fn a_ranged_enemy_below_int_11_holds_its_ground() {
        let (before, after) = archer_distance_after_ticks(|_| {});
        assert!((after - before).abs() < 0.5, "INT 7 does not back off: {before} -> {after}");
    }

    #[test]
    fn a_ranged_enemy_at_int_11_backs_off() {
        let (before, after) = archer_distance_after_ticks(|r| r.smarts.needs[Smart::KeepDistance as usize] = 0);
        assert!(after > before + 0.5, "needs at tier 0: {before} -> {after}");
        let (before, after) = archer_distance_after_ticks(|r| r.smarts.tier_int[1] = 7);
        assert!(after > before + 0.5, "tier 1 at INT 7: {before} -> {after}");
    }

    /// An orc archer 100 px west of the hero, a barrel `barrel_off` from the hero.
    fn archer_and_barrel(barrel_off: Vec2) -> (Run, usize, u32) {
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        open_floor(&mut run);
        run.monsters.retain(|m| m.is_boss);
        let p = run.players[0].pos();
        let id = run.spawn_enemy(EnemyType::OrcArcher, p - Vec2::new(100.0, 0.0), None);
        let mi = run.monster_idx(id).unwrap();
        run.monsters[mi].ai.cd = 0.0;
        let b = run.spawn_object(EntityKind::Barrel, p + barrel_off, crate::run::objects::ObjState::Barrel(crate::run::objects::Barrel::new()));
        (run, mi, b)
    }

    #[test]
    fn an_archer_shoots_a_barrel_next_to_the_hero() {
        let (mut run, mi, b) = archer_and_barrel(Vec2::new(-16.0, 12.0));
        tick_monster(&mut run, mi, 1.0 / 60.0);
        assert_eq!(run.monsters[mi].ai.windup.and_then(|w| w.at), Some(crate::run::entities::Target::Object(b)));
        for _ in 0..90 {
            tick_monster(&mut run, mi, 1.0 / 60.0);
            crate::run::abilities::tick_projectiles(&mut run, 1.0 / 60.0);
        }
        let o = run.objects.iter().find(|o| o.id == b).unwrap();
        assert!(matches!(&o.state, crate::run::objects::ObjState::Barrel(x) if x.fuse.is_some()), "the barrel was shot");
    }

    #[test]
    fn an_archer_does_not_shoot_a_barrel_that_would_catch_it() {
        // Barrel 60 px east of the archer... then the hero steps 20 px west:
        // the barrel is 40 px from both, so the blast would catch the archer too.
        let (mut run, mi, _) = archer_and_barrel(Vec2::new(-60.0, 0.0));
        run.players[0].mv.x -= 20.0;
        tick_monster(&mut run, mi, 1.0 / 60.0);
        assert!(run.monsters[mi].ai.windup.is_some(), "it still attacks");
        assert_eq!(run.monsters[mi].ai.windup.and_then(|w| w.at), None, "but shoots the hero");
    }

    /// The archer winds up at the barrel, `change` happens to the barrel, and the shot that leaves is aimed at the hero.
    fn shot_after_the_barrel_changes(change: impl Fn(&mut crate::run::objects::WorldObject)) {
        let (mut run, mi, b) = archer_and_barrel(Vec2::new(-16.0, 12.0));
        tick_monster(&mut run, mi, 1.0 / 60.0);
        assert_eq!(run.monsters[mi].ai.windup.and_then(|w| w.at), Some(crate::run::entities::Target::Object(b)), "control: it aims at the barrel");
        change(run.objects.iter_mut().find(|o| o.id == b).unwrap());
        for _ in 0..90 {
            tick_monster(&mut run, mi, 1.0 / 60.0);
            if !run.projectiles.is_empty() {
                break;
            }
        }
        assert_eq!(run.projectiles.first().map(|p| p.aimed), Some(Some(run.players[0].id)), "it shoots the hero instead");
    }

    #[test]
    fn a_barrel_lit_sunk_or_gone_during_the_wind_up_is_not_shot() {
        use crate::run::objects::ObjState;
        shot_after_the_barrel_changes(|o| {
            if let ObjState::Barrel(x) = &mut o.state {
                x.fuse = Some(1.0);
            }
        });
        shot_after_the_barrel_changes(|o| {
            if let ObjState::Barrel(x) = &mut o.state {
                x.sinking = Some((1.0, crate::run::entities::Sink::Fall, 0.0));
            }
        });
        shot_after_the_barrel_changes(|o| o.gone = true);
    }

    #[test]
    fn a_boss_never_shoots_a_barrel() {
        let (mut run, mi, _) = archer_and_barrel(Vec2::new(-16.0, 12.0));
        run.monsters[mi].is_boss = true;
        tick_monster(&mut run, mi, 1.0 / 60.0);
        assert!(run.monsters[mi].ai.windup.is_some(), "control: it still attacks");
        assert_eq!(run.monsters[mi].ai.windup.and_then(|w| w.at), None);
    }

    #[test]
    fn a_monster_in_a_wide_lava_field_walks_out() {
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        open_floor(&mut run);
        run.monsters.retain(|m| m.is_boss);
        let id = run.spawn_enemy(EnemyType::OrcWarrior, run.players[0].pos() + Vec2::new(8.0 * TILE, 0.0), None);
        let mi = run.monster_idx(id).unwrap();
        let (tx, ty) = Map::tile_of(run.monsters[mi].pos);
        for y in ty - 7..=ty + 7 {
            for x in tx - 7..=tx + 7 {
                run.layout.map.set(x, y, Tile::Lava);
            }
        }
        let before = run.monsters[mi].pos;
        escape_terrain(&mut run, mi, 1.0 / 60.0);
        assert!(run.monsters[mi].pos != before, "no walkable tile within 3: it still heads for the nearest one");
    }

    #[test]
    fn a_barrels_squeeze_costs_only_a_wide_body() {
        let mut m = Map::new(12, 12);
        for y in 1..11 {
            for x in 1..11 {
                m.set(x, y, Tile::Floor);
            }
        }
        let blocked: std::collections::HashSet<(i32, i32)> = [(5, 5)].into_iter().collect();
        let beside = |clear: bool| astar_clear(&m, Map::center_of(2, 5), Map::center_of(8, 5), 1000, Mover::Enemy, clear, &blocked).unwrap().iter().any(|w| Map::tile_of(*w) == (5, 4) || Map::tile_of(*w) == (5, 6));
        assert!(beside(false), "an ordinary body takes the short way past the barrel");
        assert!(!beside(true), "a wide body goes around it");
    }

    /// The dragon's body (#377).
    const BIG: f64 = 42.5;
    use crate::run::DT;

    /// A run on an open floor of 40 x 30 tiles inside a wall, with walls at `walls`, no objects, and one monster
    /// of radius `radius` at `at`. Returns the run and the monster's index.
    fn wide_field(walls: &[(i32, i32)], radius: f64, at: Vec2) -> (Run, usize) {
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        let mut m = Map::new(40, 30);
        for y in 1..29 {
            for x in 1..39 {
                m.set(x, y, Tile::Floor);
            }
        }
        for &(x, y) in walls {
            m.set(x, y, Tile::Wall);
        }
        run.layout.map = m;
        run.objects.clear();
        run.monsters.clear();
        let id = run.spawn_enemy(EnemyType::OrcWarrior, at, None);
        let mi = run.monster_idx(id).unwrap();
        run.monsters[mi].radius = radius;
        (run, mi)
    }

    /// A wall across the field at row 12 with an opening of `gap` tiles from x = 17.
    fn wall_with_gap(gap: i32) -> Vec<(i32, i32)> {
        (1..39).filter(|x| !(17..17 + gap).contains(x)).map(|x| (x, 12)).collect()
    }

    /// The path monster `mi` plans toward `goal` from where it stands (a fresh plan).
    fn plan(run: &Run, mi: usize, goal: Vec2) -> (Step, Vec<Vec2>) {
        let m = &run.monsters[mi];
        let w = Walker { pos: m.pos, mover: m.mover_now(), radius: m.radius, boss: false, eight: false, press_on: false };
        let (mut path, mut t) = (Vec::new(), 0.0);
        let step = plan_step(run, &w, &mut path, &mut t, &mut None, goal, DT);
        (step, path)
    }

    /// Every point of the planned way (from `from` through the waypoints, every 2 px) is one the body stands on.
    fn way_stands(run: &Run, from: Vec2, path: &[Vec2], r: f64) -> bool {
        let blocked = run.object_tiles_for(Mover::Enemy);
        std::iter::once(from).chain(path.iter().copied()).collect::<Vec<_>>().windows(2).all(|s| {
            let n = (s[0].dist(s[1]) / 2.0).ceil().max(1.0) as i32;
            (0..=n).all(|i| run.layout.map.body_stands(s[0] + (s[1] - s[0]) * (i as f64 / n as f64), r, Mover::Enemy, &blocked))
        })
    }

    /// Walk monster `mi` toward `goal` for `secs` (facing where it goes); true once `path_toward` says arrived.
    fn walk_for(run: &mut Run, mi: usize, goal: Vec2, secs: f64) -> bool {
        let speed = run.monsters[mi].speed;
        for _ in 0..(secs / DT) as usize {
            let next = run.monsters[mi].ai.path.first().copied().unwrap_or(goal);
            crate::run::tests::face(run, mi, next);
            if path_toward(run, mi, goal, speed, DT) {
                return true;
            }
        }
        false
    }

    #[test]
    fn a_wide_body_paths_through_a_gap_just_its_width() {
        // 6 tiles (96 px) for a body of 85 px: its centre fits only within 5.5 px of the gap's middle, a tile edge.
        let (from, goal) = (Map::center_of(8, 20), Map::center_of(30, 5));
        let (run, mi) = wide_field(&wall_with_gap(6), BIG, from);
        let (step, path) = plan(&run, mi, goal);
        assert!(matches!(step, Step::Waypoint(_)), "not straight through the wall: {step:?}");
        assert_eq!(path.last().copied(), Some(goal), "the path leads to the goal: {path:?}");
        assert!(way_stands(&run, from, &path, BIG), "the body stands all along the path: {path:?}");
    }

    #[test]
    fn a_gap_too_narrow_ends_the_path_at_the_nearest_spot_on_the_near_side() {
        let (from, goal) = (Map::center_of(8, 20), Map::center_of(19, 5));
        let (run, mi) = wide_field(&wall_with_gap(5), BIG, from);
        let (_, path) = plan(&run, mi, goal);
        let end = *path.last().expect("a path toward the gap");
        assert!(way_stands(&run, from, &path, BIG), "the body stands all along the path: {path:?}");
        assert!(end.y > 13.0 * TILE, "it stays on the near side: {end:?}");
        // No lattice point on the near side where the body stands is nearer the goal.
        let none = HashSet::new();
        let nearest = (0..80).flat_map(|i| (0..60).map(move |j| Vec2::new(i as f64 * 8.0, j as f64 * 8.0))).filter(|p| p.y > 13.0 * TILE && run.layout.map.body_stands(*p, BIG, Mover::Enemy, &none)).map(|p| p.dist(goal)).fold(f64::MAX, f64::min);
        assert!((end.dist(goal) - nearest).abs() < 1e-9, "it ends at the nearest standing spot: {end:?} at {} vs {nearest}", end.dist(goal));
    }

    #[test]
    fn a_wide_body_goes_around_two_barrels_too_close_to_pass_between() {
        let (from, goal) = (Map::center_of(20, 24), Map::center_of(20, 6));
        let (mut run, mi) = wide_field(&[], BIG, from);
        for x in [Map::center_of(20, 15).x - 40.0, Map::center_of(20, 15).x + 40.0] {
            run.spawn_object(crate::defs::kinds::EntityKind::Barrel, Vec2::new(x, Map::center_of(20, 15).y), super::super::objects::ObjState::Barrel(super::super::objects::Barrel::new()));
        }
        let (step, path) = plan(&run, mi, goal);
        assert!(matches!(step, Step::Waypoint(_)), "not straight between the barrels: {step:?}");
        assert!(way_stands(&run, from, &path, BIG), "the path goes around the barrels: {path:?}");
        assert!(walk_for(&mut run, mi, goal, 30.0), "it walks there");
        assert!(run.monsters[mi].pos.dist(goal) < 4.0, "and arrives: {:?}", run.monsters[mi].pos);
    }

    #[test]
    fn a_wide_body_arrives_as_near_a_corner_as_it_fits_and_stays_put() {
        let goal = Map::center_of(37, 1);
        let (mut run, mi) = wide_field(&wall_with_gap(8), BIG, Map::center_of(8, 22));
        assert!(walk_for(&mut run, mi, goal, 40.0), "path_toward reports arrival");
        let at = run.monsters[mi].pos;
        assert!(at.dist(goal) < BIG + 2.0 * TILE, "near the corner: {at:?}");
        let mut moved = 0.0;
        for _ in 0..(3.0 / DT) as usize {
            let before = run.monsters[mi].pos;
            assert!(walk_for(&mut run, mi, goal, DT * 1.5), "still arrived");
            moved += run.monsters[mi].pos.dist(before);
        }
        assert!(moved < 8.0, "no dithering: moved {moved} px in 3 s");
    }

    #[test]
    fn a_wide_body_waiting_where_it_fits_plans_on_its_timer_and_sets_off_when_the_goal_moves() {
        // The goal is beyond a wall with no gap: the body arrives at the nearest spot on its side and waits.
        let goal = Map::center_of(20, 5);
        let (mut run, mi) = wide_field(&wall_with_gap(0), BIG, Map::center_of(20, 22));
        assert!(walk_for(&mut run, mi, goal, 20.0), "it arrives");
        // Each plan sets the timer to 0.6 s (a tick without one counts it down): count the ticks that end at 0.6.
        let mut plans = 0;
        for _ in 0..(3.0 / DT) as usize {
            assert!(walk_for(&mut run, mi, goal, DT * 1.5), "still arrived");
            plans += ((run.monsters[mi].ai.repath_t - 0.6).abs() < 1e-9) as i32;
        }
        assert!(plans <= 6, "at most twice a second: {plans} plans in 3 s");
        // The goal moves to the near side: it sets off within one repath interval.
        let (at, moved_goal) = (run.monsters[mi].pos, Map::center_of(30, 22));
        walk_for(&mut run, mi, moved_goal, 0.6 + DT);
        assert!(run.monsters[mi].pos.dist(at) > 8.0, "it sets off: {:?} from {at:?}", run.monsters[mi].pos);
    }

    #[test]
    fn a_small_body_keeps_the_tile_path() {
        let walls: Vec<(i32, i32)> = (3..20).map(|y| (10, y)).collect();
        let (run, mi) = wide_field(&walls, 6.0, Map::center_of(5, 10));
        let (_, path) = plan(&run, mi, Map::center_of(15, 10));
        // The waypoints `main`'s tile search gave (7aa5648d): up the wall, over its end at row 2, down again.
        let main = [(104, 168), (120, 168), (136, 168), (152, 168), (152, 152), (152, 136), (152, 120), (152, 104), (152, 88), (152, 72), (152, 56), (152, 40), (168, 40), (184, 40), (184, 56), (184, 72), (184, 88), (184, 104), (184, 120), (184, 136), (184, 152), (184, 168), (200, 168), (216, 168), (232, 168), (248, 168)];
        assert_eq!(path, main.map(|(x, y)| Vec2::new(x as f64, y as f64)).to_vec());
    }

    #[test]
    fn a_far_barrel_is_ignored() {
        let (mut run, mi, _) = archer_and_barrel(Vec2::new(0.0, 60.0));
        tick_monster(&mut run, mi, 1.0 / 60.0);
        assert_eq!(run.monsters[mi].ai.windup.and_then(|w| w.at), None);
    }

    #[test]
    fn monsters_ignore_invisible_heroes() {
        use crate::defs::effects::EffectKind;
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        open_floor(&mut run);
        run.monsters.retain(|m| m.is_boss);
        run.lights.fill();
        let ppos = run.players[0].pos();
        let id = run.spawn_enemy(EnemyType::SkeletonWarrior, ppos + Vec2::new(4.0 * TILE, 0.0), None);
        let mi = run.monster_idx(id).unwrap();
        crate::run::tests::face(&mut run, mi, ppos);
        tick_monster(&mut run, mi, 1.0 / 60.0);
        assert!(run.monsters[mi].ai.target.is_some(), "a hero in clear sight is seen");
        // Invisible: the chase becomes a search of the last known spot.
        run.players[0].effects.add(EffectKind::Invisible, 30.0);
        tick_monster(&mut run, mi, 1.0 / 60.0);
        assert_eq!(run.monsters[mi].ai.target, None);
        assert_eq!(run.monsters[mi].ai.state, AiState::Search);
        assert_eq!(run.monsters[mi].ai.last_known, ppos);
        assert_eq!(find_visible_foe(&run, mi), None);
        // And never targeted afresh while it lasts.
        run.monsters[mi].ai.state = AiState::Idle;
        tick_monster(&mut run, mi, 1.0 / 60.0);
        assert_eq!(run.monsters[mi].ai.target, None);
        run.players[0].effects.remove(EffectKind::Invisible);
        tick_monster(&mut run, mi, 1.0 / 60.0);
        assert!(run.monsters[mi].ai.target.is_some(), "seen again once it ends");
    }

    /// Open floor around hero 0 with no lights at all, only the boss left.
    fn dark_floor(run: &mut Run) {
        open_floor(run);
        run.monsters.retain(|m| m.is_boss);
        run.lights = super::super::light::Lights::new(run.layout.map.w, run.layout.map.h);
        run.refresh_lights();
    }

    #[test]
    fn a_hit_sends_a_human_enemy_searching_in_the_dark() {
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        dark_floor(&mut run);
        let ppos = run.players[0].pos();
        let id = run.spawn_enemy(EnemyType::Necromancer, ppos + Vec2::new(5.0 * TILE, 0.0), None);
        let mi = run.monster_idx(id).unwrap();
        tick_monster(&mut run, mi, 1.0 / 60.0);
        assert_eq!(run.monsters[mi].ai.target, None, "blind in the dark");
        // The hero is west of it; the blow travels east, so it came from the west, and the necromancer faces that way.
        crate::run::tests::face(&mut run, mi, ppos);
        let pos = run.monsters[mi].pos;
        run.hurt_monster(mi, Damage::physical(1.0).along(Vec2::new(1.0, 0.0)), false, Some(0));
        assert_eq!(run.monsters[mi].ai.state, AiState::Search);
        // It searches back along the blow, three tiles: never the hero's own position.
        assert!(run.monsters[mi].ai.last_known.dist(pos + Vec2::new(-3.0 * TILE, 0.0)) < 1.0, "{:?}", run.monsters[mi].ai.last_known);
        assert!(run.monsters[mi].ai.last_known.dist(ppos) > TILE);
    }

    #[test]
    fn a_fire_shot_lights_a_dark_hero_for_the_ai_this_tick() {
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        dark_floor(&mut run);
        let ppos = run.players[0].pos();
        let id = run.spawn_enemy(EnemyType::OrcWarrior, ppos + Vec2::new(5.0 * TILE, 0.0), None);
        let mi = run.monster_idx(id).unwrap();
        crate::run::tests::face(&mut run, mi, ppos);
        run.step();
        assert_eq!(run.monsters[mi].ai.target, None, "dark: not seen");
        // A fire shot (moving light) beside the hero lights them within this very step.
        let from = ppos + Vec2::new(TILE, 0.0);
        crate::run::tests::enemy_use(&mut run, EnemyType::Imp, from, AbilityId::FireBolt, from + Vec2::new(0.0, 100.0));
        run.step();
        assert_eq!(run.monsters[mi].ai.target, Some(Target::Player(run.players[0].id)));
    }

    use crate::defs::effects::EffectKind;
    use crate::math::angle_diff;
    use crate::run::effects::Apply;

    fn scared_of(run: &mut Run, mi: usize, source: Option<(u32, Vec2)>) {
        let a = Apply { source, ..Apply::plain(EffectKind::Fear, Some(5.0)) };
        assert!(run.apply(Creature::Monster(mi), a));
    }

    #[test]
    fn a_frightened_monster_on_lava_still_walks_out() {
        let mut run = test_run(&[ClassId::Paladin], BossId::FireDemon);
        open_floor(&mut run);
        run.monsters.retain(|m| m.is_boss);
        let (hero, hid) = (run.players[0].pos(), run.players[0].id);
        let id = run.spawn_enemy(EnemyType::OrcWarrior, hero + Vec2::new(8.0 * TILE, 0.0), None);
        let mi = run.monster_idx(id).unwrap();
        let (tx, ty) = Map::tile_of(run.monsters[mi].pos);
        for y in ty - 1..=ty + 1 {
            for x in tx - 1..=tx + 1 {
                run.layout.map.set(x, y, Tile::Lava);
            }
        }
        run.monsters[mi].hp = 1e6;
        run.monsters[mi].max_hp = 1e6;
        scared_of(&mut run, mi, Some((hid, hero)));
        for _ in 0..90 {
            run.step();
        }
        let m = &run.monsters[mi];
        assert!(!run.layout.map.blocks_at(m.pos, m.mover), "out of the lava, though afraid");
    }

    #[test]
    fn a_frightened_monster_runs_away_and_does_not_attack() {
        let mut run = test_run(&[ClassId::Paladin], BossId::FireDemon);
        run.monsters.retain(|m| m.is_boss);
        let (hero, hid) = (run.players[0].pos(), run.players[0].id);
        let id = run.spawn_enemy(EnemyType::OrcWarrior, hero + Vec2::new(20.0, 0.0), None);
        let mi = run.monster_idx(id).unwrap();
        crate::run::tests::face(&mut run, mi, hero);
        run.step();
        assert_eq!(run.monsters[mi].ai.state, AiState::Chase, "it chases the hero first");
        scared_of(&mut run, mi, Some((hid, hero)));
        run.events.clear();
        let hp = run.players[0].hp;
        for _ in 0..30 {
            run.step();
        }
        let m = &run.monsters[mi];
        assert!(m.pos.dist(hero) > 20.0 + 5.0, "farther: {}", m.pos.dist(hero));
        assert!(angle_diff(m.aim, hero.angle_to(m.pos)).abs() < 0.3, "its aim points away");
        assert!(m.ai.windup.is_none());
        assert_eq!(run.players[0].hp, hp);
        assert!(!run.events.iter().any(|(e, _)| matches!(e, Ev::Dmg { .. })), "no blow on the hero");
    }

    #[test]
    fn fear_flees_from_the_last_known_spot_when_the_source_is_gone() {
        let mut run = test_run(&[ClassId::Paladin], BossId::FireDemon);
        run.monsters.retain(|m| m.is_boss);
        let at = run.players[0].pos();
        let id = run.spawn_enemy(EnemyType::OrcWarrior, at, None);
        let mi = run.monster_idx(id).unwrap();
        run.players[0].alive = false; // keeps the monsters from other business
        scared_of(&mut run, mi, Some((999, at - Vec2::new(10.0, 0.0))));
        let x0 = run.monsters[mi].pos.x;
        flee(&mut run, mi, crate::run::DT);
        assert!(run.monsters[mi].pos.x > x0, "walks east, away from the spot 10 px west");
        // On the spot itself, with no source alive and with a live hero overlapping: it keeps
        // going along the reversed aim instead of jittering.
        for overlap in [false, true] {
            run.remove_effect(Creature::Monster(mi), EffectKind::Fear);
            let here = run.monsters[mi].pos;
            run.monsters[mi].aim = 0.0;
            let src = if overlap {
                run.players[0].alive = true;
                run.players[0].mv.x = here.x;
                run.players[0].mv.y = here.y;
                run.players[0].id
            } else {
                999
            };
            scared_of(&mut run, mi, Some((src, here)));
            for _ in 0..30 {
                flee(&mut run, mi, crate::run::DT);
                let p = run.monsters[mi].pos;
                assert!(p.x.is_finite() && p.y.is_finite());
            }
            let d = run.monsters[mi].pos - here;
            assert!(-d.x >= 10.0 && d.y.abs() < 1e-6, "overlap {overlap}: net west along the reversed aim, got {d:?}");
            run.players[0].alive = false;
        }
        // No source at all: from Vec2::ZERO, still finite.
        run.remove_effect(Creature::Monster(mi), EffectKind::Fear);
        scared_of(&mut run, mi, None);
        for _ in 0..10 {
            flee(&mut run, mi, crate::run::DT);
        }
        assert!(run.monsters[mi].pos.x.is_finite() && run.monsters[mi].pos.y.is_finite());
    }

    #[test]
    fn an_entangled_monster_stays_put_but_still_shoots() {
        let mut run = test_run(&[ClassId::Paladin], BossId::FireDemon);
        run.monsters.retain(|m| m.is_boss);
        let hero = run.players[0].pos();
        let id = run.spawn_enemy(EnemyType::GoblinArcher, hero + Vec2::new(60.0, 0.0), None);
        let mi = run.monster_idx(id).unwrap();
        crate::run::tests::face(&mut run, mi, hero);
        assert!(run.apply_effect(Creature::Monster(mi), EffectKind::Entangled, Some(3.0)));
        let pos = run.monsters[mi].pos;
        for _ in 0..60 {
            run.step();
        }
        let mi = run.monster_idx(id).unwrap();
        assert_eq!(run.monsters[mi].pos, pos, "rooted");
        assert!(run.projectiles.iter().any(|p| p.owner == id), "but the arrow flies");
    }

    #[test]
    fn a_hasted_monster_attacks_sooner() {
        use crate::defs::effects::EffectKind;
        use crate::defs::enemies::EnemyType;
        use crate::run::effects::Creature;
        // Ticks between a skeleton's first and second hit on the hero.
        let gap = |hasted: bool| {
            let mut run = test_run(&[ClassId::Paladin], BossId::FireDemon);
            run.monsters.retain(|m| m.is_boss);
            let ppos = run.players[0].pos();
            let id = run.spawn_enemy(EnemyType::SkeletonWarrior, ppos + Vec2::new(14.0, 0.0), None);
            let mi = run.monster_idx(id).unwrap();
            crate::run::tests::face(&mut run, mi, ppos); // its random first facing (rand 0.10, #445) was away from the hero
            if hasted {
                run.apply_effect(Creature::Monster(mi), EffectKind::Accelerated, Some(30.0));
            }
            let mut hp = run.players[0].hp;
            let mut hits = Vec::new();
            for t in 0..600 {
                run.step();
                if run.players[0].hp < hp {
                    hits.push(t);
                }
                hp = run.players[0].hp;
                if hits.len() == 2 {
                    break;
                }
            }
            assert_eq!(hits.len(), 2, "two hits within 10 s");
            hits[1] - hits[0]
        };
        let (plain, fast) = (gap(false), gap(true));
        assert!(fast < plain, "hasted {fast} ticks, plain {plain} ticks");
    }
}
