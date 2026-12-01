use super::attributes::{AttrSources, Attributes};
use super::races::{self, Adjust, Race, Profile};
use super::abilities::AbilityId;
use super::items::ItemId;
use super::kinds::EntityKind;
use crate::protocol::BossId;

#[derive(Debug, Clone, Copy)]
pub struct BossDef {
    pub kind: EntityKind,
    /// At the boss's own CON (10 + modifier); scaled by party size.
    pub hp: f64,
    pub radius: f64,
    /// How much larger its radius is than its base body's (0 unless it has grown): the breath and the Smash reach that much further.
    pub grown: f64,
    /// At the boss's own CON (10 + modifier).
    pub speed: f64,
    /// The kind's modifier from 10; read the Attributes through `attr_sources(…).total()`.
    pub attr_mods: Attributes,
    /// Never pushed.
    pub weight: f64,
    /// The abilities it uses, as the scripts choose them.
    pub abilities: &'static [AbilityId],
    /// What the abilities use: the first melee weapon is the one Strike and Smash take.
    pub weapons: &'static [ItemId],
}

pub fn def(id: BossId) -> BossDef {
    use AbilityId::*;
    use ItemId::*;
    match id {
        // The ice demon holds the fire demon's kit until its own weapons and abilities come (#442).
        BossId::FireDemon => BossDef { kind: EntityKind::FireDemon, hp: 1300.0, radius: 11.0, grown: 0.0, speed: 50.0, attr_mods: Attributes::new(12, 4, 10, 4, 6, 10), weight: 40.0, abilities: &[Strike, Cleave, Swoop, RingOfFire, TailWhip, Fireball, FireBreath, Smash], weapons: &[DemonClaws, BurningScimitar, DemonTail] },
        BossId::IceDemon => BossDef { kind: EntityKind::IceDemon, hp: 1300.0, radius: 11.0, grown: 0.0, speed: 50.0, attr_mods: Attributes::new(12, 4, 10, 4, 6, 10), weight: 40.0, abilities: &[Strike, Cleave, Swoop, RingOfFrost, TailWhip, FrostBall, FrostBreath, Smash], weapons: &[IceClaws, IceScimitar, DemonTail] },
        BossId::Lich => BossDef { kind: EntityKind::Lich, hp: 900.0, radius: 8.0, grown: 0.0, speed: 34.0, attr_mods: Attributes::new(0, 4, 4, 12, 8, 6), weight: 40.0, abilities: &[Nova, GloomBolts, BlindingCurse, SleepMist, StoneGaze, RaiseDead], weapons: &[] },
        BossId::RedDragon => dragon(EntityKind::RedDragon, RED_DRAGON_SIZE, 2000.0, Attributes::new(14, 0, 12, 6, 4, 10), &[Strike, AbilityId::Bite, TailWhip, FireBreath, Smash, Fireball], &[DragonClaws, DragonBite, DragonTail]),
        // The white dragon holds the red one's kit until its own comes (#377).
        BossId::WhiteDragon => dragon(EntityKind::WhiteDragon, WHITE_DRAGON_SIZE, 1700.0, Attributes::new(12, 0, 10, 4, 2, 8), &[Strike, AbilityId::Bite, TailWhip, FireBreath, Smash, Fireball], &[DragonClaws, DragonBite, DragonTail]),
    }
}

/// How many times the old dragon (radius 17, height 51, flight lift 17) each dragon is. First guesses (#377).
pub const RED_DRAGON_SIZE: f64 = 2.5;
pub const WHITE_DRAGON_SIZE: f64 = 0.8 * RED_DRAGON_SIZE;
const DRAGON_BASE_RADIUS: f64 = 17.0;
/// The old dragon's body height and flight lift (px), which the size multiplies.
pub const DRAGON_BASE_HEIGHT: f64 = 51.0;
pub const FLIGHT_BASE_LIFT: f64 = 17.0;

/// A dragon's size (1 for the other bosses).
pub fn size(id: BossId) -> f64 {
    match id {
        BossId::RedDragon => RED_DRAGON_SIZE,
        BossId::WhiteDragon => WHITE_DRAGON_SIZE,
        _ => 1.0,
    }
}

fn dragon(kind: EntityKind, size: f64, hp: f64, attr_mods: Attributes, abilities: &'static [AbilityId], weapons: &'static [ItemId]) -> BossDef {
    BossDef { kind, hp, radius: DRAGON_BASE_RADIUS * size, grown: DRAGON_BASE_RADIUS * size - DRAGON_BASE_RADIUS, speed: 34.0, attr_mods, weight: 40.0, abilities, weapons }
}

/// The size of the boss's hall in tiles, `(w, h)`. First guess.
pub fn hall(id: BossId) -> (i32, i32) {
    match id {
        BossId::RedDragon | BossId::WhiteDragon => (38, 28),
        _ => (26, 20),
    }
}

/// The recovery after each demon attack (s), shared with the client: the animation starts with the ability's
/// wind-up (from its kit) and the strike frames play out in this short recovery. The abilities' own numbers are the kit's.
pub const DEMON_CLAW_RECOVER: f64 = 0.3;
pub const DEMON_SCIMITAR_RECOVER: f64 = 0.5;
pub const DEMON_SWOOP_RECOVER: f64 = 0.25;
pub const DEMON_TAIL_RECOVER: f64 = 0.5;
/// After Fireball or Ring of Fire.
pub const DEMON_CAST_RECOVER: f64 = 0.35;
/// Flight (s), shared with the client: lifting off, hovering after the party, landing (the landing uses Smash).
pub const DEMON_TAKEOFF: f64 = 0.5;
pub const DEMON_FLIGHT: f64 = 3.5;
pub const DEMON_LAND: f64 = 0.6;
/// The first flight comes this many seconds into the fight; then every so many seconds (random in the range).
pub const DEMON_FLIGHT_FIRST: f64 = 10.0;
pub const DEMON_FLIGHT_EVERY: (f64, f64) = (10.0, 14.0);

/// How far (tiles) every boss sees.
const BOSS_VISION: Option<f64> = Some(25.0);

pub const LICH_DISCIPLES: usize = 6;
/// After a nova the lich waits up to this many seconds (random) on top of the Nova's cooldown, so the
/// next one is not on the beat.
pub const LICH_NOVA_EXTRA_WAIT: f64 = 2.0;

/// Flight (s), shared with the client: lifting off, hovering after the party, landing (the landing uses
/// Smash). The dragon's attacks are its kit's abilities: their numbers come from there.
pub const DRAGON_TAKEOFF: f64 = 0.8;
pub const DRAGON_FLIGHT: f64 = 3.5;
pub const DRAGON_LAND: f64 = 0.8;
/// Seconds on the ground between flights (random in this range).
pub const DRAGON_FLIGHT_EVERY: (f64, f64) = (10.0, 12.0);

/// The races of each boss.
pub fn races(id: BossId) -> &'static [Race] {
    match id {
        BossId::FireDemon => &[Race::Demon, Race::Fire],
        BossId::IceDemon => &[Race::Demon, Race::Ice],
        BossId::Lich => &[Race::Undead],
        BossId::RedDragon => &[Race::Dragon, Race::Fire],
        BossId::WhiteDragon => &[Race::Dragon, Race::Ice],
    }
}

/// The sources of the boss's Attributes: 10, its races' bonuses, its kind's modifier.
pub fn attr_sources(id: BossId) -> AttrSources {
    races::creature_sources(races(id), def(id).attr_mods)
}


/// HP at CON 10: `hp` minus `CON_HP` per point of the boss's own CON modifier.
pub fn base_hp(id: BossId) -> f64 {
    def(id).hp - super::attributes::CON_HP * (races::own_con(def(id).attr_mods) - super::attributes::BASELINE) as f64
}

/// Races plus each boss's own adjustments.
pub fn profile(id: BossId) -> Profile {
    use super::damage::{DamageType::*, Resistances};
    use super::effects::{EffectKind::*, EffectResistances as Fx};
    // Effect resistances: the user, 2026-10-15 (then immune = 1, reduced = 0.5).
    let adj = match id {
        BossId::FireDemon | BossId::IceDemon => Adjust { res: Resistances::of(&[(Magical, 0.2)]), effect_res: Fx::of(&[(Sleep, 1.0), (Fear, 0.5)]), vision: BOSS_VISION, turn: Some(0.5), ..Adjust::NONE },
        BossId::Lich => Adjust { res: Resistances::of(&[(Physical, 0.4), (Magical, 0.4)]), effect_res: Fx::of(&[(Blind, 1.0), (Petrified, 0.5)]), vision: BOSS_VISION, ..Adjust::NONE },
        BossId::RedDragon | BossId::WhiteDragon => Adjust {
            effect_res: Fx::of(&[(Sleep, 1.0), (Blind, 0.5), (Petrified, 0.5), (Slowed, 0.5), (Accelerated, 0.5), (Fear, 1.0)]),
            vision: BOSS_VISION,
            ..Adjust::NONE
        },
    };
    races::profile(races(id), adj)
}

/// When the lich's effect spells may first come after the fight starts (s, staggered; user, 2026-10-15; tune in
/// the balancing pass). When, not how: the spells' wind-ups, cooldowns and numbers are their kit's.
pub const LICH_GLOOM_FIRST: f64 = 2.0;
pub const LICH_NOVA_FIRST: f64 = 6.0;
pub const LICH_BLIND_FIRST: f64 = 4.0;
pub const LICH_SLEEP_FIRST: f64 = 7.0;
pub const LICH_GAZE_FIRST: f64 = 9.0;
pub const LICH_RAISE_FIRST: f64 = 8.0;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::defs::attributes::Attr;

    fn kit_of(id: BossId) -> impl Fn(AbilityId) -> crate::sheet::ResolvedAbility {
        let kit = crate::sheet::kit_for(crate::sheet::KitSource::Boss(id), &attr_sources(id).total(), &[]);
        move |a| kit.get(a).unwrap_or_else(|| panic!("{id:?} has {a:?}")).clone()
    }
    // Until the white dragon's own kit comes (task 4) both dragons hold the fire abilities.
    fn breath_of(_id: BossId) -> AbilityId {
        AbilityId::FireBreath
    }
    fn ball_of(_id: BossId) -> AbilityId {
        AbilityId::Fireball
    }

    #[test]
    fn a_dragons_size_moves_its_body_and_what_is_measured_from_its_centre() {
        use AbilityId::{Smash, Strike, TailWhip};
        for (id, s) in [(BossId::RedDragon, 2.5), (BossId::WhiteDragon, 2.0)] {
            let (d, k) = (def(id), kit_of(id));
            assert_eq!((size(id), d.radius, d.grown), (s, 17.0 * s, 17.0 * s - 17.0));
            assert_eq!((d.kind.body_height(), d.kind.flight_lift()), (51.0 * s, 17.0 * s));
            assert_eq!(k(AbilityId::Bite).range, 24.0 + d.radius); // reaches unchanged: reach + body
            assert_eq!(k(Strike).range, 18.0 + d.radius);
            assert_eq!(k(TailWhip).range, 24.0 + d.radius);
            assert_eq!(k(breath_of(id)).range, 115.0 + d.grown); // red 140.5, white 132
            assert_eq!(k(Smash).radius, 40.0 + d.grown); // red 65.5, white 57
            assert_eq!(k(ball_of(id)).range, 260.0); // not scaled
            assert_eq!(d.speed, 34.0);
        }
    }

    #[test]
    fn nobody_else_grows() {
        for id in [BossId::FireDemon, BossId::IceDemon, BossId::Lich] {
            assert_eq!((size(id), def(id).grown), (1.0, 0.0));
        }
        assert_eq!(kit_of(BossId::FireDemon)(AbilityId::Smash).radius, 40.0);
        assert_eq!((EntityKind::FireDemon.flight_lift(), EntityKind::Lich.flight_lift(), EntityKind::Ogre.flight_lift()), (17.0, 0.0, 0.0));
    }

    #[test]
    fn the_dragons_hall_and_flight() {
        assert_eq!((hall(BossId::RedDragon), hall(BossId::WhiteDragon), hall(BossId::Lich)), ((38, 28), (38, 28), (26, 20)));
        assert_eq!((DRAGON_TAKEOFF, DRAGON_LAND, DRAGON_FLIGHT), (0.8, 0.8, 3.5));
    }

    #[test]
    fn bosses_weigh_forty() {
        for id in BossId::ALL {
            assert_eq!(def(id).weight, 40.0, "{id:?}");
        }
        assert_eq!(attr_sources(BossId::Lich).total().get(Attr::Int), 22);
        assert_eq!(attr_sources(BossId::FireDemon).total(), Attributes::new(22, 14, 20, 14, 16, 20));
        assert_eq!(attr_sources(BossId::RedDragon).total(), Attributes::new(24, 10, 22, 16, 14, 20));
        assert_eq!(attr_sources(BossId::Lich).total(), Attributes::new(10, 14, 14, 22, 18, 16));
    }

    #[test]
    fn the_white_dragon_is_the_weaker_twin() {
        let (r, w) = (def(BossId::RedDragon), def(BossId::WhiteDragon));
        assert_eq!((w.hp, w.speed, w.weight), (1700.0, r.speed, r.weight));
        // red (14, 0, 12, 6, 4, 10): each that is not 0, lowered by 2
        assert_eq!(w.attr_mods, Attributes::new(12, 0, 10, 4, 2, 8));
        assert_eq!((races(BossId::RedDragon), races(BossId::WhiteDragon)), (&[Race::Dragon, Race::Fire][..], &[Race::Dragon, Race::Ice][..]));
    }

    #[test]
    fn the_dragons_temperature_is_their_race() {
        use crate::defs::damage::DamageType::{Cold, Heat};
        let (r, w) = (profile(BossId::RedDragon), profile(BossId::WhiteDragon));
        assert_eq!((r.res.get(Heat), r.res.get(Cold)), (1.0, -0.5));
        assert_eq!((w.res.get(Heat), w.res.get(Cold)), (-0.5, 1.0));
        assert_eq!(r.effect_res, w.effect_res);
    }

    #[test]
    fn the_ice_demon_is_the_fire_demon_but_for_its_race() {
        let (f, i) = (def(BossId::FireDemon), def(BossId::IceDemon));
        assert_eq!((f.hp, f.radius, f.speed, f.weight, f.attr_mods), (i.hp, i.radius, i.speed, i.weight, i.attr_mods));
        assert_eq!((f.kind, i.kind), (EntityKind::FireDemon, EntityKind::IceDemon));
        assert_eq!(races(BossId::IceDemon), &[Race::Demon, Race::Ice]);
        assert_eq!(profile(BossId::IceDemon).turn, profile(BossId::FireDemon).turn);
    }
}
