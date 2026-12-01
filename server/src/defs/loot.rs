//! What chests hold besides coins (#462): any item a hero can hold, rolled per hero.

use rand::RngExt;

use super::items::{self, ItemId};

/// The chance that a chest holds an item for a hero (each living hero rolls on its own). First guess (balancing).
pub const CHEST_ITEM_CHANCE: f64 = 0.35;

/// How likely `id` is drawn from a chest, relative to the others; 0 never.
/// shortcut: every item weighs 1 (all equally likely); item tiers set it per item (#467).
pub fn loot_weight(_id: ItemId) -> u32 {
    1
}

/// One weighted pick among every item some hero may hold, whatever the finder's class: a find another class
/// can use is for trading in the party (and selling) later.
pub fn pick(rng: &mut rand_chacha::ChaCha8Rng) -> ItemId {
    let fits: Vec<(ItemId, u32)> = ItemId::ALL.into_iter().filter(|&id| items::hero_can_hold(&items::def(id))).map(|id| (id, loot_weight(id))).collect();
    let total: u32 = fits.iter().map(|(_, w)| w).sum();
    let mut at = rng.random_range(0..total);
    for (id, w) in fits {
        if at < w {
            return id;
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
    fn pick_draws_every_item_a_hero_may_hold_and_nothing_else() {
        let mut rng = rand_chacha::ChaCha8Rng::seed_from_u64(7);
        let seen: std::collections::HashSet<_> = (0..3000).map(|_| pick(&mut rng)).collect();
        let want: std::collections::HashSet<_> = ItemId::ALL.into_iter().filter(|&id| items::hero_can_hold(&items::def(id))).collect();
        assert_eq!(seen, want);
    }
}
