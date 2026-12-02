//! A dragon (red or white): it uses the abilities of its kit and decides which, when and where to aim. Strike with its
//! claws, Bite straight ahead, Tail Whip against heroes behind it, its breath, its ball and, on landing,
//! Smash. Every 10-12 s it takes off and hovers after the party: melee cannot reach it then, and its
//! only attack is the breath. The numbers (damage, reach, push, wind-up, cooldown) are the kit's.
//!
//! An attack's animation starts with its wind-up (the client shows the wind-up pose, then the strike); the
//! script waits the ability's own wind-up (`kit.get(id).windup`) and uses it when that ends.

use super::flight::{Flight, FlightTimes};
use super::{ahead, boss_idx, face_for, foe_behind, kit, ready, set_anim, target, use_in_pose, BossBehaviour};
use crate::defs::abilities::AbilityId;
use crate::defs::classes::PLAYER_RADIUS;
use crate::defs::bosses::*;
use crate::defs::kinds::Anim;
use crate::run::abilities::{announce_cast, monster_use};
use crate::run::effects::Creature;
use crate::run::ai::path_toward;
use crate::run::Run;

#[derive(Clone, Copy, PartialEq, Debug)]
enum Action {
    BreathWindup,
    Breath,
    Tail,
    Claw,
    Bite,
    Fireball,
    /// After a strike: the strike frames play out, the dragon stands still.
    Recover,
}

pub struct Dragon {
    flight: Flight,
    action: Option<(Action, f64)>,
    /// Seconds before the script may first choose each ability: when it opens, not how an ability works. It
    /// only gates the script's decision; the kit's cooldowns (`cds`) are the uses' alone.
    opening: Vec<(AbilityId, f64)>,
    /// The kit's abilities in the two roles that differ between the red and the white dragon.
    breath: AbilityId,
    ball: AbilityId,
}

impl Dragon {
    pub fn of(breath: AbilityId, ball: AbilityId) -> Dragon {
        Dragon {
            flight: Flight::new(FlightTimes { takeoff: DRAGON_TAKEOFF, air: DRAGON_FLIGHT, land: DRAGON_LAND, every: DRAGON_FLIGHT_EVERY }, DRAGON_FLIGHT_EVERY.0),
            action: None,
            // How long (s) after the fight starts each ability may first be used: the dragon does not open with all of them at once.
            opening: vec![(breath, 3.0), (AbilityId::TailWhip, 2.0), (AbilityId::Strike, 1.5), (AbilityId::Bite, 2.0), (ball, 6.0)],
            breath,
            ball,
        }
    }
}

#[cfg(test)]
impl Default for Dragon {
    fn default() -> Self {
        Dragon::of(AbilityId::FireBreath, AbilityId::Fireball)
    }
}
/// Strike frames after the hit (s): claw and bite, tail whip, fireball.
const RECOVER_CLAW: f64 = 0.3;
const RECOVER_TAIL: f64 = 0.5;
const RECOVER_FIREBALL: f64 = 0.35;
/// How long (s) it stands in its cast pose before a Fireball leaves: the pose is animation, the ball has no wind-up.
const FIREBALL_POSE: f64 = 0.6;
/// How far inside its reach (px, centre distance) a hero must stand for a strike or the tail whip to start.
const STRIKE_SLACK: f64 = 4.0;
const TAIL_SLACK: f64 = 2.0;
/// Hovering, it does not chase heroes closer than its body's radius plus the hero's plus this (px).
const HOVER_GAP: f64 = 7.0;

impl Dragon {
    /// Starts an action whose animation (wind-up first) is `anim`.
    fn start(&mut self, run: &mut Run, bi: usize, action: Action, t: f64, anim: Anim) {
        self.action = Some((action, t));
        set_anim(run, bi, anim);
    }
}

impl BossBehaviour for Dragon {
    /// A wind-up or strike, or any part of the flight (take-off, flying, landing).
    fn busy(&self) -> bool {
        self.action.is_some() || !self.flight.grounded()
    }
    fn acting(&self) -> bool {
        self.action.is_some()
    }
    fn tick(&mut self, run: &mut Run, dt: f64) {
        let Some(bi) = boss_idx(run) else { return };
        let cdt = run.monsters[bi].effects.cooldown_dt(dt);
        for (_, left) in &mut self.opening {
            *left -= cdt;
        }
        if self.flight.tick(run, bi, dt, self.action.is_some()) {
            return;
        }
        let pos = run.monsters[bi].pos;
        let air = self.flight.in_air();

        if let Some((action, t)) = self.action {
            let mut t = t - dt;
            // A breath whose channel ended early (the dragon was put to sleep) ends with it.
            if action == Action::Breath && run.monsters[bi].channel.is_none() {
                t = 0.0;
            }
            if t > 0.0 {
                self.action = Some((action, t));
                return;
            }
            self.action = None;
            match action {
                // The Breath animation already runs since the wind-up began; the use starts the channel.
                Action::BreathWindup => {
                    let at = ahead(run, bi);
                    monster_use(run, bi, self.breath, at);
                    self.action = Some((Action::Breath, kit(run, bi, self.breath).duration));
                }
                Action::Breath | Action::Recover => set_anim(run, bi, Anim::Idle),
                Action::Tail => {
                    use_in_pose(run, bi, AbilityId::TailWhip, ahead(run, bi));
                    self.action = Some((Action::Recover, RECOVER_TAIL));
                }
                Action::Claw => {
                    use_in_pose(run, bi, AbilityId::Strike, ahead(run, bi));
                    self.action = Some((Action::Recover, RECOVER_CLAW));
                }
                Action::Bite => {
                    use_in_pose(run, bi, AbilityId::Bite, ahead(run, bi));
                    self.action = Some((Action::Recover, RECOVER_CLAW));
                }
                Action::Fireball => {
                    let at = target(run, bi).map_or_else(|| ahead(run, bi), |(_, ppos, _)| ppos);
                    monster_use(run, bi, self.ball, at);
                    self.action = Some((Action::Recover, RECOVER_FIREBALL));
                }
            }
            return;
        }

        // Tail whip when someone sneaks behind (not in the air). It feels the foe behind it, so it needs no sight of it.
        let tail = kit(run, bi, AbilityId::TailWhip);
        // A kit range is measured to the target's edge: the centre distance adds the hero's radius.
        let someone_behind = foe_behind(run, bi, tail.range + PLAYER_RADIUS - TAIL_SLACK);
        if !air && someone_behind && ready(run, bi, &self.opening, AbilityId::TailWhip) {
            self.start(run, bi, Action::Tail, tail.windup, Anim::Tail);
            return;
        }
        let Some((_pi, ppos, dist)) = target(run, bi) else {
            set_anim(run, bi, Anim::Idle);
            return;
        };
        let to_target = pos.angle_to(ppos);
        // The head follows the hero; the body turns only for a strike or a breath it wants to start.
        run.monsters[bi].look_to = Some(to_target);
        let (breath, bite, claw) = (kit(run, bi, self.breath), kit(run, bi, AbilityId::Bite), kit(run, bi, AbilityId::Strike));
        if ready(run, bi, &self.opening, self.breath) && dist < breath.range && face_for(run, bi, ppos, self.breath) {
            self.start(run, bi, Action::BreathWindup, breath.windup, Anim::Breath);
            announce_cast(run, Creature::Monster(bi), self.breath, breath.windup, to_target);
        } else if air {
            // Flying: hover after the party.
            if dist > run.monsters[bi].radius + PLAYER_RADIUS + HOVER_GAP {
                let speed = run.monsters[bi].speed;
                path_toward(run, bi, ppos, speed, dt);
                set_anim(run, bi, Anim::Move);
            } else {
                set_anim(run, bi, Anim::Idle);
            }
        } else if ready(run, bi, &self.opening, AbilityId::Bite) && dist <= bite.range + PLAYER_RADIUS - STRIKE_SLACK && face_for(run, bi, ppos, AbilityId::Bite) {
            self.start(run, bi, Action::Bite, bite.windup, Anim::Bite);
        } else if ready(run, bi, &self.opening, AbilityId::Strike) && dist <= claw.range + PLAYER_RADIUS - STRIKE_SLACK && face_for(run, bi, ppos, AbilityId::Strike) {
            self.start(run, bi, Action::Claw, claw.windup, Anim::Melee);
        } else if ready(run, bi, &self.opening, self.ball) && face_for(run, bi, ppos, self.ball) {
            self.start(run, bi, Action::Fireball, FIREBALL_POSE, Anim::Windup);
            announce_cast(run, Creature::Monster(bi), self.ball, FIREBALL_POSE, to_target);
        } else if dist > claw.range + PLAYER_RADIUS - STRIKE_SLACK {
            let speed = run.monsters[bi].speed;
            path_toward(run, bi, ppos, speed, dt);
            set_anim(run, bi, Anim::Move);
        } else {
            set_anim(run, bi, Anim::Idle);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::defs::abilities::{self as ab, Shape};
    use crate::defs::damage::What;
    use crate::defs::kinds::EntityKind;
    use crate::math::Vec2;
    use crate::protocol::{BossId, ClassId, Ev};
    use crate::run::abilities::tick_channel;
    use crate::run::tests::test_run;
    use crate::run::DT;

    /// A dragon run with heroes at `offs` from the dragon; only the abilities named are ready.
    fn dragon_with_ready(offs: &[Vec2], ready: &[AbilityId]) -> (Run, Dragon, usize) {
        run_with_ready(BossId::RedDragon, Dragon::of(AbilityId::FireBreath, AbilityId::Fireball), offs, ready)
    }

    fn run_with_ready(boss: BossId, mut d: Dragon, offs: &[Vec2], ready: &[AbilityId]) -> (Run, Dragon, usize) {
        let classes = vec![ClassId::Paladin; offs.len()];
        let mut run = test_run(&classes, boss);
        crate::run::levels::boss::start(&mut run);
        let bi = boss_idx(&run).unwrap();
        run.monsters[bi].aim = 0.0;
        let at = run.monsters[bi].pos;
        for (p, off) in run.players.iter_mut().zip(offs) {
            p.mv.x = at.x + off.x;
            p.mv.y = at.y + off.y;
        }
        for id in [AbilityId::Strike, AbilityId::Bite, AbilityId::TailWhip, d.breath, d.ball] {
            if !ready.contains(&id) {
                run.monsters[bi].cds.start(id, 99.0);
            }
        }
        d.flight.t = 99.0;
        d.opening = Vec::new();
        (run, d, bi)
    }

    /// A dragon run in which a bite and a claw are ready.
    fn dragon_with(offs: &[Vec2]) -> (Run, Dragon, usize) {
        dragon_with_ready(offs, &[AbilityId::Strike, AbilityId::Bite])
    }

    fn ticks(run: &mut Run, d: &mut Dragon, secs: f64) {
        for _ in 0..(secs / DT).ceil() as usize {
            d.tick(run, DT);
        }
    }

    fn windup(run: &Run, bi: usize, id: AbilityId) -> f64 {
        kit(run, bi, id).windup
    }

    #[test]
    fn the_dragon_announces_its_breath_at_the_wind_up() {
        let (mut run, mut d, bi) = dragon_with_ready(&[Vec2::new(100.0, 0.0)], &[AbilityId::FireBreath]);
        let w = windup(&run, bi, AbilityId::FireBreath);
        run.events.clear();
        d.tick(&mut run, DT);
        assert_eq!(run.monsters[bi].anim, Anim::Breath);
        let casts = |run: &Run| run.events.iter().filter_map(|(e, _)| if let Ev::Cast { id, look, windup_ms, .. } = e { Some((*id, *look, *windup_ms)) } else { None }).collect::<Vec<_>>();
        assert_eq!(casts(&run), vec![(run.monsters[bi].id, crate::defs::looks::RuneLook::Fire as u8, (w * 1000.0).round() as u16)]);
        ticks(&mut run, &mut d, w + 0.5);
        assert_eq!(casts(&run).len(), 1, "the breath itself adds none");
    }

    #[test]
    fn bites_the_hero_in_front_first_then_claws() {
        let (mut run, mut d, bi) = dragon_with(&[Vec2::new(30.0, 0.0)]);
        let hp = run.players[0].hp;
        d.tick(&mut run, DT);
        assert_eq!(run.monsters[bi].anim, Anim::Bite, "the bite animation starts with its wind-up");
        let w = windup(&run, bi, AbilityId::Bite);
        ticks(&mut run, &mut d, w + DT);
        assert!(run.players[0].hp < hp, "bitten");
        assert_eq!(run.last_hit.clone().expect("a hit").why.what, What::Ability(AbilityId::Bite));
        assert!(run.players[0].mv.knock_vx > 0.0, "pushed away");
        assert_eq!(run.monsters[bi].anim, Anim::Bite, "the strike frames play out");

        let (mut run, mut d, bi) = dragon_with(&[Vec2::new(30.0, 0.0)]);
        run.monsters[bi].cds.start(AbilityId::Bite, 1.0);
        d.tick(&mut run, DT);
        assert_eq!(run.monsters[bi].anim, Anim::Melee, "bite not ready: claw");
    }

    #[test]
    fn the_bite_starts_at_todays_distance_from_a_hero() {
        // Today's bite: it starts within 46 - 4 px of the hero's centre, and not beyond, measured from the body's
        // edge (the dragon's size moves the centre out by `grown`).
        let g = crate::defs::bosses::def(BossId::RedDragon).grown;
        for (dist, starts) in [(42.0 + g, true), (42.5 + g, false)] {
            let (mut run, mut d, _) = dragon_with_ready(&[Vec2::new(dist, 0.0)], &[AbilityId::Bite]);
            d.tick(&mut run, DT);
            assert_eq!(d.action.map(|(a, _)| a) == Some(Action::Bite), starts, "{dist} px");
        }
        // And the hit reaches the 46 px of today.
        let (mut run, mut d, bi) = dragon_with_ready(&[Vec2::new(42.0 + g, 0.0)], &[AbilityId::Bite]);
        let hp = run.players[0].hp;
        let w = windup(&run, bi, AbilityId::Bite);
        ticks(&mut run, &mut d, w + 2.0 * DT);
        assert!(run.players[0].hp < hp);
        let (mut run, _, bi) = dragon_with_ready(&[Vec2::new(46.0 + g, 0.0), Vec2::new(47.0 + g, 0.0)], &[AbilityId::Bite]);
        let hp: Vec<f64> = run.players.iter().map(|p| p.hp).collect();
        let at = ahead(&run, bi);
        assert!(monster_use(&mut run, bi, AbilityId::Bite, at));
        assert!(run.players[0].hp < hp[0] && run.players[1].hp == hp[1], "reaches 46, not 47");
    }

    #[test]
    fn it_waits_its_opening_delay_without_touching_the_kits_cooldowns() {
        let (mut run, _, bi) = dragon_with(&[Vec2::new(30.0, 0.0)]);
        let all = [AbilityId::Strike, AbilityId::Bite, AbilityId::TailWhip, AbilityId::FireBreath, AbilityId::Fireball];
        for id in all {
            run.monsters[bi].cds.tick(100.0);
            assert!(run.monsters[bi].cds.ready(id), "{id:?}: the kit's cooldowns start empty");
        }
        let mut d = Dragon::default();
        d.flight.t = 99.0;
        ticks(&mut run, &mut d, 1.4);
        assert!(d.action.is_none(), "nothing before the first opening delay");
        assert!(all.iter().all(|&id| run.monsters[bi].cds.ready(id)), "the script left the cooldowns alone");
        ticks(&mut run, &mut d, 0.3);
        assert_eq!(d.action.map(|(a, _)| a), Some(Action::Claw), "the claw opens at 1.5 s, the bite only at 2 s");
    }

    #[test]
    fn the_claw_strikes_with_strike() {
        let (mut run, mut d, bi) = dragon_with_ready(&[Vec2::new(30.0, 0.0)], &[AbilityId::Strike]);
        let hp = run.players[0].hp;
        let w = windup(&run, bi, AbilityId::Strike);
        ticks(&mut run, &mut d, w + 2.0 * DT);
        assert!(run.players[0].hp < hp);
        assert_eq!(run.last_hit.clone().expect("a hit").why.what, What::Ability(AbilityId::Strike));
    }

    #[test]
    fn the_bite_only_hits_straight_ahead() {
        let off = Vec2::from_angle(0.9) * 35.0;
        let (mut run, mut d, bi) = dragon_with(&[Vec2::new(30.0, 0.0), off]);
        let hp = run.players[1].hp;
        let w = windup(&run, bi, AbilityId::Bite);
        ticks(&mut run, &mut d, w + DT);
        assert_eq!(run.players[1].hp, hp, "the hero off to the side is spared");
    }

    #[test]
    fn the_tail_whip_hits_behind_only() {
        // One hero behind the dragon (it faces east), one in front and close (both beyond its body).
        let g = crate::defs::bosses::def(BossId::RedDragon).grown;
        let (mut run, mut d, bi) = dragon_with_ready(&[Vec2::new(-30.0 - g, 0.0), Vec2::new(30.0 + g, 0.0)], &[AbilityId::TailWhip]);
        let hp: Vec<f64> = run.players.iter().map(|p| p.hp).collect();
        d.tick(&mut run, DT);
        assert_eq!(run.monsters[bi].anim, Anim::Tail, "the whip starts with its wind-up");
        let w = windup(&run, bi, AbilityId::TailWhip);
        ticks(&mut run, &mut d, w + DT);
        assert!(run.players[0].hp < hp[0], "the hero behind is lashed");
        assert_eq!(run.last_hit.clone().expect("a hit").why.what, What::Ability(AbilityId::TailWhip));
        assert!(run.players[0].mv.knock_vx < 0.0, "and pushed away from the dragon");
        assert_eq!(run.players[1].hp, hp[1], "the hero in front is spared");
        assert_eq!(run.monsters[bi].aim, 0.0, "the dragon still faces east");
    }

    #[test]
    fn takes_off_hovers_without_melee_and_lands_with_a_smash() {
        let (mut run, mut d, bi) = dragon_with(&[Vec2::new(20.0, 0.0)]);
        d.flight.t = 0.0;
        d.tick(&mut run, DT);
        assert_eq!(run.monsters[bi].anim, Anim::TakeOff);
        ticks(&mut run, &mut d, DRAGON_TAKEOFF + DT);
        assert!(run.monsters[bi].airborne, "in the air after taking off");

        // In the air: no bite, claw or tail even with a hero right in front.
        let hp = run.players[0].hp;
        ticks(&mut run, &mut d, DRAGON_FLIGHT - 0.1);
        assert!(run.monsters[bi].airborne);
        assert_eq!(run.players[0].hp, hp, "no melee from the air");

        run.events.clear();
        ticks(&mut run, &mut d, 0.2);
        assert_eq!(run.monsters[bi].anim, Anim::Land);
        ticks(&mut run, &mut d, DRAGON_LAND + DT);
        assert!(!run.monsters[bi].airborne, "landed");
        assert!(run.players[0].hp < hp, "the landing smash hits");
        assert_eq!(run.last_hit.clone().expect("a hit").why.what, What::Ability(AbilityId::Smash));
        assert!(run.players[0].mv.knock_vx > 0.0, "and pushes away");
        assert!(run.events.iter().any(|e| matches!(e.0, Ev::Boom { k: 5, .. })), "shockwave event");
        assert!(d.flight.t >= DRAGON_FLIGHT_EVERY.0, "next flight in 10-12 s");
    }

    #[test]
    fn the_dragon_casts_the_wizards_fireball() {
        use crate::sheet::{resolve_ability, Body};
        let (mut run, mut d, bi) = dragon_with_ready(&[Vec2::new(90.0, 0.0)], &[AbilityId::Fireball]);
        run.events.clear();
        d.tick(&mut run, DT);
        assert_eq!(run.monsters[bi].anim, Anim::Windup, "it winds up in its cast pose");
        assert!(run.projectiles.is_empty());
        ticks(&mut run, &mut d, FIREBALL_POSE + DT);
        assert_eq!(run.projectiles.len(), 1, "one ball per cast");
        let ball = &run.projectiles[0];
        assert_eq!(ball.damage.why.what, What::Ability(AbilityId::Fireball));
        assert_eq!(ball.kind, EntityKind::DragonFireball, "the dragon's own ball");
        assert_eq!((ball.side, ball.explode_k), (crate::run::targets::Side::Hostile, 4));
        let attrs = run.monsters[bi].attrs;
        let expected = resolve_ability(&ab::def(AbilityId::Fireball), &attrs, &[], Body::of(17.0)).unwrap();
        assert!((ball.damage.amount - expected.damage).abs() < 1e-9);
        assert!((ball.damage.amount - 46.8).abs() < 1e-9, "45 at INT 15, the dragon has INT 16: {}", ball.damage.amount);
        assert_eq!(ball.push, ab::FIREBALL_PUSH);
        assert!(!run.monsters[bi].cds.ready(AbilityId::Fireball), "the kit's cooldown runs");
        // It flies to the hero and bursts there, pushing and hurting.
        let hp = run.players[0].hp;
        for _ in 0..(3.0 / DT) as usize {
            crate::run::abilities::tick_projectiles(&mut run, DT);
        }
        assert!(run.players[0].hp < hp, "the blast hurts");
        assert!(run.players[0].mv.knocked(), "and pushes");
        assert!(run.events.iter().any(|e| matches!(e.0, Ev::Boom { k: 4, .. })));
    }

    #[test]
    fn an_invisible_hero_behind_the_dragon_is_not_whipped() {
        let (mut run, mut d, bi) = dragon_with_ready(&[Vec2::new(-25.0, 0.0)], &[AbilityId::TailWhip]);
        run.players[0].effects.add(crate::defs::effects::EffectKind::Invisible, 30.0);
        assert!(!foe_behind(&run, bi, 60.0), "invisible: not felt");
        d.tick(&mut run, DT);
        assert_ne!(run.monsters[bi].anim, Anim::Tail);
        run.players[0].effects.remove(crate::defs::effects::EffectKind::Invisible);
        assert!(foe_behind(&run, bi, 60.0), "control: visible, it is behind");
    }

    #[test]
    fn the_dragon_never_picks_a_charmed_hero() {
        let (mut run, _, bi) = dragon_with(&[Vec2::new(40.0, 0.0), Vec2::new(90.0, 0.0)]);
        assert_eq!(target(&run, bi).map(|t| t.0), Some(0), "control: the nearer hero");
        run.players[0].side = crate::run::targets::Side::Hostile; // charmed by an enemy: on the dragon's side
        assert_eq!(target(&run, bi).map(|t| t.0), Some(1), "the dragon fights the other hero");
        run.players[1].side = crate::run::targets::Side::Hostile;
        assert_eq!(target(&run, bi), None, "and nobody when every hero is charmed");
    }

    #[test]
    fn the_breath_is_heat() {
        use crate::defs::damage::{DamageType, Resistances};
        let breathe = |res: Resistances| {
            let (mut run, _, bi) = dragon_with_ready(&[Vec2::new(30.0, 0.0)], &[AbilityId::FireBreath]);
            run.players[0].res = res;
            let hp = run.players[0].hp;
            let at = ahead(&run, bi);
            assert!(monster_use(&mut run, bi, AbilityId::FireBreath, at));
            tick_channel(&mut run, bi, DT);
            hp - run.players[0].hp
        };
        assert!((breathe(Resistances::NONE) - 6.0).abs() < 1e-9, "a pulse hurts");
        assert_eq!(breathe(Resistances::of(&[(DamageType::Heat, 1.0)])), 0.0, "heat resistance stops it");
    }

    #[test]
    fn the_breath_burns_in_its_cone_for_its_duration() {
        // One hero in the cone, one just outside its angle, one beyond its range.
        let (mut run, mut d, bi) = dragon_with_ready(&[Vec2::new(60.0, 0.0), Vec2::from_angle(0.6) * 70.0, Vec2::new(150.0, 0.0)], &[AbilityId::FireBreath]);
        assert_eq!(ab::def(AbilityId::FireBreath).shape, Shape::Breath);
        let hp: Vec<f64> = run.players.iter().map(|p| p.hp).collect();
        d.tick(&mut run, DT);
        assert_eq!(run.monsters[bi].anim, Anim::Breath, "the breath animation starts with its wind-up");
        let w = windup(&run, bi, AbilityId::FireBreath);
        ticks(&mut run, &mut d, w - 3.0 * DT);
        assert_eq!(run.players[0].hp, hp[0], "nothing burns during the wind-up");
        assert!(run.monsters[bi].channel.is_none());
        // The use starts the channel; the run ticks it each step, as `Run::step` does.
        let mut steps = 0;
        let step = |run: &mut Run, d: &mut Dragon| {
            d.tick(run, DT);
            tick_channel(run, bi, DT);
        };
        while run.monsters[bi].channel.is_none() {
            step(&mut run, &mut d);
        }
        while run.monsters[bi].channel.is_some() {
            step(&mut run, &mut d);
            steps += 1;
            assert!(steps < 1000);
        }
        let duration = kit(&run, bi, AbilityId::FireBreath).duration;
        assert!((steps as f64 * DT - duration).abs() < 0.1, "it lasts its {duration} s: {steps} steps");
        assert!(run.players[0].hp < hp[0], "the hero in the cone burns");
        assert_eq!(run.last_hit.clone().expect("a hit").why.what, What::Ability(AbilityId::FireBreath));
        assert_eq!(run.players[1].hp, hp[1], "outside the angle");
        assert_eq!(run.players[2].hp, hp[2], "beyond the range");
        // It ended: the dragon stands idle again and the cooldown runs.
        ticks(&mut run, &mut d, DT * 2.0);
        assert_eq!(run.monsters[bi].anim, Anim::Idle);
        assert!(!run.monsters[bi].cds.ready(AbilityId::FireBreath));
    }

    fn barrel_lit(run: &Run, oi: usize) -> bool {
        matches!(&run.objects[oi].state, crate::run::objects::ObjState::Barrel(b) if b.fuse.is_some())
    }

    /// A barrel at `off` from the dragon (the dungeon's own removed); its index.
    fn barrel_near(run: &mut Run, bi: usize, off: Vec2) -> usize {
        use crate::run::objects::{Barrel, ObjState};
        run.objects.retain(|o| o.kind != EntityKind::Barrel);
        let at = run.monsters[bi].pos + off;
        run.spawn_object(EntityKind::Barrel, at, ObjState::Barrel(Barrel::new()));
        run.objects.len() - 1
    }

    /// The dragon breathes once at its aim, and the first pulse lands.
    fn breathe_once(run: &mut Run, bi: usize) {
        let at = ahead(run, bi);
        assert!(monster_use(run, bi, AbilityId::FireBreath, at));
        tick_channel(run, bi, DT);
    }

    #[test]
    fn the_breath_lights_a_barrel_in_its_cone() {
        let (mut run, _, bi) = dragon_with_ready(&[Vec2::new(0.0, 60.0)], &[AbilityId::FireBreath]);
        let oi = barrel_near(&mut run, bi, Vec2::new(40.0, 0.0));
        breathe_once(&mut run, bi);
        assert!(barrel_lit(&run, oi));
    }

    #[test]
    fn the_breath_spares_a_barrel_outside_its_cone() {
        let (mut run, _, bi) = dragon_with_ready(&[Vec2::new(0.0, 60.0)], &[AbilityId::FireBreath]);
        let oi = barrel_near(&mut run, bi, Vec2::new(0.0, -40.0));
        breathe_once(&mut run, bi);
        assert!(!barrel_lit(&run, oi));
    }

    #[test]
    fn the_smash_and_the_claw_light_barrels() {
        let (mut run, _, bi) = dragon_with(&[Vec2::new(0.0, 60.0)]);
        let oi = barrel_near(&mut run, bi, Vec2::new(-20.0, 0.0));
        let at = ahead(&run, bi);
        assert!(monster_use(&mut run, bi, AbilityId::Smash, at));
        assert!(barrel_lit(&run, oi), "the smash");

        let (mut run, mut d, bi) = dragon_with(&[Vec2::new(0.0, 60.0)]);
        let oi = barrel_near(&mut run, bi, Vec2::new(30.0, 0.0));
        d.action = Some((Action::Claw, DT / 2.0));
        d.tick(&mut run, DT);
        assert!(barrel_lit(&run, oi), "the claw");
    }

    #[test]
    fn the_smash_and_the_breath_hit_the_rangers_wolf() {
        let radius = ab::def(AbilityId::Smash).own.radius;
        let (mut run, _, bi) = dragon_with(&[Vec2::new(0.0, 60.0)]);
        let id = crate::run::wolf::spawn_wolf(&mut run, 0);
        let wi = run.monster_idx(id).unwrap();
        let max = run.monsters[wi].max_hp;
        run.monsters[wi].pos = run.monsters[bi].pos + Vec2::new(radius - 8.0, 0.0);
        let at = ahead(&run, bi);
        assert!(monster_use(&mut run, bi, AbilityId::Smash, at));
        assert!(run.monsters[wi].hp < max, "the smash hurt the wolf");

        let (mut run, _, bi) = dragon_with_ready(&[Vec2::new(0.0, 60.0)], &[AbilityId::FireBreath]);
        let id = crate::run::wolf::spawn_wolf(&mut run, 0);
        let wi = run.monster_idx(id).unwrap();
        let max = run.monsters[wi].max_hp;
        run.monsters[wi].pos = run.monsters[bi].pos + Vec2::new(40.0, 0.0);
        breathe_once(&mut run, bi);
        assert!(run.monsters[wi].hp < max, "the breath burned the wolf");
    }

    #[test]
    fn the_smash_spares_heroes_outside_its_radius() {
        let radius = ab::def(AbilityId::Smash).own.radius + crate::defs::bosses::def(BossId::RedDragon).grown;
        let (mut run, _, bi) = dragon_with(&[Vec2::new(radius + 8.0, 0.0)]);
        let hp = run.players[0].hp;
        let at = ahead(&run, bi);
        assert!(monster_use(&mut run, bi, AbilityId::Smash, at));
        assert_eq!(run.players[0].hp, hp);
        assert!(!run.players[0].mv.knocked());
    }

    #[test]
    fn the_breath_burns_at_the_dragons_cha() {
        use crate::defs::attributes::Attr;
        use crate::defs::effects::{def, scaled_secs, EffectKind};
        let (mut run, _, bi) = dragon_with_ready(&[Vec2::new(30.0, 0.0)], &[AbilityId::FireBreath]);
        assert_eq!(run.monsters[bi].attrs.get(Attr::Cha), 20);
        breathe_once(&mut run, bi);
        let left = run.players[0].effects.list().iter().find(|a| a.kind == EffectKind::Burning).map(|a| a.left);
        assert_eq!(left, Some(scaled_secs(def(EffectKind::Burning).duration, 20, 13)), "CHA 20 against the Paladin's CON 13");
    }

    #[test]
    fn a_boss_hit_from_behind_looks_then_turns_to_the_blow() {
        crate::run::bosses::tests::hit_from_behind(BossId::RedDragon);
    }

    #[test]
    fn a_boss_looks_to_where_it_lost_a_hero() {
        crate::run::bosses::tests::looks_to_where_it_lost_a_hero(BossId::RedDragon);
    }

    /// A dragon run (full `Run::step`), facing east, a hero `deg` degrees off at `dist` px; only `ready` abilities are ready.
    fn stepped(deg: f64, dist: f64, ready: &[AbilityId]) -> (Run, usize) {
        let (mut run, bi) = crate::run::bosses::tests::arena(BossId::RedDragon, 0.0, Vec2::from_angle(deg.to_radians()) * dist);
        for id in [AbilityId::Strike, AbilityId::Bite, AbilityId::TailWhip, AbilityId::FireBreath, AbilityId::Fireball] {
            if !ready.contains(&id) {
                run.monsters[bi].cds.start(id, 99.0);
            }
        }
        (run, bi)
    }

    #[test]
    fn the_dragon_turns_its_head_not_its_body_to_a_hero_at_its_flank() {
        let (mut run, bi) = stepped(72.0, 50.0, &[]);
        for _ in 0..(1.0 / DT) as usize {
            run.step();
        }
        let m = &run.monsters[bi];
        assert!(m.gaze.abs() > 60f64.to_radians(), "the head looks at it: {}", m.gaze.to_degrees());
        assert!(m.aim.abs() < 10f64.to_radians(), "the body stays: {}", m.aim.to_degrees());
    }

    #[test]
    fn the_dragon_does_not_breathe_at_a_hero_behind_it() {
        // Far behind it (out of its cone) and out of tail reach: nothing at all.
        let (mut run, bi) = stepped(150.0, 100.0, &[AbilityId::FireBreath]);
        let mut d = Dragon::default();
        d.opening = Vec::new();
        d.flight.t = 99.0;
        for _ in 0..(3.0 / DT) as usize {
            drive(&mut run, &mut d, bi, DT);
            assert_ne!(run.monsters[bi].anim, Anim::Breath);
        }
        assert!(run.monsters[bi].channel.is_none());
    }

    #[test]
    fn the_dragon_turns_to_a_hero_beyond_the_gate_before_it_breathes() {
        // The hero is 70 degrees off: the body must turn within the gate first.
        let (mut run, bi) = stepped(70.0, 100.0, &[AbilityId::FireBreath]);
        let mut d = Dragon::default();
        d.opening = Vec::new();
        d.flight.t = 99.0;
        drive(&mut run, &mut d, bi, DT);
        assert_ne!(run.monsters[bi].anim, Anim::Breath, "not while it faces away");
        let mut started = None;
        for _ in 0..(4.0 / DT) as usize {
            drive(&mut run, &mut d, bi, DT);
            if run.monsters[bi].anim == Anim::Breath {
                started = Some(run.monsters[bi].aim);
                break;
            }
        }
        let aim = started.expect("it turns, then breathes");
        assert!((aim.to_degrees() - 70.0).abs() <= 31.0, "within the gate: {}", aim.to_degrees());
        // And it still whips its tail at a hero in reach behind it.
        let (mut run, bi) = stepped(180.0, 30.0, &[AbilityId::TailWhip]);
        let mut d = Dragon::default();
        d.opening = Vec::new();
        d.flight.t = 99.0;
        drive(&mut run, &mut d, bi, DT);
        assert_eq!(run.monsters[bi].anim, Anim::Tail);
    }

    fn kit_of(boss: BossId, id: AbilityId) -> crate::sheet::ResolvedAbility {
        let kit = crate::sheet::kit_for(crate::sheet::KitSource::Boss(boss), &crate::defs::bosses::attr_sources(boss).total(), &[]);
        kit.get(id).unwrap_or_else(|| panic!("{boss:?} has {id:?}")).clone()
    }

    #[test]
    fn the_white_kit_mirrors_the_red_kit() {
        use crate::defs::damage::DamageType::{Cold, Heat};
        for (red, white) in [(AbilityId::FireBreath, AbilityId::FrostBreath), (AbilityId::Strike, AbilityId::Strike), (AbilityId::Bite, AbilityId::Bite), (AbilityId::TailWhip, AbilityId::TailWhip)] {
            let (r, w) = (kit_of(BossId::RedDragon, red), kit_of(BossId::WhiteDragon, white));
            // The cooldown is not compared: it follows the Attributes, which the white dragon has fewer of.
            assert_eq!((r.windup, r.duration, r.push, r.arc), (w.windup, w.duration, w.push, w.arc), "{white:?}");
        }
        for id in [AbilityId::Strike, AbilityId::Bite] {
            let split = kit_of(BossId::WhiteDragon, id).split;
            assert!(split.share(Cold) > 0.0 && split.share(Heat) == 0.0, "{id:?}");
        }
    }

    /// Plays the dragon's real script for `secs`, a hero in reach, with every ability ready; what kinds of
    /// projectiles and patches ever existed, and whether the hero was ever Frozen.
    fn fight_kinds(boss: BossId, d: Dragon, secs: f64) -> (Vec<EntityKind>, bool) {
        let (mut run, mut d, bi) = run_with_ready(boss, d, &[Vec2::new(60.0, 0.0)], &[AbilityId::Strike, AbilityId::Bite, AbilityId::TailWhip, AbilityId::FireBreath, AbilityId::Fireball, AbilityId::FrostBreath, AbilityId::FrostBall]);
        d.opening = Dragon::of(d.breath, d.ball).opening;
        let (mut kinds, mut frozen) = (Vec::new(), false);
        for _ in 0..(secs / DT) as usize {
            let cdt = run.monsters[bi].effects.cooldown_dt(DT);
            run.monsters[bi].cds.tick(cdt);
            d.tick(&mut run, DT);
            tick_channel(&mut run, bi, DT);
            run.players[0].hp = run.players[0].max_hp;
            frozen |= run.players[0].effects.has(crate::defs::effects::EffectKind::Frozen);
            for k in run.projectiles.iter().map(|p| p.kind).chain(run.hazards.iter().map(|h| h.kind)) {
                if !kinds.contains(&k) {
                    kinds.push(k);
                }
            }
            run.projectiles.clear();
        }
        (kinds, frozen)
    }

    #[test]
    fn the_white_dragon_never_uses_fire() {
        let (kinds, frozen) = fight_kinds(BossId::WhiteDragon, Dragon::of(AbilityId::FrostBreath, AbilityId::FrostBall), 60.0);
        for k in [EntityKind::Fireball, EntityKind::DragonFireball, EntityKind::FireBreath, EntityKind::FirePatch] {
            assert!(!kinds.contains(&k), "{k:?}");
        }
        assert!(kinds.contains(&EntityKind::FrostBall) && kinds.contains(&EntityKind::FrostPatch), "{kinds:?}");
        assert!(frozen, "a hero in the breath is frozen");
    }

    #[test]
    fn the_red_dragon_is_unchanged_by_the_roles() {
        // `dragon_flight_is_pinned` holds the red fight's value; here: the red fight never turns cold.
        let (kinds, frozen) = fight_kinds(BossId::RedDragon, Dragon::of(AbilityId::FireBreath, AbilityId::Fireball), 30.0);
        assert!(kinds.contains(&EntityKind::DragonFireball) && kinds.contains(&EntityKind::FirePatch), "{kinds:?}");
        assert!(!kinds.contains(&EntityKind::FrostBall) && !kinds.contains(&EntityKind::FrostPatch) && !frozen);
    }

    /// One tick of the dragon's script and the turn pass, as `Run::step` does them.
    fn drive(run: &mut Run, d: &mut Dragon, bi: usize, dt: f64) {
        let b = run.monsters[bi].pos;
        run.monsters[bi].face_to = None;
        run.monsters[bi].look_to = None;
        run.monsters[bi].ai.acting = d.acting();
        crate::run::facing::track_boss(run, bi);
        d.tick(run, dt);
        let moved = run.monsters[bi].pos - b;
        crate::run::facing::turn(run, bi, moved, dt);
    }

    #[test]
    fn a_flying_boss_faces_its_flight() {
        // The hero's spot was 60 degrees, until rand 0.10 (#445) built another hall: there the dragon's walls bend the path at 60 degrees, so -60 is open.
        let (mut run, bi) = stepped(-60.0, 200.0, &[]);
        let mut d = Dragon::default();
        d.flight.phase = crate::run::bosses::flight::Phase::Air;
        d.flight.t = 99.0;
        d.opening = Vec::new();
        run.monsters[bi].airborne = true;
        let mut before = run.monsters[bi].pos;
        for _ in 0..(1.5 / DT) as usize {
            before = run.monsters[bi].pos;
            drive(&mut run, &mut d, bi, DT);
        }
        // Where it flies: its last step. (2026-12-01, wide bodies walk by clearance, #377: the straight line to the hero
        // passes the tile of a barrel, so the dragon flies a path round it and no longer straight at the hero.)
        let m = &run.monsters[bi];
        let flight = before.angle_to(m.pos);
        assert!(crate::math::angle_diff(m.aim, flight).abs() < 20f64.to_radians(), "it faces where it flies: {} vs {}", m.aim.to_degrees(), flight.to_degrees());
    }
}
