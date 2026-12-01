//! Movement against the tile grid. Mirrored exactly by
//! `client/src/sim/collision.ts` (checked with shared test fixtures), so the
//! client can predict its own movement.

use crate::defs::abilities::{KNOCK_DECAY, KNOCK_MIN_SPEED};
use crate::defs::races::Traits;
use crate::dungeon::water_shapes::current_at;
use crate::dungeon::{water, Map, Mover, TILE};
use crate::math::Vec2;

const EPS: f64 = 0.001;

/// A solid object's footprint: a square (centre, half size) that blocks
/// movement like a wall tile. A figure already overlapping one is never held
/// by it, so it can always walk out. Mirrored in `client/src/sim/collision.ts`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Solid {
    pub x: f64,
    pub y: f64,
    pub half: f64,
}

/// Move a figure (treated as a square of half-size `r` against tiles) by
/// (dx, dy), axis by axis, sliding along whatever blocks this mover.
/// `dx`/`dy` must be < 1 tile.
pub fn move_box(map: &Map, x: f64, y: f64, dx: f64, dy: f64, r: f64, mover: Mover, solids: &[Solid]) -> (f64, f64) {
    let mut nx = x + dx;
    if dx != 0.0 {
        let top = ((y - r) / TILE).floor() as i32;
        let bot = ((y + r - EPS) / TILE).floor() as i32;
        if dx > 0.0 {
            let tx = ((nx + r - EPS) / TILE).floor() as i32;
            if (top..=bot).any(|ty| map.blocks(tx, ty, mover)) {
                nx = tx as f64 * TILE - r;
            }
        } else {
            let tx = ((nx - r) / TILE).floor() as i32;
            if (top..=bot).any(|ty| map.blocks(tx, ty, mover)) {
                nx = (tx + 1) as f64 * TILE + r;
            }
        }
        for s in solids {
            if y + r <= s.y - s.half || y - r >= s.y + s.half {
                continue;
            }
            if dx > 0.0 {
                let edge = s.x - s.half;
                if x + r <= edge + EPS && nx + r > edge {
                    nx = edge - r;
                }
            } else {
                let edge = s.x + s.half;
                if x - r >= edge - EPS && nx - r < edge {
                    nx = edge + r;
                }
            }
        }
    }
    let mut ny = y + dy;
    if dy != 0.0 {
        let left = ((nx - r) / TILE).floor() as i32;
        let right = ((nx + r - EPS) / TILE).floor() as i32;
        if dy > 0.0 {
            let ty = ((ny + r - EPS) / TILE).floor() as i32;
            if (left..=right).any(|tx| map.blocks(tx, ty, mover)) {
                ny = ty as f64 * TILE - r;
            }
        } else {
            let ty = ((ny - r) / TILE).floor() as i32;
            if (left..=right).any(|tx| map.blocks(tx, ty, mover)) {
                ny = (ty + 1) as f64 * TILE + r;
            }
        }
        for s in solids {
            if nx + r <= s.x - s.half || nx - r >= s.x + s.half {
                continue;
            }
            if dy > 0.0 {
                let edge = s.y - s.half;
                if y + r <= edge + EPS && ny + r > edge {
                    ny = edge - r;
                }
            } else {
                let edge = s.y + s.half;
                if y - r >= edge - EPS && ny - r < edge {
                    ny = edge + r;
                }
            }
        }
    }
    (nx, ny)
}

/// Player movement for one fixed step. Shared with the client predictor.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MoveState {
    pub x: f64,
    pub y: f64,
    pub dash_t: f64,
    pub dash_dx: f64,
    pub dash_dy: f64,
    /// Knockback velocity (px/s), decaying each step; zero when not pushed.
    pub knock_vx: f64,
    pub knock_vy: f64,
    /// Seconds in deep water (0 outside it); a non-swimmer's head is under from `HEAD_UNDER` on.
    pub water_t: f64,
    /// Seconds of breath spent (`dungeon::water::breath_step`): 0 on land and in the shallows.
    pub breath_t: f64,
    /// A swimmer's head is under on purpose (Q); never outside deep water.
    pub diving: bool,
}

/// What a body brings to the water: its traits and its breath (seconds, from CON).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WaterBody {
    pub traits: Traits,
    pub breath: f64,
}

impl MoveState {
    pub fn at(x: f64, y: f64) -> MoveState {
        MoveState { x, y, dash_t: 0.0, dash_dx: 0.0, dash_dy: 0.0, knock_vx: 0.0, knock_vy: 0.0, water_t: 0.0, breath_t: 0.0, diving: false }
    }
    /// Being pushed: no control over movement or abilities until the slide ends.
    pub fn knocked(&self) -> bool {
        self.knock_vx != 0.0 || self.knock_vy != 0.0
    }
}

/// Start speed (px/s) of a push that slides `dist` px in steps of `dt` while
/// its speed decays by `KNOCK_DECAY` per step (a geometric series).
pub fn knock_speed(dist: f64, dt: f64) -> f64 {
    dist * (1.0 - KNOCK_DECAY) / dt
}

/// A hero walks (slowed by the terrain under their centre at the start of the
/// step) or dashes (jumping over deep water, chasms and lava). A pushed hero
/// slides along the knockback, ignoring the input, and only walls stop it.
pub fn step_move(map: &Map, s: &MoveState, mx: i8, my: i8, dive: bool, speed: f64, dash_speed: f64, r: f64, dt: f64, solids: &[Solid], body: WaterBody) -> MoveState {
    let mut n = *s;
    let knocked = n.dash_t <= 0.0 && n.knocked();
    let mover = if n.dash_t > 0.0 || knocked { Mover::Dash } else { Mover::Hero };
    // A pushed hero keeps counting: only a dash (in the air) stops the clock.
    let tile = map.tile_at(Vec2::new(n.x, n.y));
    let dashing = n.dash_t > 0.0;
    let tr = body.traits;
    if dive && water::can_dive(tile, dashing, tr) {
        n.diving = !n.diving;
    }
    if !crate::dungeon::drowning_tile(tile, dashing) {
        n.diving = false;
    }
    n.water_t = if crate::dungeon::drowning_tile(tile, dashing) { n.water_t + dt } else { 0.0 };
    let state = water::water_state(tile, dashing, n.water_t, n.diving, tr);
    n.breath_t = water::breath_step(n.breath_t, state, tr, dt);
    if n.diving && n.breath_t >= body.breath {
        n.diving = false; // out of breath: up to the surface, where it refills
    }
    let speed = speed * map.speed_factor(Vec2::new(n.x, n.y), mover) * water::water_speed(state, tr);
    let (vx, vy) = if n.dash_t > 0.0 {
        n.dash_t = (n.dash_t - dt).max(0.0);
        (n.dash_dx * dash_speed, n.dash_dy * dash_speed)
    } else if knocked {
        let v = (n.knock_vx, n.knock_vy);
        n.knock_vx *= KNOCK_DECAY;
        n.knock_vy *= KNOCK_DECAY;
        if (n.knock_vx * n.knock_vx + n.knock_vy * n.knock_vy).sqrt() < KNOCK_MIN_SPEED {
            n.knock_vx = 0.0;
            n.knock_vy = 0.0;
        }
        v
    } else {
        let (fx, fy) = (mx as f64, my as f64);
        let l = (fx * fx + fy * fy).sqrt();
        if l > 0.0 {
            (fx / l * speed, fy / l * speed)
        } else {
            (0.0, 0.0)
        }
    };
    // The river's current carries what swims or sinks in it, on top of its own movement (a dash is Dry: no current).
    let (cx, cy) = match &map.river {
        Some(r) if matches!(state, water::WaterState::Swimming | water::WaterState::Under) => current_at(r, tile, n.x / TILE, n.y / TILE),
        _ => (0.0, 0.0),
    };
    let (x, y) = move_box(map, n.x, n.y, (vx + cx) * dt, (vy + cy) * dt, r, mover, solids);
    n.x = x;
    n.y = y;
    n
}

/// True if a straight line between two points crosses no opaque tile.
pub fn line_of_sight(map: &Map, a: Vec2, b: Vec2) -> bool {
    clear_line(a, b, |p| map.opaque_at(p))
}

/// True if this mover could walk the straight line between two points.
pub fn walk_line(map: &Map, a: Vec2, b: Vec2, mover: Mover) -> bool {
    clear_line(a, b, |p| map.blocks_at(p, mover))
}

/// True if a straight line crosses no terrain this mover avoids (walls aside:
/// figures slide along them).
pub fn terrain_line(map: &Map, a: Vec2, b: Vec2, mover: Mover) -> bool {
    clear_line(a, b, |p| map.blocks_at(p, mover) && !map.opaque_at(p))
}

fn clear_line(a: Vec2, b: Vec2, blocked: impl Fn(Vec2) -> bool) -> bool {
    let d = b - a;
    let len = d.len();
    let steps = (len / 4.0).ceil().max(1.0) as i32;
    for i in 1..steps {
        let t = i as f64 / steps as f64;
        if blocked(a + d * t) {
            return false;
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dungeon::{Tile, BREATH, SWIM_SPEED, UNDER_SPEED};

    fn plain() -> WaterBody {
        WaterBody { traits: crate::defs::races::Traits::default(), breath: BREATH }
    }

    /// The old tests walk as a plain non-swimmer without diving.
    fn step_move(map: &Map, s: &MoveState, mx: i8, my: i8, speed: f64, dash_speed: f64, r: f64, dt: f64, solids: &[Solid]) -> MoveState {
        super::step_move(map, s, mx, my, false, speed, dash_speed, r, dt, solids, plain())
    }

    fn room() -> Map {
        let mut m = Map::new(10, 10);
        for y in 1..9 {
            for x in 1..9 {
                m.set(x, y, Tile::Floor);
            }
        }
        m
    }

    fn open_map() -> Map {
        let mut m = Map::new(12, 8);
        for y in 1..7 {
            for x in 1..11 {
                m.set(x, y, Tile::Floor);
            }
        }
        m
    }

    #[test]
    fn a_solid_stops_a_figure_like_a_wall() {
        let map = open_map();
        let s = [Solid { x: 80.0, y: 40.0, half: 6.0 }];
        // Walking east into it: stops with the box touching its west edge.
        let (x, _) = move_box(&map, 60.0, 40.0, 10.0, 0.0, 5.0, Mover::Hero, &s);
        assert!((x - (80.0 - 6.0 - 5.0)).abs() < 1e-9);
        // Passing above it: no contact.
        let (x, _) = move_box(&map, 60.0, 24.0, 10.0, 0.0, 5.0, Mover::Hero, &s);
        assert_eq!(x, 70.0);
        // Moving south into it from above.
        let (_, y) = move_box(&map, 80.0, 20.0, 0.0, 12.0, 5.0, Mover::Hero, &s);
        assert!((y - (40.0 - 6.0 - 5.0)).abs() < 1e-9);
    }

    #[test]
    fn a_figure_overlapping_a_solid_can_walk_out_any_way() {
        let map = open_map();
        let s = [Solid { x: 80.0, y: 40.0, half: 6.0 }];
        for (dx, dy) in [(1.0, 0.0), (-1.0, 0.0), (0.0, 1.0), (0.0, -1.0)] {
            let (x, y) = move_box(&map, 78.0, 41.0, dx, dy, 5.0, Mover::Hero, &s);
            assert_eq!((x, y), (78.0 + dx, 41.0 + dy), "stuck moving {dx},{dy}");
        }
    }

    #[test]
    fn cannot_tunnel_into_walls() {
        let m = room();
        let mut s = MoveState::at(40.0, 40.0);
        for _ in 0..600 {
            s = step_move(&m, &s, 1, 1, 70.0, 300.0, 5.0, 1.0 / 60.0, &[]);
        }
        // Ends flush against the bottom-right corner walls.
        assert!((s.x - (9.0 * TILE - 5.0)).abs() < 1e-9);
        assert!((s.y - (9.0 * TILE - 5.0)).abs() < 1e-9);
        assert!(!m.opaque_at(Vec2::new(s.x + 4.9, s.y + 4.9)));
        // Dash into a wall also stops.
        let mut d = MoveState { dash_t: 2.0, dash_dx: -1.0, dash_dy: 0.0, ..MoveState::at(40.0, 40.0) };
        for _ in 0..120 {
            d = step_move(&m, &d, 0, 0, 70.0, 300.0, 5.0, 1.0 / 60.0, &[]);
        }
        assert!((d.x - (16.0 + 5.0)).abs() < 1e-9);
    }

    #[test]
    fn shots_and_line_of_sight_stop_at_trunks() {
        let mut m = room();
        m.set(4, 2, Tile::Trunk);
        assert!(!line_of_sight(&m, Map::center_of(1, 2), Map::center_of(8, 2)), "no sight across a trunk");
        assert!(line_of_sight(&m, Map::center_of(1, 3), Map::center_of(8, 3)), "beside it");
        assert!(m.opaque_at(Map::center_of(4, 2)), "a shot is stopped where opaque_at holds");
    }

    #[test]
    fn terrain_rules_per_mover() {
        let mut m = room();
        m.set(2, 2, Tile::ShallowWater);
        m.set(3, 2, Tile::DeepWater);
        m.set(4, 2, Tile::Chasm);
        m.set(5, 2, Tile::Lava);
        use Mover::*;
        // Blocked for [Hero, Enemy, Demon, Dash]: a hero is blocked by no terrain (#448).
        for (x, want) in [(2, [false; 4]), (3, [false, true, true, false]), (4, [false, true, true, false]), (5, [false, true, false, false])] {
            for (mover, w) in [Hero, Enemy, Demon, Dash].into_iter().zip(want) {
                assert_eq!(m.blocks(x, 2, mover), w, "tile {x}, {mover:?}");
            }
            assert!(!m.opaque(x, 2), "terrain never blocks sight");
        }
        assert!(m.blocks(0, 2, Dash), "walls stop a dash");
        assert!(line_of_sight(&m, Map::center_of(1, 2), Map::center_of(8, 2)));
        assert!(!walk_line(&m, Map::center_of(1, 2), Map::center_of(8, 2), Enemy));
        assert!(walk_line(&m, Map::center_of(1, 3), Map::center_of(8, 3), Enemy));
    }

    #[test]
    fn terrain_slows_walking_and_dashes_jump_it() {
        let mut m = room();
        for y in 1..9 {
            for x in 1..9 {
                m.set(x, y, Tile::ShallowWater);
            }
        }
        let mut s = MoveState::at(24.0, 24.0);
        for _ in 0..30 {
            s = step_move(&m, &s, 1, 0, 60.0, 300.0, 5.0, 1.0 / 60.0, &[]);
        }
        assert!((s.x - (24.0 + 30.0 * 0.7)).abs() < 1e-9, "x {}", s.x);

        let mut m = room();
        for y in 1..9 {
            m.set(4, y, Tile::Chasm);
            m.set(5, y, Tile::DeepWater);
        }
        // Walking: into the chasm and on into the deep water, which no longer stops a hero.
        let mut s = MoveState::at(40.0, 40.0);
        for _ in 0..55 {
            s = step_move(&m, &s, 1, 0, 60.0, 300.0, 5.0, 1.0 / 60.0, &[]);
        }
        assert_eq!(m.tile_at(Vec2::new(s.x, s.y)), Tile::DeepWater as u8, "x {}", s.x);
        // Dashing: over both.
        let mut d = MoveState { dash_t: 0.3, dash_dx: 1.0, dash_dy: 0.0, ..MoveState::at(40.0, 40.0) };
        for _ in 0..18 {
            d = step_move(&m, &d, 0, 0, 60.0, 300.0, 5.0, 1.0 / 60.0, &[]);
        }
        assert!(d.x > 6.0 * TILE, "x {}", d.x);
    }

    /// A column of deep water, four tiles wide, across the room.
    fn river() -> Map {
        let mut m = room();
        for y in 1..9 {
            for x in 3..=6 {
                m.set(x, y, Tile::DeepWater);
            }
        }
        m
    }

    fn ranger() -> WaterBody {
        WaterBody { traits: crate::defs::classes::def(crate::protocol::ClassId::ElvenRanger).traits, breath: BREATH }
    }

    /// One step east at speed 60 with the given water body and dive press.
    fn east(m: &Map, s: &MoveState, dive: bool, body: WaterBody) -> MoveState {
        super::step_move(m, s, 1, 0, dive, 60.0, 300.0, 5.0, DT, &[], body)
    }

    const DT: f64 = 1.0 / 60.0;

    #[test]
    fn water_t_counts_in_deep_water_and_slows() {
        let m = river();
        let mut s = MoveState::at(20.0, 40.0);
        let mut want_t = 0.0;
        let mut prev = s.x;
        for _ in 0..400 {
            s = east(&m, &s, false, plain());
            let inside = m.tile_at(Vec2::new(prev, 40.0)) == Tile::DeepWater as u8;
            want_t = if inside { want_t + DT } else { 0.0 };
            assert!((s.water_t - want_t).abs() < 1e-9, "water_t {} want {want_t}", s.water_t);
            assert_eq!(s.breath_t, s.water_t, "a non-swimmer's breath runs from entry");
            assert!(!s.diving);
            if inside {
                assert!((s.x - prev - 60.0 * UNDER_SPEED * DT).abs() < 1e-9, "step {} at t {want_t}", s.x - prev);
            }
            prev = s.x;
        }
        assert_eq!(s.water_t, 0.0, "out on the floor again");
        // Walking back out onto the floor resets the clock in that very step.
        let mut s = MoveState { water_t: 0.5, breath_t: 0.5, ..MoveState::at(2.5 * TILE, 40.0) };
        s = super::step_move(&m, &s, -1, 0, false, 60.0, 300.0, 5.0, DT, &[], plain());
        assert_eq!((s.water_t, s.breath_t), (0.0, 0.0));
    }

    #[test]
    fn a_swimmer_stays_at_the_surface() {
        let m = river();
        let mut s = MoveState::at(20.0, 40.0);
        let mut deep = 0;
        for _ in 0..200 {
            let prev = s.x;
            let inside = m.tile_at(Vec2::new(prev, 40.0)) == Tile::DeepWater as u8;
            s = east(&m, &s, false, ranger());
            assert_eq!(s.breath_t, 0.0);
            assert!(!s.diving);
            if inside {
                deep += 1;
                assert!((s.x - prev - 60.0 * SWIM_SPEED * DT).abs() < 1e-9, "step {}", s.x - prev);
            }
        }
        assert!(deep > 80, "the column was crossed in the water: {deep}");
    }

    #[test]
    fn q_dives_and_breath_runs_out_to_the_surface() {
        let m = river();
        let body = ranger();
        let mut s = MoveState::at(3.0 * TILE - 0.5, 40.0);
        s = east(&m, &s, false, body); // starts on the floor, ends in the water
        assert_eq!(m.tile_at(Vec2::new(s.x, s.y)), Tile::DeepWater as u8);
        // Dive on the first deep step.
        let before = s;
        s = east(&m, &s, true, body);
        assert!(s.diving);
        assert!((s.x - before.x - 60.0 * UNDER_SPEED * DT).abs() < 1e-9);
        assert!((s.breath_t - DT).abs() < 1e-9);
        // The breath grows by dt per step until it is spent, then the diver surfaces.
        let mut steps = 1;
        while s.diving {
            let p = s.breath_t;
            s = super::step_move(&m, &s, 0, 0, false, 60.0, 300.0, 5.0, DT, &[], body);
            steps += 1;
            if s.diving {
                assert!((s.breath_t - p - DT).abs() < 1e-9);
            }
            assert!(steps < 400, "never surfaced");
        }
        assert!(s.breath_t >= body.breath, "surfaced because the breath ran out: {}", s.breath_t);
        let spent = s.breath_t;
        s = super::step_move(&m, &s, 0, 0, false, 60.0, 300.0, 5.0, DT, &[], body);
        assert!((spent - s.breath_t - DT).abs() < 1e-9, "the breath refills at the surface by dt per step");
        // A second press toggles it back off.
        let mut s = MoveState::at(4.5 * TILE, 40.0);
        s = east(&m, &s, true, body);
        assert!(s.diving);
        s = east(&m, &s, true, body);
        assert!(!s.diving);
    }

    #[test]
    fn dive_needs_skills_and_deep_water() {
        let m = river();
        let swim_only = WaterBody { traits: crate::defs::races::Traits { swim: true, ..Default::default() }, breath: BREATH };
        for (name, at, body) in [("floor", 1.5 * TILE, ranger()), ("shallow", 1.5 * TILE, ranger()), ("deep, swim only", 4.5 * TILE, swim_only), ("deep, nobody", 4.5 * TILE, plain())] {
            let mut m = m.clone();
            if name == "shallow" {
                m.set(1, 2, Tile::ShallowWater);
            }
            let y = if name == "shallow" { 2.5 * TILE } else { 40.0 };
            let s = MoveState::at(at, y);
            let n = super::step_move(&m, &s, 0, 0, true, 60.0, 300.0, 5.0, DT, &[], body);
            assert!(!n.diving, "{name}");
        }
    }

    #[test]
    fn leaving_deep_water_ends_the_dive() {
        let m = river();
        let body = ranger();
        // Walking out.
        let mut s = MoveState { diving: true, breath_t: 1.0, water_t: 1.0, ..MoveState::at(2.5 * TILE, 40.0) };
        s = super::step_move(&m, &s, -1, 0, false, 60.0, 300.0, 5.0, DT, &[], body);
        assert_eq!((s.diving, s.breath_t), (false, 0.0));
        // Dashing out: the dash starts over deep water.
        let mut s = MoveState { diving: true, breath_t: 1.0, water_t: 1.0, dash_t: 0.2, dash_dx: 1.0, ..MoveState::at(4.5 * TILE, 40.0) };
        s = super::step_move(&m, &s, 0, 0, false, 60.0, 300.0, 5.0, DT, &[], body);
        assert_eq!((s.diving, s.breath_t, s.water_t), (false, 0.0, 0.0));
        // Pushed out, a diver on the floor: the same.
        let mut s = MoveState { diving: true, breath_t: 1.0, water_t: 1.0, knock_vx: 100.0, ..MoveState::at(2.5 * TILE, 40.0) };
        s = super::step_move(&m, &s, 0, 0, false, 60.0, 300.0, 5.0, DT, &[], body);
        assert_eq!((s.diving, s.breath_t), (false, 0.0));
    }

    /// The same numbers are asserted by the client's `sim.test.ts` ("walk-in and walk-out numbers"): a drift on either side fails.
    #[test]
    fn walk_in_and_out_numbers() {
        let mut m = room();
        for y in 1..9 {
            for x in 3..=6 {
                m.set(x, y, Tile::DeepWater);
            }
        }
        let mut s = MoveState::at(20.0, 40.0);
        let mut got = Vec::new();
        for i in 1..=260 {
            s = step_move(&m, &s, 1, 0, 60.0, 300.0, 5.0, 1.0 / 60.0, &[]);
            if [28, 30, 60, 100, 140, 200, 215, 260].contains(&i) {
                got.push((i, s.x, s.water_t));
            }
        }
        let want = [(28, 48.0, 0.0), (30, 48.7, 0.03333333333333333), (60, 59.200000000000045, 0.5333333333333333), (100, 73.19999999999992, 1.2000000000000006), (140, 87.19999999999969, 1.866666666666665), (200, 108.19999999999935, 2.8666666666666614), (215, 116.04999999999929, 0.0), (260, 139.0, 0.0)];
        assert_eq!(got.len(), want.len());
        for (g, w) in got.iter().zip(want) {
            assert!(g.0 == w.0 && (g.1 - w.1).abs() < 1e-9 && (g.2 - w.2).abs() < 1e-9, "{g:?} vs {w:?}");
        }
    }

    #[test]
    fn a_dash_stops_the_water_clock() {
        let mut m = room();
        for y in 1..9 {
            m.set(3, y, Tile::DeepWater);
            m.set(4, y, Tile::DeepWater);
        }
        let mut s = MoveState { dash_t: 0.3, dash_dx: 1.0, ..MoveState::at(3.5 * TILE, 40.0) };
        s = step_move(&m, &s, 0, 0, 60.0, 300.0, 5.0, 1.0 / 60.0, &[]);
        assert_eq!(s.water_t, 0.0);
        assert!((s.x - (3.5 * TILE + 300.0 / 60.0)).abs() < 1e-9, "dash speed: {}", s.x);
    }

    #[test]
    fn a_push_slides_its_distance_ignores_input_and_crosses_deep_water() {
        let dt = 1.0 / 60.0;
        let mut m = room();
        for y in 1..9 {
            m.set(5, y, Tile::DeepWater);
        }
        // 36 px to the right while "left" is held: ends about 36 px further right.
        let mut s = MoveState { knock_vx: knock_speed(36.0, dt), ..MoveState::at(56.0, 40.0) };
        let mut steps = 0;
        while s.knocked() {
            s = step_move(&m, &s, -1, 0, 60.0, 300.0, 5.0, dt, &[]);
            steps += 1;
        }
        assert!((s.x - 92.0).abs() < 1.0, "x {}", s.x);
        assert!(steps < 25, "the slide is short: {steps} steps");
        assert_eq!(m.tile_at(Vec2::new(s.x, s.y)), Tile::DeepWater as u8, "pushed into deep water");
        // Walls still stop a push.
        let mut s = MoveState { knock_vx: -knock_speed(60.0, dt), ..MoveState::at(24.0, 40.0) };
        while s.knocked() {
            s = step_move(&m, &s, 0, 0, 60.0, 300.0, 5.0, dt, &[]);
        }
        assert!((s.x - (16.0 + 5.0)).abs() < 1e-9, "x {}", s.x);
    }

    /// A straight river flowing south: deep columns 8..=13 with shallows beside, rows 1..39, banks of floor.
    fn channel() -> Map {
        let mut m = Map::new(24, 40);
        for y in 1..39 {
            for x in 1..23 {
                m.set(x, y, if (8..=13).contains(&x) { Tile::DeepWater } else if (6..=7).contains(&x) || (14..=15).contains(&x) { Tile::ShallowWater } else { Tile::Floor });
            }
        }
        m.river = Some(crate::dungeon::water_shapes::RiverLine { line: vec![11.0; 40], half: vec![5.0; 40], flow: 1 });
        m
    }

    fn drift(m: &Map, s: MoveState, mx: i8, my: i8, speed: f64, body: WaterBody, steps: usize) -> MoveState {
        (0..steps).fold(s, |s, _| super::step_move(m, &s, mx, my, false, speed, 300.0, 5.0, DT, &[], body))
    }

    const MID: f64 = 11.0 * TILE;

    #[test]
    fn a_swimmer_holding_still_drifts_two_tiles_a_second() {
        let s = drift(&channel(), MoveState::at(MID, 4.0 * TILE), 0, 0, 60.0, ranger(), 60);
        assert!((s.y - (4.0 * TILE + 32.0)).abs() < 1e-6, "y {}", s.y);
        assert_eq!(s.x, MID);
    }

    #[test]
    fn a_swimmer_makes_headway_upstream() {
        let s = drift(&channel(), MoveState::at(MID, 20.0 * TILE), 0, -1, 60.0, ranger(), 60);
        assert!(s.y < 20.0 * TILE - 5.0, "y {}", s.y);
    }

    #[test]
    fn a_drowning_hero_is_carried_and_can_leave_sideways() {
        let m = channel();
        let s = drift(&m, MoveState::at(MID, 4.0 * TILE), 0, 0, 60.0, plain(), 60);
        assert!((s.y - (4.0 * TILE + 32.0)).abs() < 1e-6, "carried while the head goes under: {}", s.y);
        let mut s = s;
        for _ in 0..400 {
            if m.tile_at(Vec2::new(s.x, s.y)) == Tile::ShallowWater as u8 {
                break;
            }
            s = drift(&m, s, 1, 0, 60.0, plain(), 1);
        }
        assert_eq!(m.tile_at(Vec2::new(s.x, s.y)), Tile::ShallowWater as u8, "out through the side");
        let y = s.y;
        assert_eq!(drift(&m, s, 0, 0, 60.0, plain(), 30).y, y, "no current in the shallows");
    }

    #[test]
    fn a_dash_ignores_the_current() {
        let s = MoveState { dash_t: 0.2, dash_dx: 1.0, ..MoveState::at(MID, 4.0 * TILE) };
        let n = super::step_move(&channel(), &s, 0, 0, false, 60.0, 300.0, 5.0, DT, &[], ranger());
        assert_eq!(n.y, s.y);
    }

    #[test]
    fn no_current_in_shallows_or_a_pond() {
        let m = channel();
        let s = drift(&m, MoveState::at(6.5 * TILE, 4.0 * TILE), 0, 0, 60.0, plain(), 60);
        assert_eq!(s.y, 4.0 * TILE, "shallows");
        let mut shallow = channel();
        for y in 1..39 {
            for x in 8..=13 {
                shallow.set(x, y, Tile::ShallowWater);
            }
        }
        assert_eq!(drift(&shallow, MoveState::at(MID, 4.0 * TILE), 0, 0, 60.0, plain(), 60).y, 4.0 * TILE, "a shallow channel");
        let mut pond = channel();
        pond.river = None;
        assert_eq!(drift(&pond, MoveState::at(MID, 4.0 * TILE), 0, 0, 60.0, ranger(), 60).y, 4.0 * TILE, "a pond");
    }

    #[test]
    fn the_parapet_holds_a_drifter() {
        let mut m = channel();
        for x in 6..=15 {
            m.set(x, 12, Tile::Barrier);
        }
        let mut s = drift(&m, MoveState::at(MID, 10.0 * TILE), 0, 0, 60.0, ranger(), 120);
        let rest = s.y;
        assert_eq!(rest, 12.0 * TILE - 5.0);
        for _ in 0..60 {
            s = drift(&m, s, 0, 0, 60.0, ranger(), 1);
            assert_eq!(s.y, rest, "rests without jitter");
        }
        let s = drift(&m, s, 1, 0, 60.0, ranger(), 90);
        assert!(s.x > 14.0 * TILE, "walked sideways along the parapet into the shallows: {}", s.x);
        assert_eq!(s.y, rest);
    }

    #[test]
    fn at_a_gap_the_current_carries_onto_the_deck_and_stops() {
        let mut m = channel();
        for x in 5..=16 {
            for y in 13..=15 {
                m.set(x, y, Tile::Road);
            }
            m.set(x, 16, Tile::Barrier);
            if x != 10 && x != 11 {
                m.set(x, 12, Tile::Barrier);
            }
        }
        let s = drift(&m, MoveState::at(11.0 * TILE, 8.0 * TILE), 0, 0, 60.0, plain(), 240);
        assert_eq!(m.tile_at(Vec2::new(s.x, s.y)), Tile::Road as u8);
        assert_eq!(s.water_t, 0.0, "dry on the deck");
        assert_eq!(drift(&m, s, 0, 0, 60.0, plain(), 60).y, s.y, "not carried on");
    }

    #[test]
    fn a_knocked_hero_in_the_channel_still_drifts() {
        let s = MoveState { knock_vx: 40.0, ..MoveState::at(MID - 20.0, 4.0 * TILE) };
        let n = super::step_move(&channel(), &s, 0, 0, false, 60.0, 300.0, 5.0, DT, &[], plain());
        assert!((n.y - s.y - 32.0 * DT).abs() < 1e-9, "dy {}", n.y - s.y);
        assert!(n.x > s.x, "and still pushed");
    }

    #[test]
    fn los_blocked_by_wall() {
        let mut m = room();
        m.set(5, 3, Tile::Wall);
        m.set(5, 4, Tile::Wall);
        m.set(5, 5, Tile::Wall);
        assert!(!line_of_sight(&m, Map::center_of(3, 4), Map::center_of(7, 4)));
        assert!(line_of_sight(&m, Map::center_of(3, 7), Map::center_of(7, 7)));
    }
}
