//! Water rules shared by every creature (#346): the state a creature is in, its speed, its breath. The client mirrors them in `sim/water.ts`.
use super::{ChestSpawn, Map, Tile, HEAD_UNDER, SWIM_SPEED, UNDER_SPEED, WADE_SPEED};
use crate::defs::progression::SUNKEN_CHEST_CHANCE;
use crate::defs::races::Traits;
use rand::seq::IndexedRandom;
use rand::RngExt;
use rand_chacha::ChaCha8Rng;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WaterState {
    Dry,
    Wading,
    /// Deep water, head above.
    Swimming,
    /// Deep water, head under.
    Under,
}

/// The traits the water rules read (#460): a creature its effects hold still (speed factor 0: asleep, frozen,
/// petrified, entangled, slowed to nothing) cannot swim or dive, so it sinks and drowns like a non-swimmer.
pub fn held(tr: Traits, speed_mul: f64) -> Traits {
    if speed_mul <= 0.0 { Traits { swim: false, dive: false, ..tr } } else { tr }
}

pub fn water_state(tile: u8, dashing: bool, water_t: f64, diving: bool, tr: Traits) -> WaterState {
    if tile == Tile::ShallowWater as u8 {
        WaterState::Wading
    } else if tile == Tile::DeepWater as u8 && !dashing {
        if if tr.swim { diving } else { water_t >= HEAD_UNDER } { WaterState::Under } else { WaterState::Swimming }
    } else {
        WaterState::Dry
    }
}

pub fn water_speed(s: WaterState, tr: Traits) -> f64 {
    match s {
        _ if tr.unhindered => 1.0,
        WaterState::Dry => 1.0,
        WaterState::Wading => WADE_SPEED,
        WaterState::Swimming if tr.swim => SWIM_SPEED,
        WaterState::Swimming | WaterState::Under => UNDER_SPEED,
    }
}

/// Does the breath run down in this state?
pub fn drains(s: WaterState, tr: Traits) -> bool {
    matches!(s, WaterState::Swimming | WaterState::Under) && !(tr.water_breathing || tr.breathless) && !(tr.swim && s == WaterState::Swimming)
}

/// Seconds of breath used up: grows while it drains, a surface swimmer or water-breather recovers at the same rate, dry land and shallows reset it.
pub fn breath_step(breath_t: f64, s: WaterState, tr: Traits, dt: f64) -> f64 {
    match s {
        WaterState::Dry | WaterState::Wading => 0.0,
        _ if drains(s, tr) => breath_t + dt,
        _ => (breath_t - dt).max(0.0),
    }
}

pub fn can_dive(tile: u8, dashing: bool, tr: Traits) -> bool {
    tr.swim && tr.dive && tile == Tile::DeepWater as u8 && !dashing
}

/// Is the head under, given the seconds in deep water (0 = not in deep water)?
pub fn head_under(water_t: f64, diving: bool, tr: Traits) -> bool {
    water_t > 0.0 && if tr.swim { diving } else { water_t >= HEAD_UNDER }
}

/// The time the drown byte sends: a swimmer's is `HEAD_UNDER` or more while diving, else below it, so a client reading `t >= HEAD_UNDER` sees the right state.
pub fn view_water_t(water_t: f64, diving: bool, tr: Traits) -> f64 {
    if !tr.swim || water_t <= 0.0 {
        water_t
    } else if diving {
        water_t.max(HEAD_UNDER)
    } else {
        water_t.min(HEAD_UNDER - 0.1)
    }
}

/// Every connected body (4-neighbour) of deep water, in row-major order of its first tile.
pub fn deep_bodies(map: &Map) -> Vec<Vec<(i32, i32)>> {
    let deep = |x: i32, y: i32| map.get(x, y) == Tile::DeepWater as u8;
    let mut seen = vec![false; (map.w * map.h) as usize];
    let mut out = Vec::new();
    for y in 0..map.h {
        for x in 0..map.w {
            if !deep(x, y) || seen[(y * map.w + x) as usize] {
                continue;
            }
            seen[(y * map.w + x) as usize] = true;
            let mut body = vec![(x, y)];
            let mut i = 0;
            while i < body.len() {
                let (cx, cy) = body[i];
                i += 1;
                for (nx, ny) in [(cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)] {
                    if deep(nx, ny) && !seen[(ny * map.w + nx) as usize] {
                        seen[(ny * map.w + nx) as usize] = true;
                        body.push((nx, ny));
                    }
                }
            }
            out.push(body);
        }
    }
    out
}

/// Under-water chests (#459): each deep body with a tile that has deep water on all four sides (and is `allowed`)
/// gets one with chance `SUNKEN_CHEST_CHANCE`, on a random such tile. Never a mimic.
pub fn sunken_chests(rng: &mut ChaCha8Rng, map: &Map, allowed: impl Fn(i32, i32) -> bool) -> Vec<ChestSpawn> {
    let deep = |x: i32, y: i32| map.get(x, y) == Tile::DeepWater as u8;
    let mut out = Vec::new();
    for body in deep_bodies(map) {
        let mut spots: Vec<(i32, i32)> = body.into_iter().filter(|&(x, y)| deep(x + 1, y) && deep(x - 1, y) && deep(x, y + 1) && deep(x, y - 1) && allowed(x, y)).collect();
        spots.sort_unstable(); // the flood's order must not matter
        if !spots.is_empty() && rng.random_bool(SUNKEN_CHEST_CHANCE) {
            let &(x, y) = spots.choose(rng).unwrap();
            out.push(ChestSpawn { pos: Map::center_of(x, y), mimic: false });
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::defs::races::Traits;
    use crate::dungeon::{Tile, HEAD_UNDER, SWIM_SPEED, UNDER_SPEED, WADE_SPEED};

    const DEEP: u8 = Tile::DeepWater as u8;
    const SHALLOW: u8 = Tile::ShallowWater as u8;
    const FLOOR: u8 = Tile::Floor as u8;
    const SWIMMER: Traits = Traits { swim: true, ..NONE };
    const NONE: Traits = Traits { phasing: false, invisibility: false, knock_immune: false, bodiless: false, breathless: false, swim: false, dive: false, water_breathing: false, unhindered: false };

    #[test]
    fn water_state_table() {
        use WaterState::*;
        assert_eq!(water_state(FLOOR, false, 0.0, false, NONE), Dry);
        assert_eq!(water_state(SHALLOW, false, 0.0, true, SWIMMER), Wading);
        assert_eq!(water_state(DEEP, true, 5.0, false, NONE), Dry, "dashing");
        assert_eq!(water_state(DEEP, false, 0.5, false, NONE), Swimming);
        assert_eq!(water_state(DEEP, false, 1.3, false, NONE), Under);
        assert_eq!(water_state(DEEP, false, 1.3, false, SWIMMER), Swimming);
        assert_eq!(water_state(DEEP, false, 0.5, true, SWIMMER), Under);
        assert_eq!(water_state(DEEP, false, 0.5, true, NONE), Swimming, "a non-swimmer ignores diving");
    }

    #[test]
    fn water_speed_table() {
        use WaterState::*;
        let un = Traits { unhindered: true, ..NONE };
        for (s, def, sw) in [(Wading, WADE_SPEED, WADE_SPEED), (Swimming, UNDER_SPEED, SWIM_SPEED), (Under, UNDER_SPEED, UNDER_SPEED)] {
            assert_eq!(water_speed(s, NONE), def, "{s:?}");
            assert_eq!(water_speed(s, SWIMMER), sw, "{s:?}");
            assert_eq!(water_speed(s, un), 1.0, "{s:?}");
        }
        assert_eq!(water_speed(Dry, NONE), 1.0);
        assert_eq!(water_speed(Dry, SWIMMER), 1.0);
        assert_eq!(water_speed(Dry, un), 1.0);
    }

    #[test]
    fn breath_drains_refills_and_resets() {
        use WaterState::*;
        let diver = Traits { dive: true, ..SWIMMER };
        assert_eq!(breath_step(1.0, Swimming, NONE, 0.5), 1.5);
        assert_eq!(breath_step(0.0, Swimming, NONE, 0.5), 0.5, "from entry");
        assert_eq!(breath_step(1.0, Swimming, SWIMMER, 0.4), 0.6);
        assert_eq!(breath_step(0.2, Swimming, SWIMMER, 0.4), 0.0);
        assert_eq!(breath_step(1.0, Under, diver, 0.5), 1.5);
        for tr in [Traits { water_breathing: true, ..NONE }, Traits { breathless: true, ..NONE }] {
            assert_eq!(breath_step(1.0, Under, tr, 0.5), 0.5);
            assert_eq!(breath_step(0.0, Swimming, tr, 0.5), 0.0);
        }
        assert_eq!(breath_step(1.0, Dry, NONE, 0.5), 0.0);
        assert_eq!(breath_step(1.0, Wading, NONE, 0.5), 0.0);
    }

    #[test]
    fn held_still_no_swimming() {
        let diver = Traits { dive: true, breathless: true, ..SWIMMER };
        assert_eq!(held(diver, 0.0), Traits { swim: false, dive: false, ..diver });
        assert_eq!(held(diver, 0.1), diver);
    }

    #[test]
    fn only_a_swimming_diver_may_dive() {
        let diver = Traits { dive: true, ..SWIMMER };
        assert!(can_dive(DEEP, false, diver));
        assert!(!can_dive(DEEP, true, diver), "dashing");
        assert!(!can_dive(SHALLOW, false, diver));
        assert!(!can_dive(DEEP, false, SWIMMER), "swim without dive");
        assert!(!can_dive(DEEP, false, Traits { dive: true, ..NONE }), "dive without swim");
    }

    #[test]
    fn view_water_t_reads_the_state() {
        let head_under_of_view = |t: f64| t >= HEAD_UNDER;
        for tr in [NONE, SWIMMER] {
            for diving in [false, true] {
                for t in [0.0, 0.5, 1.3, 4.0] {
                    assert_eq!(head_under_of_view(view_water_t(t, diving, tr)), head_under(t, diving, tr), "t {t} diving {diving} swim {}", tr.swim);
                }
            }
        }
    }
}
