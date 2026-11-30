//! What chests hold besides coins (#462): any item a hero of the class can hold, rolled per hero.

use rand::RngExt;

use super::items::{self, ItemId};
use crate::protocol::ClassId;

/// The chance that a chest holds an item for a hero (each living hero rolls on its own). First guess (balancing).
pub const CHEST_ITEM_CHANCE: f64 = 0.35;

/// How likely `id` is drawn from a chest, relative to the others; 0 never.
/// shortcut: every item weighs 1 (all equally likely); item tiers set it per item (#467).
pub fn loot_weight(_id: ItemId) -> u32 {
    1
}

/// One weighted pick among the items a hero of `class` may hold (as `Progress::add_item` allows; proficiency not
/// needed); `None` if none fits.
pub fn pick(class: ClassId, rng: &mut rand_chacha::ChaCha8Rng) -> Option<ItemId> {
    let fits: Vec<(ItemId, u32)> = ItemId::ALL
        .into_iter()
        .filter(|&id| {
            let d = items::def(id);
            items::hero_can_hold(&d) && d.classes.contains(&class)
        })
        .map(|id| (id, loot_weight(id)))
        .collect();
    let total: u32 = fits.iter().map(|(_, w)| w).sum();
    if total == 0 {
        return None;
    }
    let mut at = rng.random_range(0..total);
    for (id, w) in fits {
        if at < w {
            return Some(id);
        }
        at -= w;
    }
    unreachable!("at < total")
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand::SeedableRng;

    #[test]
    fn pick_gives_every_class_every_item_it_may_hold_and_nothing_else() {
        let mut rng = rand_chacha::ChaCha8Rng::seed_from_u64(7);
        for c in ClassId::ALL {
            let mut seen = std::collections::HashSet::new();
            for _ in 0..2000 {
                seen.insert(pick(c, &mut rng).expect("every class has loot"));
            }
            let want: std::collections::HashSet<_> =
                ItemId::ALL.into_iter().filter(|&id| items::hero_can_hold(&items::def(id)) && items::def(id).classes.contains(&c)).collect();
            assert_eq!(seen, want, "{c:?}");
        }
    }
}
