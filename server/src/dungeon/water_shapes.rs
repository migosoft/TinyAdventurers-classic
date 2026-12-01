//! Pure shapes for ponds, streams and rivers (tile coordinates; a tile (x, y) has its centre at (x + 0.5, y + 0.5)).

use super::Tile;
use rand::RngExt;
use rand_chacha::ChaCha8Rng;
use std::ops::Range;

/// One ellipse of a pond's shape: centre and radii in tiles.
#[derive(Clone, Debug)]
pub struct Blob {
    pub cx: f64,
    pub cy: f64,
    pub rx: f64,
    pub ry: f64,
}

pub const DEEP_IN: f64 = 3.0; // balancing
const WOBBLE_AMP: f64 = 0.6; // balancing
const WOBBLE_WAVE: f64 = 4.0; // balancing
const PATH_STEP: f64 = 3.0; // balancing
const PATH_SWING: f64 = 1.5; // balancing

fn lattice(seed: u32, ix: i32, iy: i32) -> f64 {
    let mut h = seed ^ (ix as u32).wrapping_mul(0x9E37_79B1) ^ (iy as u32).wrapping_mul(0x85EB_CA77);
    h ^= h >> 15;
    h = h.wrapping_mul(0x2C1B_3C6D);
    h ^= h >> 12;
    h = h.wrapping_mul(0x297A_2D39);
    h ^= h >> 15;
    h as f64 / u32::MAX as f64 * 2.0 - 1.0
}

fn wobble(seed: u32, x: f64, y: f64) -> f64 {
    let (u, v) = (x / WOBBLE_WAVE, y / WOBBLE_WAVE);
    let (ix, iy) = (u.floor(), v.floor());
    let (fx, fy) = (u - ix, v - iy);
    let (sx, sy) = (fx * fx * (3.0 - 2.0 * fx), fy * fy * (3.0 - 2.0 * fy));
    let (ix, iy) = (ix as i32, iy as i32);
    let top = lattice(seed, ix, iy) * (1.0 - sx) + lattice(seed, ix + 1, iy) * sx;
    let bottom = lattice(seed, ix, iy + 1) * (1.0 - sx) + lattice(seed, ix + 1, iy + 1) * sx;
    (top * (1.0 - sy) + bottom * sy) * WOBBLE_AMP
}

/// Signed distance-like value: > 0 inside the union of the blobs, about "tiles inside", with a wobbled edge.
pub fn inside(blobs: &[Blob], wobble_seed: u32, x: f64, y: f64) -> f64 {
    plain(blobs, x, y) + wobble(wobble_seed, x, y)
}

/// `inside` without the wobble.
fn plain(blobs: &[Blob], x: f64, y: f64) -> f64 {
    blobs
        .iter()
        .map(|b| {
            let (dx, dy) = ((x - b.cx) / b.rx, (y - b.cy) / b.ry);
            (1.0 - (dx * dx + dy * dy).sqrt()) * b.rx.min(b.ry)
        })
        .fold(f64::NEG_INFINITY, f64::max)
}

/// Every tile whose centre is inside (the wobbled value is > 0). `DeepWater` where the UNWOBBLED value is >= `DEEP_IN`
/// and all 8 neighbours are water, else `ShallowWater`: the wobble shapes the shore only, so a blob whose smaller
/// radius is below `DEEP_IN` is always all shallow. One piece is only tested for blobs of radius 3 and more.
pub fn blob_tiles(blobs: &[Blob], wobble_seed: u32) -> Vec<(i32, i32, Tile)> {
    let margin = |b: &Blob| (WOBBLE_AMP * b.rx.max(b.ry) / b.rx.min(b.ry)).ceil() as i32 + 1;
    let min_x = blobs.iter().map(|b| (b.cx - b.rx).floor() as i32 - margin(b)).min().unwrap_or(0);
    let max_x = blobs.iter().map(|b| (b.cx + b.rx).ceil() as i32 + margin(b)).max().unwrap_or(0);
    let min_y = blobs.iter().map(|b| (b.cy - b.ry).floor() as i32 - margin(b)).min().unwrap_or(0);
    let max_y = blobs.iter().map(|b| (b.cy + b.ry).ceil() as i32 + margin(b)).max().unwrap_or(0);
    shape_tiles(min_x..max_x + 1, min_y..max_y + 1, |x, y| inside(blobs, wobble_seed, x, y), |x, y| plain(blobs, x, y))
}

/// The tiles of any shape: `inside` is the wobbled value (water where > 0), `plain` the same without the wobble.
/// `DeepWater` where `plain >= DEEP_IN` and all 8 neighbours are water, else `ShallowWater`. One deep rule for pond and river.
pub fn shape_tiles(xs: Range<i32>, ys: Range<i32>, inside: impl Fn(f64, f64) -> f64, plain: impl Fn(f64, f64) -> f64) -> Vec<(i32, i32, Tile)> {
    let val = |x: i32, y: i32| inside(x as f64 + 0.5, y as f64 + 0.5);
    let mut out = Vec::new();
    for y in ys {
        for x in xs.clone() {
            if val(x, y) <= 0.0 {
                continue;
            }
            let ringed = (-1..=1).all(|dy| (-1..=1).all(|dx| val(x + dx, y + dy) > 0.0));
            let deep = plain(x as f64 + 0.5, y as f64 + 0.5) >= DEEP_IN && ringed;
            let tile = if deep { Tile::DeepWater } else { Tile::ShallowWater };
            out.push((x, y, tile));
        }
    }
    out
}

/// A river's centre line and half width, one entry per map row (tiles). `flow` 1 = south (+y), -1 = north.
/// The server builds the tables from sines once; the client gets only the tables, so everything below uses `+ - * / sqrt floor abs min max`.
#[derive(Clone, Debug)]
#[allow(dead_code)] // used from task 3.2 on (#361)
pub struct RiverLine {
    pub line: Vec<f64>,
    pub half: Vec<f64>,
    pub flow: i8,
}

/// `table` at height `y`: linear between row middles (`y - 0.5`), clamped at both ends.
fn table_at(table: &[f64], y: f64) -> f64 {
    let p = (y - 0.5).max(0.0).min((table.len() - 1) as f64);
    let i = p.floor();
    let k = i as usize;
    let next = (k + 1).min(table.len() - 1);
    table[k] + (table[next] - table[k]) * (p - i)
}

#[allow(dead_code)] // used from task 3.2 on (#361)
pub fn line_at(r: &RiverLine, y: f64) -> f64 {
    table_at(&r.line, y)
}

#[allow(dead_code)] // used from task 3.2 on (#361)
pub fn half_at(r: &RiverLine, y: f64) -> f64 {
    table_at(&r.half, y)
}

/// Tiles inside the river's banks at (x, y), without the wobble: `half_at - |x - line_at|`.
#[allow(dead_code)] // used from task 3.2 on (#361)
pub fn river_plain(r: &RiverLine, x: f64, y: f64) -> f64 {
    half_at(r, y) - (x - line_at(r, y)).abs()
}

#[allow(dead_code)] // used from task 3.2 on (#361)
pub fn river_inside(r: &RiverLine, seed: u32, x: f64, y: f64) -> f64 {
    river_plain(r, x, y) + wobble(seed, x, y)
}

pub const CURRENT_SPEED: f64 = 32.0; // px/s; balancing

/// The river's push at (x, y) in tiles, px/s: zero unless the tile is deep water inside the river's span.
/// Direction is the line's slope (a central difference over the rows around, one-sided at the first and last row) as (d, 1), times `flow`.
#[allow(dead_code)] // used from task 3.2 on (#361)
pub fn current_at(r: &RiverLine, tile: u8, x: f64, y: f64) -> (f64, f64) {
    if tile != Tile::DeepWater as u8 || (x - line_at(r, y)).abs() > half_at(r, y) {
        return (0.0, 0.0);
    }
    let last = r.line.len() - 1;
    let row = (y.floor().max(0.0) as usize).min(last);
    let (lo, hi) = (row.saturating_sub(1), (row + 1).min(last));
    let d = if hi > lo { (r.line[hi] - r.line[lo]) / (hi - lo) as f64 } else { 0.0 };
    let k = r.flow as f64 * CURRENT_SPEED / (d * d + 1.0).sqrt();
    (d * k, k)
}

/// A gently winding polyline from `from` to `to` (tile coordinates), a point about every 3 tiles, sideways swing at most 1.5 tiles.
pub fn winding_path(rng: &mut ChaCha8Rng, from: (f64, f64), to: (f64, f64)) -> Vec<(f64, f64)> {
    let (dx, dy) = (to.0 - from.0, to.1 - from.1);
    let len = (dx * dx + dy * dy).sqrt();
    let n = ((len / PATH_STEP).round() as usize).max(1);
    let (nx, ny) = if len > 0.0 { (-dy / len, dx / len) } else { (0.0, 0.0) };
    (0..=n)
        .map(|i| {
            let t = i as f64 / n as f64;
            // the sine keeps both ends exactly on `from` and `to`
            let side = if i == 0 || i == n { 0.0 } else { rng.random_range(-1.0..=1.0) * PATH_SWING * (t * std::f64::consts::PI).sin() };
            (from.0 + dx * t + nx * side, from.1 + dy * t + ny * side)
        })
        .collect()
}

/// The 4-connected line of tiles under a polyline, in order, without repeats.
/// A tile the line comes back to cuts the loop out, so the line stays 4-connected and repeat-free.
pub fn path_tiles(path: &[(f64, f64)]) -> Vec<(i32, i32)> {
    let mut out: Vec<(i32, i32)> = Vec::new();
    let push = |t: (i32, i32), out: &mut Vec<(i32, i32)>| match out.iter().position(|&o| o == t) {
        Some(i) => out.truncate(i + 1),
        None => out.push(t),
    };
    for (i, w) in path.windows(2).enumerate() {
        let steps = (((w[1].0 - w[0].0).hypot(w[1].1 - w[0].1)) / 0.25).ceil().max(1.0) as usize;
        for s in (if i == 0 { 0 } else { 1 })..=steps {
            let t = s as f64 / steps as f64;
            let tile = ((w[0].0 + (w[1].0 - w[0].0) * t).floor() as i32, (w[0].1 + (w[1].1 - w[0].1) * t).floor() as i32);
            if let Some(&last) = out.last() {
                if last.0 != tile.0 && last.1 != tile.1 {
                    push((tile.0, last.1), &mut out); // a diagonal step goes through a corner tile
                }
            }
            push(tile, &mut out);
        }
    }
    if out.is_empty() {
        if let Some(p) = path.first() {
            out.push((p.0.floor() as i32, p.1.floor() as i32));
        }
    }
    debug_assert!(out.windows(2).all(|w| (w[0].0 - w[1].0).abs() + (w[0].1 - w[1].1).abs() == 1));
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand::SeedableRng;
    use std::collections::HashSet;

    fn blob(cx: f64, cy: f64, rx: f64, ry: f64) -> Blob {
        Blob { cx, cy, rx, ry }
    }

    #[test]
    fn one_blob_is_an_ellipse() {
        let b = [blob(20.0, 20.0, 6.0, 4.0)];
        assert!(inside(&b, 1, 20.0, 20.0) > 3.0);
        assert!(inside(&b, 1, 20.0 + 6.0 + 2.0, 20.0) < 0.0);
        assert!(inside(&b, 1, 20.0, 20.0 + 4.0 + 2.0) < 0.0);
    }

    #[test]
    fn tiles_are_one_piece() {
        let mut rng = ChaCha8Rng::seed_from_u64(7);
        for seed in 0..200u32 {
            let mut blobs = vec![blob(50.0, 50.0, rng.random_range(3.0..8.0), rng.random_range(3.0..8.0))];
            for _ in 0..rng.random_range(1..4) {
                let p = &blobs[blobs.len() - 1];
                let (a, r) = (rng.random_range(0.0..std::f64::consts::TAU), rng.random_range(0.0..0.7));
                let (cx, cy) = (p.cx + a.cos() * p.rx * r, p.cy + a.sin() * p.ry * r);
                blobs.push(blob(cx, cy, rng.random_range(3.0..8.0), rng.random_range(3.0..8.0)));
            }
            let tiles = blob_tiles(&blobs, seed);
            let set: HashSet<(i32, i32)> = tiles.iter().map(|t| (t.0, t.1)).collect();
            let mut seen = HashSet::new();
            let mut stack = vec![(tiles[0].0, tiles[0].1)];
            while let Some(c) = stack.pop() {
                if !set.contains(&c) || !seen.insert(c) {
                    continue;
                }
                stack.extend([(c.0 + 1, c.1), (c.0 - 1, c.1), (c.0, c.1 + 1), (c.0, c.1 - 1)]);
            }
            assert_eq!(seen.len(), set.len(), "seed {seed}");
        }
    }

    #[test]
    fn deep_is_ringed_by_shallow() {
        let tiles = blob_tiles(&[blob(30.0, 30.0, 9.0, 7.0), blob(36.0, 32.0, 6.0, 6.0)], 3);
        let water: HashSet<(i32, i32)> = tiles.iter().map(|t| (t.0, t.1)).collect();
        assert!(tiles.iter().any(|t| t.2 == Tile::DeepWater));
        for &(x, y, t) in &tiles {
            if t == Tile::DeepWater {
                for dy in -1..=1 {
                    for dx in -1..=1 {
                        assert!(water.contains(&(x + dx, y + dy)));
                    }
                }
            }
        }
    }

    #[test]
    fn deep_is_two_tiles_from_the_shore() {
        for seed in 0..50 {
            let tiles = blob_tiles(&[blob(30.0, 30.0, 6.0, 5.0)], seed);
            let water: HashSet<(i32, i32)> = tiles.iter().map(|t| (t.0, t.1)).collect();
            assert!(tiles.iter().any(|t| t.2 == Tile::DeepWater), "seed {seed}");
            let deep: Vec<_> = tiles.iter().filter(|t| t.2 == Tile::DeepWater).collect();
            // The wobble can pinch a ring of shallows to one tile in a few places, so most (not all) have two.
            let two = deep.iter().filter(|t| (-2..=2).all(|dy| (-2..=2).all(|dx| water.contains(&(t.0 + dx, t.1 + dy))))).count();
            assert!(two * 10 >= deep.len() * 9, "seed {seed}: {two} of {}", deep.len());
        }
    }

    #[test]
    fn a_small_blob_is_all_shallow() {
        for seed in 0..100 {
            for c in [10.0, 10.5] {
                let tiles = blob_tiles(&[blob(c, c, 1.5, 1.5)], seed);
                assert!(!tiles.is_empty());
                assert!(tiles.iter().all(|t| t.2 == Tile::ShallowWater), "seed {seed} at {c}");
            }
        }
    }

    #[test]
    fn path_tiles_are_4_connected_and_end_at_both_ends() {
        for seed in 0..20 {
            let mut rng = ChaCha8Rng::seed_from_u64(seed);
            for (from, to, first, last) in [((3.2, 4.7), (40.5, 22.1), (3, 4), (40, 22)), ((10.4, 3.1), (12.7, 45.9), (10, 3), (12, 45))] {
                let tiles = path_tiles(&winding_path(&mut rng, from, to));
                assert_eq!(tiles[0], first);
                assert_eq!(*tiles.last().unwrap(), last);
                for w in tiles.windows(2) {
                    assert_eq!((w[0].0 - w[1].0).abs() + (w[0].1 - w[1].1).abs(), 1, "{w:?}");
                }
                assert_eq!(tiles.len(), tiles.iter().collect::<HashSet<_>>().len());
            }
        }
    }

    #[test]
    fn winding_path_stays_within_reach() {
        let mut rng = ChaCha8Rng::seed_from_u64(2);
        let (from, to) = ((5.0, 5.0), (45.0, 25.0));
        let (dx, dy): (f64, f64) = (to.0 - from.0, to.1 - from.1);
        let len = (dx * dx + dy * dy).sqrt();
        let path = winding_path(&mut rng, from, to);
        assert_eq!((path[0], *path.last().unwrap()), (from, to));
        for p in &path {
            let off = ((p.0 - from.0) * dy - (p.1 - from.1) * dx).abs() / len;
            assert!(off <= 1.5 + 1e-9, "{off}");
        }
    }

    #[test]
    fn blob_tiles_is_unchanged() {
        // (tile count, deep count, FNV-1a of every (x, y, tile) in order), pinned before `blob_tiles` called `shape_tiles`
        let sets: [(Vec<Blob>, u32); 3] = [
            (vec![blob(20.0, 20.0, 6.0, 4.0)], 9),
            (vec![blob(30.0, 30.0, 9.0, 7.0), blob(36.0, 32.0, 6.0, 6.0)], 3),
            (vec![blob(10.0, 10.0, 1.5, 1.5), blob(14.0, 12.0, 4.0, 3.0), blob(12.0, 16.0, 5.0, 5.0)], 77),
        ];
        let pins = [(74usize, 4usize, 2575325431234445811u64), (239, 90, 363717051696267798), (103, 12, 3396546662618667882)];
        for (i, (blobs, seed)) in sets.iter().enumerate() {
            let tiles = blob_tiles(blobs, *seed);
            let mut h = 0xcbf2_9ce4_8422_2325u64;
            for &(x, y, t) in &tiles {
                for b in [x as u32, y as u32, t as u32] {
                    h = (h ^ b as u64).wrapping_mul(0x0100_0000_01b3);
                }
            }
            let deep = tiles.iter().filter(|t| t.2 == Tile::DeepWater).count();
            assert_eq!((tiles.len(), deep, h), pins[i], "set {i}");
        }
    }

    fn river(line: Vec<f64>, half: f64, flow: i8) -> RiverLine {
        RiverLine { half: vec![half; line.len()], line, flow }
    }

    #[test]
    fn line_at_hits_the_table_at_row_middles() {
        let r = RiverLine { line: vec![10.0, 12.0, 20.0], half: vec![5.0, 6.0, 8.0], flow: 1 };
        for i in 0..3 {
            assert_eq!(line_at(&r, i as f64 + 0.5), r.line[i]);
            assert_eq!(half_at(&r, i as f64 + 0.5), r.half[i]);
        }
        assert_eq!(line_at(&r, 1.0), 11.0); // halfway between rows 0 and 1
        assert_eq!(half_at(&r, 2.0), 7.0);
        assert_eq!((line_at(&r, 0.0), line_at(&r, -9.0)), (10.0, 10.0)); // clamped at the ends
        assert_eq!((line_at(&r, 3.0), line_at(&r, 99.0)), (20.0, 20.0));
    }

    #[test]
    fn a_straight_river_is_water_within_its_half_width() {
        let r = river(vec![30.0; 40], 7.0, 1);
        let tiles = shape_tiles(0..60, 0..40, |x, y| river_inside(&r, 5, x, y), |x, y| river_plain(&r, x, y));
        let kind: std::collections::HashMap<(i32, i32), Tile> = tiles.iter().map(|t| ((t.0, t.1), t.2)).collect();
        for y in 0..40 {
            for x in 0..60 {
                let d = (x as f64 + 0.5 - 30.0).abs();
                if d < 7.0 - 0.6 {
                    assert!(kind.contains_key(&(x, y)), "({x}, {y}) should be water");
                }
                if d > 7.0 + 0.6 {
                    assert!(!kind.contains_key(&(x, y)), "({x}, {y}) should be land");
                }
            }
        }
        let deep = (0..60).filter(|&x| kind.get(&(x, 20)) == Some(&Tile::DeepWater)).count();
        assert_eq!(deep, 8); // a 14-wide river has an 8-wide channel
    }

    #[test]
    fn the_current_follows_the_line() {
        let deep = Tile::DeepWater as u8;
        let straight = river(vec![30.0; 40], 7.0, 1);
        assert_eq!(current_at(&straight, deep, 30.0, 10.5), (0.0, CURRENT_SPEED));
        assert_eq!(current_at(&river(vec![30.0; 40], 7.0, -1), deep, 30.0, 10.5), (0.0, -CURRENT_SPEED));
        let slanted = river((0..40).map(|i| 20.0 + 0.1 * i as f64).collect(), 7.0, -1);
        for y in [0.2, 10.5, 39.9] {
            let (cx, cy) = current_at(&slanted, deep, 22.0, y);
            assert!((cx.hypot(cy) - CURRENT_SPEED).abs() < 1e-9, "{y}");
            assert!((cx / cy - 0.1).abs() < 1e-9 && cy < 0.0, "{y}"); // direction (d, 1) times flow
        }
    }

    #[test]
    fn no_current_outside_deep_water_or_outside_the_span() {
        let r = river(vec![30.0; 40], 7.0, 1);
        assert_eq!(current_at(&r, Tile::ShallowWater as u8, 30.0, 10.5), (0.0, 0.0));
        assert_eq!(current_at(&r, Tile::Floor as u8, 30.0, 10.5), (0.0, 0.0));
        assert_eq!(current_at(&r, Tile::DeepWater as u8, 38.0, 10.5), (0.0, 0.0)); // a pond's deep water beside the river
    }

    #[test]
    fn same_seed_same_shape() {
        let b = [blob(20.0, 20.0, 6.0, 4.0)];
        assert_eq!(blob_tiles(&b, 9), blob_tiles(&b, 9));
        assert_ne!(blob_tiles(&b, 9), blob_tiles(&b, 10));
    }
}
