//! What chests hold besides coins (#462): one loot list for every level, rolled per hero.

use rand::RngExt;

use super::items::{self, ItemId};
use crate::protocol::ClassId;

/// The chance that a chest holds an item for a hero (each living hero rolls on its own). First guess (balancing).
pub const CHEST_ITEM_CHANCE: f64 = 0.35;

/// The chest loot list with its weights (first guesses, balancing): no class starters, no monster gear.
pub const CHEST_LOOT: &[(ItemId, u32)] = {
    use ItemId as I;
    &[
        (I::EmberStaff, 2),
        (I::StaffOfRot, 2),
        (I::BoneStaff, 1),
        (I::NecromancerStaff, 1),
        (I::SummonerStaff, 1),
        (I::Knife, 3),
        (I::GoldenSword, 1),
        (I::FlameTongue, 1),
        (I::WarHammer, 1),
        (I::ThrowingAxes, 2),
        (I::ShortBow, 3),
        (I::SilkRobe, 2),
        (I::LeatherArmor, 3),
        (I::ChainMail, 2),
        (I::PlateArmor, 1),
        (I::RingOfEmbers, 2),
        (I::BandOfVigor, 2),
        (I::RingOfInsight, 2),
        (I::BootsOfHaste, 1),
        (I::IronBoots, 2),
        (I::GirdleOfWarding, 1),
    ]
};

/// One weighted pick from `CHEST_LOOT` among the items `class` can wear (proficiency not needed); `None` if none fits.
pub fn pick(class: ClassId, rng: &mut rand_chacha::ChaCha8Rng) -> Option<ItemId> {
    let fits: Vec<_> = CHEST_LOOT.iter().filter(|(id, _)| items::def(*id).classes.contains(&class)).collect();
    let total: u32 = fits.iter().map(|(_, w)| w).sum();
    if total == 0 {
        return None;
    }
    let mut at = rng.random_range(0..total);
    for &&(id, w) in &fits {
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
    fn chest_loot_holds_only_hero_items_and_no_starters() {
        for &(id, w) in CHEST_LOOT {
            assert!(w > 0 && items::hero_can_hold(&items::def(id)), "{id:?}");
            for c in ClassId::ALL {
                let (melee, ranged) = super::super::classes::def(c).starter;
                assert!(id != melee && Some(id) != ranged, "{id:?} is {c:?}'s starter");
            }
        }
    }

    #[test]
    fn pick_gives_every_class_only_items_it_can_wear() {
        let mut rng = rand_chacha::ChaCha8Rng::seed_from_u64(7);
        for c in ClassId::ALL {
            let mut seen = std::collections::HashSet::new();
            for _ in 0..400 {
                let id = pick(c, &mut rng).expect("every class has loot");
                assert!(items::def(id).classes.contains(&c), "{c:?} got {id:?}");
                seen.insert(id);
            }
            let fits = CHEST_LOOT.iter().filter(|(id, _)| items::def(*id).classes.contains(&c)).count();
            assert_eq!(seen.len(), fits, "{c:?}: every fitting item comes up");
        }
    }
}
