//! One dungeon run: an authoritative 60 Hz simulation in its own tokio task.

pub mod abilities;
pub mod ai;
pub mod ai_shapes;
pub mod aim;
pub mod arc;
pub mod ambush;
pub mod behaviour;
pub mod bosses;
pub mod charm;
pub mod companion;
pub mod debug;
pub mod dodge;
pub mod effects;
pub mod entities;
pub mod facing;
pub mod hero_brain;
pub mod items;
pub mod keystones;
pub mod levels;
pub mod light;
mod loading;
pub mod magic;
pub mod minions;
pub mod modules;
pub mod objects;
pub mod parley;
pub mod perception;
pub mod revive;
pub mod rules_log;
pub mod talk;
pub mod targets;
pub mod visibility;
pub mod wolf;

use crate::collision::MoveState;
use crate::defs::damage::{kind_split, resolve_parts, Damage, DamageSplit, DamageType, What, Why};
use crate::defs::attributes::push_dist;
use crate::defs::progression;
use crate::defs::{classes, enemies};
use crate::defs::enemies::EnemyType;
use crate::defs::loadout::Build;
use crate::defs::kinds::{Anim, EntityKind};
use crate::dungeon::{self, Layout, Mover, Tile};
use crate::vispoly::View;
use crate::lobby::SharedLobby;
use crate::math::Vec2;
use crate::telemetry;
use crate::protocol::{encode, BossId, ClassId, ClientMsg, CoveInfo, Ev, InputMsg, LevelChoice, LevelId, PlayerInfo, PlayerStats, RunStartInfo, ServerMsg, WoodlandInfo};
use axum::extract::ws::Message;
use levels::Level;
use entities::*;
use targets::Side;
use effects::Apply;
use rand::SeedableRng;
use rand_chacha::ChaCha8Rng;
use std::collections::VecDeque;
use std::time::{Duration, Instant};
use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender};

pub const TICK_HZ: f64 = 60.0;
pub const DT: f64 = 1.0 / TICK_HZ;
/// Snapshots are sent every N ticks (60 / 2 = 30 Hz).
pub const SNAPSHOT_EVERY: u32 = 2;
/// Monsters farther than this from every player do not think.
const ACTIVE_RANGE: f64 = 420.0;
pub(crate) const END_DELAY: f64 = 3.0;
/// The most inputs a hero can have outstanding (ticks, 2 s): both the queue's size (later inputs are dropped) and
/// the most budget a hero can bank in silent ticks (#273). One number for both, because the long-run rate is one
/// input per tick with no slack: a backlog the bank cannot cover would never drain. A stall up to this long is
/// caught up at two per tick as it always was; a flooding client can trade at most this many ticks of standing
/// still for as many ticks at double speed.
pub(crate) const INPUT_BACKLOG_MAX: usize = 120;

/// What one character banks at the end of a run.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Award {
    pub character: i32,
    pub xp: u32,
    pub coins: u32,
    /// The run's items; `None` when the hero's items did not change.
    pub items: Option<crate::progress::RunItems>,
}

pub struct Member {
    pub conn: u32,
    pub name: String,
    pub class: ClassId,
    pub tx: UnboundedSender<Message>,
    /// Account and character the XP is banked to.
    pub account: Option<i32>,
    pub character: Option<i32>,
    /// Extra Attributes, nodes, equipment and loadout (validated in the lobby).
    pub build: Build,
    /// The saved backpack (what is not worn).
    pub inventory: Vec<crate::defs::items::ItemId>,
}

/// How a run ended, for the statistics.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    Victory,
    Defeat,
    /// Everyone left before the end.
    Abandoned,
}

impl Outcome {
    pub fn as_str(self) -> &'static str {
        match self {
            Outcome::Victory => "victory",
            Outcome::Defeat => "defeat",
            Outcome::Abandoned => "abandoned",
        }
    }
}

/// A finished run as the statistics store it (`db::record_run`).
#[derive(Debug, Clone)]
pub struct RunRecord {
    pub level: LevelId,
    pub boss: Option<BossId>,
    pub outcome: Outcome,
    pub duration_s: f64,
    pub debug: bool,
    pub players: Vec<RunPlayerRecord>,
}

#[derive(Debug, Clone)]
pub struct RunPlayerRecord {
    pub account: Option<i32>,
    pub character: Option<i32>,
    pub class: ClassId,
    pub kills: u32,
    pub damage: f64,
    pub healing: f64,
    pub xp: u32,
    pub coins: u32,
    /// Alive at the end.
    pub survived: bool,
    /// Left before the end: neither survived nor died.
    pub left: bool,
}

impl RunPlayerRecord {
    pub fn died(&self) -> bool {
        !self.survived && !self.left
    }
}

pub enum RunCmd {
    Msg { conn: u32, msg: ClientMsg },
    Leave { conn: u32 },
}

pub struct Run {
    pub id: u32,
    pub tick: u32,
    pub time: f64,
    pub layout: Layout,
    pub level: Level,
    pub players: Vec<Player>,
    pub monsters: Vec<Monster>,
    /// Fallen monsters that left a body (run/revive.rs); a caster revives the bodies of its own side, and only the Friendly ones are sent to clients.
    pub bodies: Vec<Monster>,
    pub projectiles: Vec<Projectile>,
    pub hazards: Vec<Hazard>,
    pub objects: Vec<objects::WorldObject>,
    pub lights: light::Lights,
    /// Events since the last snapshot, with an optional position for FOV filtering.
    pub events: Vec<(Ev, Option<Vec2>)>,
    /// Indices into `events` of events on a hero: sent wherever the hero is in sight, lit or not.
    pub on_hero: Vec<usize>,
    /// Indices into `events` of events for one hero only (index, the hero's player id), e.g. its own chest find.
    pub for_one: Vec<(usize, u32)>,
    pub next_id: u32,
    pub rng: ChaCha8Rng,
    pub ended: Option<(bool, f64)>,
    /// A debug run (its room was a debug room): every hero is in debug mode and the debug messages work. Recorded as `runs.debug`.
    pub debug: bool,
    /// The INT tier rule and the dodge knobs (`defs/smarts.rs`).
    pub smarts: crate::defs::smarts::SmartsDef,
    pub srv_ms: f32,
    /// The run is held until every client has loaded the level (#322), see `loading.rs`.
    pub waiting: bool,
    pub log: rules_log::RulesLog,
    /// The conversation box (#161).
    pub talk: talk::Talks,
    /// The start room's knight's riddle and who he has refused (#161).
    pub parley: parley::Parley,
    /// Test-only capture of the last `Damage` that reached `hurt_monster` or `hurt_player`.
    #[cfg(test)]
    pub last_hit: Option<Damage>,
}

/// A patch of fire that hurts heroes and allies (the dragon's; the wolf's fire).
#[cfg(test)]
pub fn spawn_fire_patch(run: &mut Run, pos: Vec2, radius: f64, life: f64, damage: f64) {
    spawn_fire_patch_of(run, pos, radius, life, damage, Side::Hostile, None);
}

/// A fire patch of `side` (what the ground hurts follows it), made by the hero `owner` (an entity id) if any.
#[cfg(test)]
pub fn spawn_fire_patch_of(run: &mut Run, pos: Vec2, radius: f64, life: f64, damage: f64, side: Side, owner: Option<u32>) {
    spawn_patch_of(run, EntityKind::FirePatch, pos, radius, life, damage, side, owner);
}

/// A patch of ground damage of `kind` (`FirePatch` or `FrostPatch`): its damage follows the kind's split.
pub fn spawn_patch_of(run: &mut Run, kind: EntityKind, pos: Vec2, radius: f64, life: f64, damage: f64, side: Side, owner: Option<u32>) {
    run.spawn_hazard(kind, pos, radius, life, side, owner, HazardPulse::Hurt(Damage { why: Why { what: What::Hazard(kind), ..Why::NONE }, ..Damage::new(damage, kind_split(kind)) }));
}

impl Run {
    pub fn new(id: u32, members: Vec<Member>, seed: u64, choice: LevelChoice) -> Run {
        let mut rng = ChaCha8Rng::seed_from_u64(seed ^ 0x5eed);
        let (layout, level) = Level::build(seed, &choice, &mut rng);
        let (w, h) = (layout.map.w, layout.map.h);
        let daylight = layout.daylight;
        let mut run = Run {
            id,
            tick: 0,
            time: 0.0,
            players: Vec::new(),
            monsters: Vec::new(),
            projectiles: Vec::new(),
            hazards: Vec::new(),
            objects: Vec::new(),
            bodies: Vec::new(),
            lights: light::Lights::new(w, h),
            events: Vec::new(),
            on_hero: Vec::new(),
            for_one: Vec::new(),
            next_id: 1,
            rng,
            ended: None,
            debug: false,
            smarts: crate::defs::smarts::SMARTS,
            srv_ms: 0.0,
            waiting: false,
            log: rules_log::RulesLog::default(),
            talk: talk::Talks::default(),
            parley: parley::Parley::new(seed),
            #[cfg(test)]
            last_hit: None,
            layout,
            level,
        };
        for (i, m) in members.into_iter().enumerate() {
            let sheet = crate::sheet::hero_sheet(m.class, &m.build).expect("validated in the lobby");
            let max_hp = sheet.max_hp;
            let p = run.layout.player_spawns[i % run.layout.player_spawns.len()];
            let id = run.alloc_id();
            run.players.push(Player {
                id,
                side: Side::Friendly,
                res: sheet.res,
                conn: m.conn,
                loading: false,
                tx: Some(m.tx),
                name: m.name,
                class: m.class,
                build: m.build.clone(),
                weapons: items::worn_weapons(m.class, &m.build),
                kind: classes::def(m.class).kind,
                mv: MoveState::at(p.x, p.y),
                hp: max_hp,
                max_hp,
                xp: 0,
                coins: 0,
                account: m.account,
                character: m.character,
                alive: true,
                aim: 0.0,
                aim_dist: 0.0,
                cd1: 0.0,
                cd2: 0.0,
                anim: Anim::Idle,
                anim_start: 0.0,
                moving: false,
                hurt_t: 0.0,
                hurt_dir: None,
                inputs: VecDeque::new(),
                ack: 0,
                // Empty: steady play spends each tick's input, so only silent ticks bank budget for a burst.
                input_budget: 0,
                view_lag: 0.1,
                rtt: 0.05,
                spectating: None,
                dash_hit: Vec::new(),
                view: View::new(w, h),
                kills: 0,
                left: false,
                damage: 0.0,
                healing: 0.0,
                debug: false,
                mortal: false,
                sinking: None,
                last_safe: dungeon::Map::center_of(dungeon::Map::tile_of(p).0, dungeon::Map::tile_of(p).1),
                stall_water_t: 0.0,
                burn_t: dungeon::LAVA_TICK,
                sight: sheet.sight,
                darkvision: None,
                effects: effects::Effects::default(),
                wolf: None,
                slam: None,
                cast: None,
                history: VecDeque::with_capacity(HISTORY_LEN),
                charm: None,
                fell_at: None,
                start_items: (m.build.equipment, m.inventory.clone()),
                inventory: m.inventory,
                found: Vec::new(),
                items_changed: false,
                sheet_dirty: true,
                sheet,
            });
            // An item's light goes with its wearer (light ids are separate from entity ids).
            if let Some(k) = run.players.last().unwrap().sheet.light {
                run.add_light(k, light::Anchor::Entity(id), None);
            }
        }
        let spawns = run.layout.spawns.clone();
        for s in spawns {
            let t = run.level.enemy_type(s.enemy);
            let id = run.spawn_enemy(t, s.pos, None);
            facing::place(&mut run, id);
        }
        // Mimics are monsters from the start, hiding and drawn as a closed chest.
        for c in run.layout.chests.clone() {
            if c.mimic {
                let id = run.spawn_enemy(EnemyType::Mimic, c.pos, None);
                facing::place(&mut run, id);
                let mi = run.monster_idx(id).unwrap();
                run.monsters[mi].hiding = true;
            } else {
                run.spawn_object(EntityKind::Chest, c.pos, objects::ObjState::Chest { opened: None });
            }
        }
        run.lights.daylight = daylight;
        Level::populate(&mut run);
        // Barrels last, so every other entity keeps its id.
        for b in run.layout.barrels.clone() {
            run.spawn_object(EntityKind::Barrel, b, objects::ObjState::Barrel(objects::Barrel::new()));
        }
        // Torches after the barrels, so every other entity keeps its id.
        for t in run.layout.torches.clone() {
            match t.kind {
                crate::dungeon::WallLight::Torch => run.spawn_torch(&t),
                crate::dungeon::WallLight::Crystal => run.spawn_crystal(&t),
            };
        }
        // Lava glows from the start (light ids are separate from entity ids).
        run.add_lava_lights();
        for (x, y) in run.layout.suns.clone() {
            run.add_sun(x, y);
        }
        run
    }

    pub fn alloc_id(&mut self) -> u32 {
        let id = self.next_id;
        self.next_id += 1;
        id
    }

    pub fn spawn_enemy(&mut self, t: EnemyType, pos: Vec2, owner: Option<u32>) -> u32 {
        let d = enemies::def(t);
        let prof = enemies::profile(t);
        let stats = crate::sheet::enemy_stats(t);
        let id = self.alloc_id();
        let hp = stats.max_hp;
        let base = crate::sheet::MonsterBase { sources: stats.sources, max_hp: hp, speed: stats.speed, kit: crate::sheet::KitSource::Enemy(t) };
        self.monsters.push(Monster {
            id,
            res: prof.res,
            traits: prof.traits,
            invis_cd: 0.0,
            announced: None,
            races: enemies::races(t),
            etype: Some(t),
            kind: d.kind,
            pos,
            hp,
            max_hp: hp,
            speed: stats.speed,
            base,
            radius: d.radius,
            sight: prof.sight,
            alive: true,
            aim: 0.0,
            gaze: 0.0,
            turn: prof.turn,
            face_to: None,
            look_to: None,
            aim_dist: 0.0,
            anim: Anim::Idle,
            anim_start: self.time,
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
            base_ai: d.base_ai,
            wanders: d.wanders,
            owner,
            history: VecDeque::with_capacity(HISTORY_LEN),
            is_boss: false,
            dormant: false,
            hiding: false,
            mover: Mover::of_creature(prof.traits, enemies::is_demon(t)),
            water_t: 0.0,
            breath_t: 0.0,
            airborne: false,
            knock: Vec2::ZERO,
            sinking: None,
            burn_t: dungeon::LAVA_TICK,
            last_safe: dungeon::Map::center_of(dungeon::Map::tile_of(pos).0, dungeon::Map::tile_of(pos).1),
            last_hit_by: None,
            effects: effects::Effects::default(),
            effect_res: prof.effect_res,
            sources: stats.sources,
            attrs: stats.attrs,
            weight: stats.weight,
            companion: None,
            // A wild animal is Neutral, calm until hit (#227).
            side: if d.wild.is_some() { Side::Neutral } else { Side::Hostile },
            grudge: Default::default(),
            wild: d.wild.map(targets::Wild::new),
            charm: None,
            fell_at: None,
        });
        rules_log::spawned(self, id, d.kind);
        id
    }

    pub fn start_info(&self, p: &Player) -> ServerMsg {
        ServerMsg::RunStarted(RunStartInfo {
            level: self.level.id(),
            width: self.layout.map.w as u16,
            height: self.layout.map.h as u16,
            tiles: self.layout.map.tiles.clone(),
            stone: self.layout.stone.clone(),
            wall_top: self.layout.map.wall_top.clone(),
            tile_size: crate::dungeon::TILE as u16,
            you: p.id,
            players: self.players.iter().map(|q| PlayerInfo { ent: q.id, name: q.name.clone(), class: q.class, melee: q.weapons.0, ranged: q.weapons.1, revives: revive::owns(q) }).collect(),
            spawn_x: p.mv.x,
            spawn_y: p.mv.y,
            speed: p.sheet.speed,
            abilities: [p.sheet.primary.clone(), p.sheet.secondary.clone()],
            fallback: p.sheet.fallback.clone(),
            traits: p.sheet.traits,
            lights: self.light_infos(),
            debug: self.debug,
            daylight: self.layout.daylight,
            woodland: self.layout.woodland.as_ref().map(WoodlandInfo::from),
            cove: self.layout.cove.map(|c| CoveInfo { x: c.rect.x, y: c.rect.y, w: c.rect.w, h: c.rect.h, tree_x: c.tree.0, tree_y: c.tree.1, seed: c.seed }),
        })
    }

    pub fn send(&self, p: &Player, msg: &ServerMsg) {
        if let Some(tx) = &p.tx {
            let _ = tx.send(Message::Binary(encode(msg).into()));
        }
    }

    pub fn event(&mut self, ev: Ev, at: Option<Vec2>) {
        self.events.push((ev, at));
    }

    /// An event on a hero (their damage or healing): seen wherever the hero is
    /// in sight, even in the dark (heroes are always drawn).
    pub fn event_on_hero(&mut self, ev: Ev, pos: Vec2) {
        self.on_hero.push(self.events.len());
        self.event(ev, Some(pos));
    }

    /// An event only hero `pi` gets (its own find), wherever it is.
    pub fn event_for(&mut self, pi: usize, ev: Ev) {
        self.for_one.push((self.events.len(), self.players[pi].id));
        self.event(ev, None);
    }

    pub fn player_idx(&self, id: u32) -> Option<usize> {
        self.players.iter().position(|p| p.id == id)
    }
    pub fn monster_idx(&self, id: u32) -> Option<usize> {
        self.monsters.iter().position(|m| m.id == id)
    }

    pub fn handle(&mut self, cmd: RunCmd) {
        match cmd {
            RunCmd::Msg { conn, msg } => {
                let Some(pi) = self.players.iter().position(|p| p.conn == conn) else { return };
                match msg {
                    ClientMsg::Loaded => self.loaded(pi),
                    ClientMsg::Equip { slot, item } => self.equip(pi, slot, item),
                    ClientMsg::Input(_) if self.players[pi].loading => {}
                    ClientMsg::Input(input) => {
                        let p = &mut self.players[pi];
                        // Only newer inputs: a repeated or replayed sequence number is dropped (#273).
                        let last = p.inputs.back().map_or(p.ack, |i| i.seq);
                        // MessagePack floats can be NaN or infinite; one would turn into NaN positions (#392).
                        let finite = input.aim.is_finite() && input.aim_dist.is_finite();
                        if finite && input.seq > last && p.inputs.len() < INPUT_BACKLOG_MAX {
                            p.inputs.push_back(input);
                        }
                    }
                    ClientMsg::Spectate { dir } => self.cycle_spectate(pi, dir),
                    ClientMsg::DebugImmortal { on } => self.set_immortal(pi, on),
                    ClientMsg::DebugDarkvision { ratio } => self.set_darkvision(pi, ratio),
                    ClientMsg::DebugEffect { kind } => self.debug_effect(pi, kind),
                    ClientMsg::DebugAntiMagic => self.debug_anti_magic(pi),
                    ClientMsg::DebugDispel => self.debug_dispel(pi),
                    ClientMsg::DebugIncorporeal => self.debug_incorporeal(pi),
                    ClientMsg::TalkNext { id } => talk::next(self, pi, id),
                    ClientMsg::TalkVote { id, answer } => talk::vote(self, pi, id, answer),
                    ClientMsg::RulesLog { on, details } => rules_log::set_prefs(self, pi, on, details),
                    _ => {}
                }
            }
            RunCmd::Leave { conn } => {
                if let Some(pi) = self.players.iter().position(|p| p.conn == conn) {
                    let p = &mut self.players[pi];
                    p.tx = None;
                    p.fell_at = None;
                    if p.alive {
                        p.alive = false;
                        p.left = true;
                        let (id, pos, kind) = (p.id, p.pos(), p.kind() as u8);
                        self.event(Ev::Died { id, x: pos.x as f32, y: pos.y as f32, kind }, None);
                        let name = self.players[pi].name.clone();
                        self.event(Ev::Msg { text: format!("{name} left the dungeon") }, None);
                    }
                    rules_log::forget(self, self.players[pi].id);
                    if self.waiting {
                        self.send_loading();
                    }
                }
            }
        }
    }

    fn cycle_spectate(&mut self, pi: usize, dir: i8) {
        if self.players[pi].alive {
            return;
        }
        let alive: Vec<u32> = self.players.iter().filter(|p| p.alive).map(|p| p.id).collect();
        if alive.is_empty() {
            return;
        }
        let cur = self.players[pi].spectating.and_then(|s| alive.iter().position(|&a| a == s)).unwrap_or(0) as i32;
        let n = alive.len() as i32;
        let next = ((cur + dir as i32) % n + n) % n;
        self.players[pi].spectating = Some(alive[next as usize]);
    }

    pub fn step(&mut self) {
        self.tick += 1;
        self.time += DT;
        self.tick_effects();
        charm::sync(self);

        for pi in 0..self.players.len() {
            self.step_player(pi);
        }
        companion::update_leaders(self);
        self.wake_mimics();
        self.refresh_lights(); // the AI perceives by the lights of this tick

        let player_pos: Vec<Vec2> = self.players.iter().filter(|p| p.alive).map(|p| p.pos()).collect();
        // The wishes of this tick are written by the behaviour below; `facing::turn` turns the bodies after it.
        let before: Vec<Vec2> = self.monsters.iter().map(|m| m.pos).collect();
        for m in &mut self.monsters {
            m.face_to = None;
            m.look_to = None;
        }
        for mi in 0..self.monsters.len() {
            let m = &self.monsters[mi];
            // A charmed boss acts as an Escort like any monster; its pattern waits (levels/boss.rs).
            if !m.alive || (m.is_boss && !charm::is_on(m)) {
                continue;
            }
            if m.sinking.is_some() || m.knock != Vec2::ZERO {
                self.monsters[mi].slam = None;
                self.monsters[mi].ai.cast = None;
                self.monsters[mi].announced = None;
                self.monsters[mi].dodge = None;
                continue; // slid and sunk below
            }
            if m.effects.no_act() {
                // Asleep or stone: no thinking, attacks or wind-ups.
                let m = &mut self.monsters[mi];
                m.ai.windup = None;
                m.ai.cast = None;
                m.announced = None;
                m.slam = None;
                m.dodge = None;
                if m.anim != Anim::Idle {
                    m.anim = Anim::Idle;
                    m.anim_start = self.time;
                }
                continue;
            }
            if m.effects.fear_from().is_some() && !m.hiding && !m.dormant {
                self.monsters[mi].slam = None;
                self.monsters[mi].dodge = None;
                if self.layout.map.blocks_at(self.monsters[mi].pos, self.monsters[mi].mover) {
                    ai::escape_terrain(self, mi, DT); // blown into lava while afraid: out first, as every monster
                } else {
                    ai::flee(self, mi, DT);
                }
                continue;
            }
            let active = player_pos.iter().any(|pp| pp.dist2(m.pos) < ACTIVE_RANGE * ACTIVE_RANGE);
            if m.water_t > 0.0 {
                // Swimming: nothing winds up and no dodge starts; it only moves (a drowner out of the water first).
                let m = &mut self.monsters[mi];
                m.ai.windup = None;
                m.ai.cast = None;
                m.announced = None;
                m.slam = None;
                m.dodge = None;
                m.channel = None;
                if self.layout.map.blocks_at(m.pos, m.mover) {
                    ai::escape_terrain(self, mi, DT);
                } else {
                    behaviour::tick(self, mi, DT, active);
                }
                continue;
            }
            // A dodging tick skips the rest of the behaviour (regroup, escape_terrain, leave_wall) for that
            // fraction of a second; the attack cooldowns still count (dodge::tick).
            facing::notice_shots(self, mi);
            if dodge::tick(self, mi, DT, false) {
                continue;
            }
            behaviour::tick(self, mi, DT, active);
        }
        Level::tick(self, DT);
        talk::tick(self, DT);
        parley::tick(self);
        talk::flush(self);
        // Only what the creature walked itself turns it: knockback, separation and slides come after.
        for (mi, b) in before.into_iter().enumerate() {
            let moved = self.monsters[mi].pos - b;
            facing::turn(self, mi, moved, DT);
            facing::cue(self, mi);
        }
        for mi in 0..self.monsters.len() {
            abilities::tick_channel(self, mi, DT);
        }
        ai::separate_monsters(self);
        for mi in 0..self.monsters.len() {
            if self.monsters[mi].alive {
                if !self.monsters[mi].is_boss || charm::is_on(&self.monsters[mi]) {
                    self.slide_monster(mi);
                }
                self.terrain_monster(mi);
            }
        }

        abilities::tick_projectiles(self, DT);
        self.tick_hazards(DT);
        objects::tick_objects(self, DT);

        for p in &mut self.players {
            if p.history.len() >= HISTORY_LEN {
                p.history.pop_front();
            }
            p.history.push_back(Vec2::new(p.mv.x, p.mv.y));
        }
        for m in &mut self.monsters {
            if m.history.len() >= HISTORY_LEN {
                m.history.pop_front();
            }
            m.history.push_back(m.pos);
            m.hurt_t = (m.hurt_t - DT).max(0.0);
            m.cds.tick(m.effects.cooldown_dt(DT));
            keystones::cool(m, DT);
        }
        let (live, dead): (Vec<Monster>, Vec<Monster>) = std::mem::take(&mut self.monsters).into_iter().partition(|m| m.alive);
        self.monsters = live;
        self.bodies.extend(dead.into_iter().filter(|m| m.fell_at.is_some()));
        let done: Vec<(u32, u32, bool)> = self.projectiles.iter().filter(|p| p.dead).filter_map(|p| p.aimed.map(|a| (p.owner, a, p.struck))).collect();
        for (owner, aimed, struck) in done {
            aim::shot_done(self, owner, aimed, struck);
        }
        self.projectiles.retain(|p| !p.dead);
        self.hazards.retain(|h| h.life > 0.0);
        self.objects.retain(|o| !o.gone);
        self.sweep_lights();

        revive::sweep(self);
        Level::post_tick(self);
        self.check_end();
    }

    fn step_player(&mut self, pi: usize) {
        let p = &mut self.players[pi];
        p.hurt_t = (p.hurt_t - DT).max(0.0);
        if !p.alive {
            p.slam = None;
            p.cast = None;
            p.inputs.clear();
            let spec = p.spectating;
            if spec.map_or(true, |s| !self.players.iter().any(|q| q.id == s && q.alive)) {
                let first = self.players.iter().find(|q| q.alive).map(|q| q.id);
                self.players[pi].spectating = first;
            }
            return;
        }
        abilities::tick_slam(self, pi);
        abilities::tick_cast(self, pi);
        let p = &mut self.players[pi];
        // One input per step; catch up with two when the queue builds up, as far as the budget allows: a hitch's
        // silent ticks banked the budget its burst spends, so a flooding client never runs faster (#273).
        p.input_budget = (p.input_budget + 1).min(INPUT_BACKLOG_MAX);
        let n = if p.inputs.len() > 3 { 2 } else { 1 };
        // A charmed hero's inputs are taken off the queue as usual but only acknowledged; the AI's input
        // below is the one that moves it (Decision 3).
        let charmed = charm::is_hero_charmed(p);
        let mut applied = 0;
        for _ in 0..n {
            let p = &mut self.players[pi];
            if p.input_budget == 0 {
                break;
            }
            let Some(input) = p.inputs.pop_front() else { break };
            p.input_budget -= 1;
            if charmed {
                p.acknowledge(&input);
            } else {
                self.apply_input(pi, input);
                applied += 1;
                // Like the client's replay: an input that leaves the hero over a chasm is the last of
                // this tick; the next waits for `terrain_player` (#393).
                let p = &self.players[pi];
                let (tx, ty) = dungeon::Map::tile_of(p.pos());
                if p.mv.dash_t <= 0.0 && self.layout.map.get(tx, ty) == Tile::Chasm as u8 {
                    break;
                }
            }
        }
        if charmed {
            let input = hero_brain::input(self, pi);
            self.apply_input(pi, input);
            applied += 1;
        }
        self.terrain_player(pi, applied);
        if !self.players[pi].alive {
            return;
        }
        let p = &mut self.players[pi];
        // Non-looping action animations fall back to idle/move.
        let action_done = matches!(p.anim, Anim::Melee | Anim::Shoot | Anim::Cast) && self.time - p.anim_start > 0.25
            || p.anim == Anim::Dash && p.mv.dash_t <= 0.0;
        if action_done || matches!(p.anim, Anim::Idle | Anim::Move) {
            let a = if p.moving { Anim::Move } else { Anim::Idle };
            if p.anim != a {
                p.anim = a;
                p.anim_start = self.time;
            }
        }
    }

    fn apply_input(&mut self, pi: usize, input: InputMsg) {
        // A ritual breaks on a move or a second press of the secondary (a primary press is ignored, below).
        if self.players[pi].cast.is_some() && (input.mx != 0 || input.my != 0 || input.secondary.is_some()) {
            revive::break_ritual(self, pi);
        }
        abilities::count_cast(self, pi);
        let under = self.under(effects::Creature::Player(pi));
        let solids = self.solids(None);
        let map = &self.layout.map;
        let p = &mut self.players[pi];
        p.acknowledge(&input);
        let fx = (p.effects.speed_mul(), p.effects.no_act(), p.effects.no_turn());
        if !fx.2 {
            p.aim = input.aim as f64;
            p.aim_dist = input.aim_dist as f64;
        }
        let cdt = p.effects.cooldown_dt(DT);
        p.cd1 = (p.cd1 - cdt).max(0.0);
        p.cd2 = (p.cd2 - cdt).max(0.0);
        if p.sinking.is_some() {
            p.moving = false;
            return; // falling or drowning: no more moves or attacks (the client predicts this too)
        }
        // Read before the step, like the client's `mayAct` (`inDeep`): the input that enters the water still acts.
        let swimming = p.mv.water_t > 0.0;
        let dashing = p.mv.dash_t > 0.0;
        // Pushed: the slide carries the hero; moves and abilities are ignored until it ends.
        let knocked = !dashing && p.mv.knocked();
        p.mv = crate::collision::step_move(
            map,
            &p.mv,
            if fx.0 == 0.0 { 0 } else { input.mx },
            if fx.0 == 0.0 { 0 } else { input.my },
            input.dive && !fx.1, // no diving while unable to act (it would undo the crowd control)
            p.sheet.speed * fx.0,
            crate::defs::abilities::DASH_SPEED,
            classes::PLAYER_RADIUS,
            DT,
            &solids,
            crate::collision::WaterBody { traits: p.water_traits(), breath: dungeon::breath(p.sheet.attrs.get(crate::defs::attributes::Attr::Con), p.sheet.traits) },
        );
        p.moving = !knocked && fx.0 > 0.0 && (input.mx != 0 || input.my != 0);
        if dashing {
            abilities::dash_contact(self, effects::Creature::Player(pi));
        }
        if knocked {
            return;
        }
        if fx.1 {
            return; // stunned: no objects, no abilities
        }
        // Swimming: only objects (a diver reaches the pool's floor), no abilities.
        if input.act && (!swimming || under) {
            objects::use_object(self, pi);
        }
        if swimming {
            return;
        }
        if let Some(shot) = input.primary.filter(|_| self.players[pi].cast.is_none()) {
            abilities::try_use(self, pi, true, shot);
        }
        if let Some(shot) = input.secondary {
            abilities::try_use(self, pi, false, shot);
        }
    }

    /// A blast pushes a monster straight away from `from`: `dist` px by a pusher
    /// of STR `str`, less or not at all against its weight (`push_dist`). Bosses,
    /// knockback-immune (incorporeal) and flying monsters are never pushed; only walls and solids stop the
    /// slide, so it can end in a chasm, deep water or lava.
    pub fn knock_monster(&mut self, mi: usize, from: Vec2, dist: f64, str: i32) {
        let m = &mut self.monsters[mi];
        if m.side == Side::Neutral && m.wild.is_none() {
            return;
        }
        let dist = push_dist(dist, str, m.weight);
        if !m.alive || m.is_boss || m.traits.knock_immune || m.airborne || m.sinking.is_some() || dist <= 0.0 {
            return;
        }
        if m.dash.is_some() {
            return; // a dashing monster is in the air, like a dashing hero
        }
        let dist = dist * m.effects.knock_taken();
        let d = m.pos - from;
        let dir = if d.len() > 0.01 { d.norm() } else { Vec2::new(1.0, 0.0) };
        m.knock = dir * crate::collision::knock_speed(dist, DT);
    }

    fn slide_monster(&mut self, mi: usize) {
        let v = self.monsters[mi].knock;
        if v == Vec2::ZERO {
            return;
        }
        let solids = self.solids(None);
        let m = &mut self.monsters[mi];
        let (x, y) = crate::collision::move_box(&self.layout.map, m.pos.x, m.pos.y, v.x * DT, v.y * DT, m.radius, Mover::Dash, &solids);
        m.pos = Vec2::new(x, y);
        m.knock = v * crate::defs::abilities::KNOCK_DECAY;
        if m.knock.len() < crate::defs::abilities::KNOCK_MIN_SPEED {
            m.knock = Vec2::ZERO;
        }
    }

    /// The ground under a monster's centre, like `terrain_player`: chasms and
    /// deep water take it (kill credit to the last hero who hurt it), lava
    /// burns monsters that are not lava walkers. A dashing monster is in the air,
    /// and a creature with its Leap ready dashes back to safe ground (`modules::on_danger`).
    fn terrain_monster(&mut self, mi: usize) {
        let m = &mut self.monsters[mi];
        if !m.alive || m.airborne || m.mover == Mover::Incorporeal {
            return; // a phantom floats over chasms, deep water and lava
        }
        if m.dash.is_some() {
            m.water_t = 0.0; // in the air, like a hero's dash
            m.breath_t = 0.0;
            return;
        }
        if let Some((t, how)) = m.sinking {
            if t - DT > 0.0 {
                m.sinking = Some((t - DT, how));
            } else {
                m.sinking = None;
                self.kill_by_terrain(mi);
            }
            return;
        }
        // A boss is the one creature that skips chasms and lava (its hall has no way in), but the water rules are everyone's.
        let boss = m.is_boss;
        let pos = m.pos;
        let (tx, ty) = dungeon::Map::tile_of(pos);
        let tile = self.layout.map.get(tx, ty);
        if self.layout.map.safe(tx, ty) {
            m.last_safe = dungeon::Map::center_of(tx, ty);
        }
        if !boss && modules::on_danger(self, mi, tile) {
            return;
        }
        let m = &mut self.monsters[mi];
        if dungeon::drowning_tile(tile, false) {
            if m.water_t == 0.0 {
                // The drowning state: nothing winds up or channels (a knock carries on, as a hero's does).
                m.channel = None;
                m.ai.windup = None;
                m.ai.cast = None;
                m.announced = None;
                m.slam = None;
            }
            m.water_t += DT;
            // Not dashing: a dashing or airborne monster returned above, so this tile is walked on.
            let tr = m.water_traits();
            let state = dungeon::water::water_state(tile, false, m.water_t, false, tr);
            m.breath_t = dungeon::water::breath_step(m.breath_t, state, tr, DT);
            // The river's current carries it like a push (its own mover is blocked by deep water).
            let (cx, cy) = match &self.layout.map.river {
                Some(r) if matches!(state, dungeon::water::WaterState::Swimming | dungeon::water::WaterState::Under) => dungeon::water_shapes::current_at(r, tile, pos.x / dungeon::TILE, pos.y / dungeon::TILE),
                _ => (0.0, 0.0),
            };
            if cx != 0.0 || cy != 0.0 {
                let solids = self.solids(None);
                let m = &mut self.monsters[mi];
                let (x, y) = crate::collision::move_box(&self.layout.map, m.pos.x, m.pos.y, cx * DT, cy * DT, m.radius, Mover::Dash, &solids);
                m.pos = Vec2::new(x, y);
            }
            let m = &mut self.monsters[mi];
            if m.breath_t >= dungeon::breath(m.attrs.get(crate::defs::attributes::Attr::Con), m.traits) {
                self.kill_by_terrain(mi);
            }
            return;
        }
        m.water_t = 0.0;
        m.breath_t = 0.0;
        if boss {
            return;
        }
        if tile == Tile::Chasm as u8 {
            m.sinking = Some((dungeon::FALL_TIME, Sink::Fall));
            m.knock = Vec2::ZERO;
            m.ai.windup = None;
            m.ai.cast = None;
            m.announced = None;
            m.anim = Anim::Idle;
            m.anim_start = self.time;
            let id = m.id;
            self.event(Ev::Sink { id, x: pos.x as f32, y: pos.y as f32, how: Sink::Fall as u8 }, Some(pos));
            return;
        }
        if tile == Tile::Lava as u8 && m.mover != Mover::Demon {
            m.burn_t += DT;
            if m.burn_t >= dungeon::LAVA_TICK {
                m.burn_t -= dungeon::LAVA_TICK;
                self.hurt_monster(mi, Damage { why: Why { what: What::Lava, ..Why::NONE }, ..Damage::new(dungeon::LAVA_DAMAGE, DamageSplit::pure(DamageType::Heat)) }, false, None);
            }
        } else {
            m.burn_t = dungeon::LAVA_TICK;
        }
    }

    /// A monster dies of the terrain (a fall or a drowning): the kill goes to the last hero who hurt it.
    fn kill_by_terrain(&mut self, mi: usize) {
        // Back to its old self first: a charmed calm animal is no kill either.
        charm::revert(self, mi);
        let m = &mut self.monsters[mi];
        // The unrecruited knight and a calm wild animal are no kill; a boar with a grudge against the heroes is.
        // A hero an enemy's Charm turned earns nothing (as in `hurt_monster`).
        let by_hero = m.last_hit_by.filter(|&pi| self.players.get(pi).is_some_and(|p| p.side == Side::Friendly));
        let counts = targets::kill_counts(m);
        if let Some(pi) = by_hero.filter(|_| counts) {
            self.players[pi].kills += 1;
        }
        self.kill_monster_by(mi, by_hero.is_some());
        self.monsters[mi].fell_at = None; // a fall or a drowning leaves no body
    }

    /// The ground under a hero's centre: a chasm takes them, deep water drowns them when their breath (CON,
    /// read now) runs out, lava burns them. Mid-dash heroes are in the air. `applied`: an input this tick
    /// already counted the time in `step_move`; a stalled hero's clock runs here, in `stall_water_t` (`applied`
    /// is how many inputs this tick took: each pays one tick of an earlier stall back).
    fn terrain_player(&mut self, pi: usize, applied: u32) {
        let p = &mut self.players[pi];
        if let Some((t, how)) = p.sinking {
            let t = t - DT;
            if t > 0.0 {
                p.sinking = Some((t, how));
            } else {
                // Still sinking while it dies: a charm it fell under names the caster (`charm::blame`).
                self.kill_player(pi, how);
                self.players[pi].sinking = None;
            }
            return;
        }
        if p.mv.dash_t > 0.0 {
            p.stall_water_t = 0.0; // in the air, like `step_move`'s water_t
            return;
        }
        let pos = p.pos();
        let (tx, ty) = dungeon::Map::tile_of(pos);
        let tile = self.layout.map.get(tx, ty);
        if tile == Tile::Chasm as u8 {
            p.sinking = Some((dungeon::FALL_TIME, Sink::Fall));
            p.mv = MoveState::at(p.mv.x, p.mv.y);
            p.anim = Anim::Idle;
            p.anim_start = self.time;
            let id = p.id;
            self.event(Ev::Sink { id, x: pos.x as f32, y: pos.y as f32, how: Sink::Fall as u8 }, None);
            return;
        }
        if dungeon::drowning_tile(tile, false) {
            let tr = p.water_traits();
            let state = dungeon::water::water_state(tile, false, p.water_total(), p.mv.diving, tr);
            // A tick with an input covers its own time; only the surplus of a burst pays an earlier stall back.
            // Only a draining breath stalls: a surface swimmer stalls nothing.
            p.stall_water_t = if dungeon::water::drains(state, tr) { (p.stall_water_t + DT - DT * applied as f64).max(0.0) } else { 0.0 };
            if p.mv.breath_t + p.stall_water_t >= dungeon::breath(p.sheet.attrs.get(crate::defs::attributes::Attr::Con), tr) {
                if !tr.swim {
                    self.kill_player(pi, Sink::Drown);
                    return;
                }
                // A diver whose breath ran out on a silent tick comes up instead (the next snapshot tells the client).
                p.mv.diving = false;
                p.mv.breath_t += p.stall_water_t;
                p.stall_water_t = 0.0;
            }
        } else {
            p.mv.water_t = 0.0;
            p.mv.breath_t = 0.0;
            p.mv.diving = false;
            p.stall_water_t = 0.0;
        }
        if self.layout.map.safe(tx, ty) {
            // The tile centre: a hero always fits there, clear of its neighbours.
            p.last_safe = dungeon::Map::center_of(tx, ty);
        }
        if tile == Tile::Lava as u8 {
            p.burn_t += DT;
            if p.burn_t >= dungeon::LAVA_TICK {
                p.burn_t -= dungeon::LAVA_TICK;
                self.hurt_player(pi, Damage { why: Why { what: What::Lava, ..Why::NONE }, ..Damage::new(dungeon::LAVA_DAMAGE, DamageSplit::pure(DamageType::Heat)) });
            }
        } else {
            p.burn_t = dungeon::LAVA_TICK; // the first touch of lava burns at once
        }
    }

    /// Death by terrain: armour does not help. In debug mode the hero climbs
    /// back out onto the last safe ground instead.
    pub fn kill_player(&mut self, pi: usize, how: Sink) {
        let p = &mut self.players[pi];
        if !p.alive {
            return;
        }
        if p.immortal() {
            p.mv = MoveState::at(p.last_safe.x, p.last_safe.y);
            p.stall_water_t = 0.0;
            let (id, at) = (p.id, p.last_safe);
            self.event(Ev::Sink { id, x: at.x as f32, y: at.y as f32, how: 2 }, None);
            return;
        }
        let victim = effects::Creature::Player(pi);
        let blamed = charm::blame(self, victim, None);
        let charm_text = charm::fallen_text(self, victim, None);
        let p = &mut self.players[pi];
        p.hp = 0.0;
        p.alive = false;
        p.mv = MoveState::at(p.mv.x, p.mv.y);
        let (id, pos, kind, name) = (p.id, p.pos(), p.kind() as u8, p.name.clone());
        self.event(Ev::Died { id, x: pos.x as f32, y: pos.y as f32, kind }, None);
        let text = charm_text.unwrap_or_else(|| match how {
            Sink::Fall => format!("{name} fell into the abyss"),
            Sink::Drown => format!("{name} drowned"),
        });
        self.event(Ev::Msg { text }, None);
        // A charmed hero lost to the terrain is the caster's kill; any other fall is not in the log.
        if blamed.is_some() {
            rules_log::death(self, rules_log::DeathFacts { target: victim, by: blamed, tick: None, credit: None });
        }
    }

    /// A living hero within a chest's E reach wakes a hiding mimic (so a mimic never shows an E hint).
    fn wake_mimics(&mut self) {
        use crate::defs::{classes::PLAYER_RADIUS, objects::in_use_reach};
        for mi in 0..self.monsters.len() {
            let m = &self.monsters[mi];
            if !(m.alive && m.hiding && m.etype == Some(EnemyType::Mimic)) {
                continue;
            }
            let (pos, r) = (m.pos, m.radius);
            let hero = (0..self.players.len())
                .filter(|&i| self.players[i].alive)
                .map(|i| (self.players[i].pos(), self.creature_height(effects::Creature::Player(i))))
                .filter(|&(p, h)| in_use_reach(p.dist(pos) - r - PLAYER_RADIUS, -h))
                .min_by(|a, b| a.0.dist(pos).total_cmp(&b.0.dist(pos)))
                .map(|(p, _)| p);
            if let Some(hero) = hero {
                self.wake_mimic(mi);
                // It turns to whoever came near (after the wake: `notice` skips a hiding creature).
                facing::notice(self, mi, (hero - pos).angle());
            }
        }
    }

    /// The mimic drops its disguise: a short pause while the lid flies open, then it hunts.
    pub fn wake_mimic(&mut self, mi: usize) {
        rules_log::revealed(self, self.monsters[mi].id);
        let m = &mut self.monsters[mi];
        m.hiding = false;
        m.ai.hold = enemies::MIMIC_WAKE_T;
        m.ai.cd = m.ai.cd.max(enemies::MIMIC_WAKE_T);
    }

    /// Coins go to every living party member, like XP.
    pub(crate) fn give_coins(&mut self, pos: Vec2, coins: u32) {
        if coins == 0 {
            return;
        }
        for p in self.players.iter_mut().filter(|p| p.alive) {
            p.coins += coins;
        }
        // Sent to everyone: the whole party counts the coins, even out of sight.
        self.event(Ev::Coins { x: pos.x as f32, y: pos.y as f32, v: coins }, None);
    }

    fn tick_hazards(&mut self, dt: f64) {
        for hi in 0..self.hazards.len() {
            let h = &mut self.hazards[hi];
            h.life -= dt;
            h.pulse_t -= dt;
            if h.pulse_t > 0.0 {
                continue;
            }
            h.pulse_t = 0.5;
            let (pos, r, side, owner, pulse) = (h.pos, h.radius, h.side, h.owner, h.pulse.clone());
            match (side, pulse) {
                (Side::Hostile, HazardPulse::Hurt(dmg)) => {
                    for c in self.foes_touching(pos, r, false) {
                        self.hurt_creature(c, dmg.clone());
                    }
                    objects::hurt_objects_in(self, pos, r, None, dmg);
                }
                (Side::Hostile, HazardPulse::Bind(on)) => {
                    for c in self.foes_touching(pos, r, false) {
                        for &on in &on {
                            self.apply(c, Apply::from_hit(on));
                        }
                    }
                }
                (Side::Friendly, HazardPulse::Hurt(dmg)) => {
                    // Only a hero still on the heroes' side is credited with what the ground it made does.
                    let credit = owner.and_then(|o| self.player_idx(o)).filter(|&pi| self.players[pi].side == Side::Friendly);
                    for c in self.heroes_hazard_targets(pos, r) {
                        match c {
                            effects::Creature::Monster(mi) => {
                                self.hurt_monster(mi, dmg.clone(), false, credit);
                            }
                            effects::Creature::Player(_) => self.hurt_creature(c, dmg.clone()),
                        }
                    }
                }
                (Side::Friendly, HazardPulse::Bind(on)) => {
                    let owner = owner.unwrap_or(0);
                    let from = self.players.iter().find(|p| p.id == owner).map_or(pos, |p| p.pos());
                    for c in self.heroes_hazard_targets(pos, r) {
                        for &on in &on {
                            self.apply(c, Apply { source: Some((owner, from)), origin: Some((owner, What::Ability(crate::defs::abilities::AbilityId::Entangle))), ..Apply::from_hit(on) });
                        }
                    }
                }
                (Side::Neutral, HazardPulse::Hurt(_) | HazardPulse::Bind(_)) => {}
            }
        }
    }

    /// What a hazard made for the heroes' side acts on: the living, awake monsters it may hit (not allies, not
    /// hiding mimics or dormant ones) and then the living heroes on another side, whose bodies touch the circle
    /// at `at` and that its centre can see (a hazard does not reach through walls).
    fn heroes_hazard_targets(&self, at: Vec2, r: f64) -> Vec<effects::Creature> {
        let sees = |p: Vec2| crate::collision::line_of_sight(&self.layout.map, at, p);
        let monsters = (0..self.monsters.len()).filter(|&mi| {
            let m = &self.monsters[mi];
            m.alive && targets::may_hit(self, Side::Friendly, effects::Creature::Monster(mi)) && !m.hiding && !m.dormant && m.sinking.is_none() && !self.under(effects::Creature::Monster(mi)) && m.pos.dist(at) < r + m.radius && sees(m.pos)
        });
        let heroes = (0..self.players.len()).filter(|&pi| {
            let p = &self.players[pi];
            p.alive && targets::may_hit(self, Side::Friendly, effects::Creature::Player(pi)) && p.sinking.is_none() && !self.under(effects::Creature::Player(pi)) && p.pos().dist(at) < r + classes::PLAYER_RADIUS && sees(p.pos())
        });
        monsters.map(effects::Creature::Monster).chain(heroes.map(effects::Creature::Player)).collect()
    }

    pub fn spawn_hazard(&mut self, kind: EntityKind, pos: Vec2, radius: f64, life: f64, side: Side, owner: Option<u32>, pulse: HazardPulse) {
        let id = self.alloc_id();
        self.hazards.push(Hazard { id, kind, pos, radius, life, pulse_t: 0.25, side, owner, pulse });
        self.attach_kind_light(id, kind);
    }

    pub fn hurt_player(&mut self, pi: usize, dmg: Damage) {
        #[cfg(test)]
        {
            self.last_hit = Some(dmg.clone());
        }
        // A hero still loading the level is safe from everything, not only from targeting (#322).
        if !self.players[pi].alive || self.players[pi].loading || self.under(effects::Creature::Player(pi)) {
            return;
        }
        if !dmg.from_effect {
            self.reveal(effects::Creature::Player(pi), rules_log::EndReason::RevealedByHit);
        }
        if dmg.amount == 0.0 && !dmg.on_hit.is_empty() && !dmg.from_effect {
            self.hit_effects(effects::Creature::Player(pi), &dmg); // a pure effect hit: no number, no flash
            return;
        }
        let res = keystones::hurt_res(&self.players[pi], self.players[pi].effects.res(self.players[pi].res));
        let parts = resolve_parts(&dmg, &res);
        let raw: f64 = parts.iter().sum();
        let p = &mut self.players[pi];
        let v = raw;
        let imm = raw == 0.0 && dmg.amount > 0.0;
        let hp_before = p.hp;
        // Debug mode: hits still show, but nothing is subtracted.
        if !p.immortal() {
            p.hp -= v;
        }
        if !imm {
            p.hurt_t = 0.15;
            p.hurt_dir = dmg.dir.map(|d| d.angle());
        }
        let (hp_after, debug) = (p.hp.max(0.0), p.immortal());
        let pos = p.pos();
        rules_log::hit_begin(self, rules_log::HitFacts { target: effects::Creature::Player(pi), dmg: dmg.clone(), res, parts, hp_before, hp_after, dealt: hp_before - hp_after, taken: v, outcome: if imm { rules_log::HitOutcome::Immune } else if debug { rules_log::HitOutcome::DebugNoLoss } else { rules_log::HitOutcome::Dealt } });
        let ty = dmg.split.main_type() as u8;
        self.event_on_hero(Ev::Dmg { x: pos.x as f32, y: pos.y as f32 - 10.0, v: v as f32, crit: false, p: true, ty, imm }, pos);
        if self.players[pi].hp <= 0.0 {
            // A death through a charm is the caster's (the victim's, or the killer's if it was charmed).
            let blamed = charm::blame(self, effects::Creature::Player(pi), dmg.why.by);
            let text = charm::fallen_text(self, effects::Creature::Player(pi), dmg.why.by);
            let p = &mut self.players[pi];
            p.hp = 0.0;
            p.alive = false;
            p.fell_at = Some(self.time);
            p.mv = MoveState::at(p.mv.x, p.mv.y);
            let (id, kind, name) = (p.id, p.kind() as u8, p.name.clone());
            self.event(Ev::Died { id, x: pos.x as f32, y: pos.y as f32, kind }, None);
            self.event(Ev::Msg { text: text.unwrap_or_else(|| format!("{name} has fallen")) }, None);
            rules_log::death(self, rules_log::DeathFacts { target: effects::Creature::Player(pi), by: blamed.or(dmg.why.by), tick: if let What::Tick(k) = dmg.why.what { Some(k) } else { None }, credit: None });
        }
        if self.players[pi].alive && !dmg.from_effect {
            if v > 0.0 {
                self.damage_wakes(effects::Creature::Player(pi));
            }
            self.type_effect_hit(effects::Creature::Player(pi), &dmg);
            self.hit_effects(effects::Creature::Player(pi), &dmg);
        }
        rules_log::hit_end(self);
    }

    /// Knockback from a strong melee hit: the hero slides straight away from
    /// `from` (along `fallback` if they stand on the same spot), `dist` px by a
    /// pusher of STR `str`, less or not at all against their weight (`push_dist`).
    /// Mid-dash heroes are in the air and not pushed; a new push replaces an
    /// old one. Only walls stop the slide, so it can end in a chasm or deep water.
    pub fn knock_player(&mut self, pi: usize, from: Vec2, fallback: f64, dist: f64, str: i32) {
        let p = &mut self.players[pi];
        let dist = push_dist(dist, str, p.sheet.weight);
        // A hero still loading the level is not pushed either (#322).
        if !p.alive || p.loading || p.sinking.is_some() || p.mv.dash_t > 0.0 || dist <= 0.0 {
            return;
        }
        let dist = dist * p.effects.knock_taken();
        let d = p.pos() - from;
        let dir = if d.len() > 0.01 { d.norm() } else { Vec2::from_angle(fallback) };
        let v = crate::collision::knock_speed(dist, DT);
        p.mv.knock_vx = dir.x * v;
        p.mv.knock_vy = dir.y * v;
    }

    /// Heals hero `pi` up to the maximum; returns what they gained. `by` is who heals them and with what.
    pub fn heal_player(&mut self, pi: usize, amount: f64, by: Option<(u32, What)>) -> f64 {
        if self.under(effects::Creature::Player(pi)) {
            return 0.0;
        }
        let hp_before = self.players[pi].hp;
        let healed = self.mend_player(pi, amount);
        rules_log::heal(self, rules_log::HealFacts { target: effects::Creature::Player(pi), by, healed, hp_before });
        healed
    }

    /// The heal itself.
    fn mend_player(&mut self, pi: usize, amount: f64) -> f64 {
        let p = &mut self.players[pi];
        if !p.alive {
            return 0.0;
        }
        let healed = amount.min(p.max_hp - p.hp);
        p.hp += healed;
        let pos = p.pos();
        if healed > 0.0 {
            self.event_on_hero(Ev::Heal { x: pos.x as f32, y: pos.y as f32 - 10.0, v: healed as f32, p: true }, pos);
        }
        healed
    }

    /// The enemies' foes: living heroes on another side than the enemies' within r + PLAYER_RADIUS and allies and wild animals within r + radius of `at`; with `los`, only those in line of sight.
    pub fn foes_touching(&self, at: Vec2, r: f64, los: bool) -> Vec<effects::Creature> {
        let reach = |p: Vec2, radius: f64| p.dist(at) < r + radius && (!los || crate::collision::line_of_sight(&self.layout.map, at, p));
        let heroes = self.players.iter().enumerate().filter(|(_, p)| targets::foes(Side::Hostile, p.side) && p.alive && reach(p.pos(), classes::PLAYER_RADIUS)).map(|(i, _)| effects::Creature::Player(i)).filter(|&c| !self.under(c));
        let allies = self.monsters.iter().enumerate().filter(|(i, m)| targets::enemies_may_hit(m) && m.alive && m.sinking.is_none() && !self.under(effects::Creature::Monster(*i)) && reach(m.pos, m.radius)).map(|(i, _)| effects::Creature::Monster(i));
        heroes.chain(allies).collect()
    }

    /// Does an attack of damage `split` pass through `c`? Only a bodiless monster is passed through, and only when
    /// its final resistance (gear and effects included, as `hurt_monster` takes it) to every type of the attack
    /// is 100 %: a share it resists less hits it. No hero is bodiless.
    pub fn passes_through(&self, c: effects::Creature, split: &DamageSplit) -> bool {
        let effects::Creature::Monster(mi) = c else { return false };
        let m = &self.monsters[mi];
        m.traits.bodiless && {
            let res = m.effects.res(m.res);
            DamageType::ALL.into_iter().all(|t| split.share(t) <= 0.0 || res.capped(t) >= 1.0)
        }
    }

    /// The creature (hero or monster) with entity id `id`, living or not; `None` when it is gone from the run.
    /// Heroes and monsters share one id space (`alloc_id`).
    pub fn creature_by_id(&self, id: u32) -> Option<effects::Creature> {
        self.player_idx(id).map(effects::Creature::Player).or_else(|| self.monster_idx(id).map(effects::Creature::Monster))
    }

    /// Whether `c` is alive.
    pub fn creature_alive(&self, c: effects::Creature) -> bool {
        match c {
            effects::Creature::Player(i) => self.players[i].alive,
            effects::Creature::Monster(i) => self.monsters[i].alive,
        }
    }

    /// Is `c`'s head under water? Then it is out of reach: not targeted, and no hit, damage or effect reaches
    /// it (its own breath still runs out).
    pub fn under(&self, c: effects::Creature) -> bool {
        match c {
            effects::Creature::Player(i) => {
                let p = &self.players[i];
                dungeon::water::head_under(p.water_total(), p.mv.diving, p.water_traits())
            }
            effects::Creature::Monster(i) => {
                let m = &self.monsters[i];
                dungeon::water::head_under(m.water_t, false, m.water_traits())
            }
        }
    }

    /// Height of `c` for the hand-reach sphere: 0 on the ground or at the surface, the pool's floor while Under.
    pub fn creature_height(&self, c: effects::Creature) -> f64 {
        if self.under(c) { crate::defs::objects::UNDER_DEPTH } else { 0.0 }
    }

    /// Does object `oi` lie on the bottom of deep water? (Derived from its tile: no state.)
    pub fn object_under_water(&self, oi: usize) -> bool {
        self.layout.map.tile_at(self.objects[oi].pos) == dungeon::Tile::DeepWater as u8
    }

    pub fn object_height(&self, oi: usize) -> f64 {
        if self.object_under_water(oi) { crate::defs::objects::UNDER_DEPTH } else { 0.0 }
    }

    pub fn creature_pos(&self, c: effects::Creature) -> Vec2 {
        match c {
            effects::Creature::Player(i) => self.players[i].pos(),
            effects::Creature::Monster(i) => self.monsters[i].pos,
        }
    }

    pub fn creature_id(&self, c: effects::Creature) -> u32 {
        match c {
            effects::Creature::Player(i) => self.players[i].id,
            effects::Creature::Monster(i) => self.monsters[i].id,
        }
    }

    /// The body radius a melee reach is measured to.
    pub fn creature_radius(&self, c: effects::Creature) -> f64 {
        match c {
            effects::Creature::Player(_) => classes::PLAYER_RADIUS,
            effects::Creature::Monster(i) => self.monsters[i].radius,
        }
    }

    /// An enemy attack on a hero or an ally (no hero is the source).
    pub fn hurt_creature(&mut self, c: effects::Creature, dmg: Damage) {
        match c {
            effects::Creature::Player(i) => self.hurt_player(i, dmg),
            effects::Creature::Monster(i) => {
                self.hurt_monster(i, dmg, false, None);
            }
        }
    }

    pub fn knock_creature(&mut self, c: effects::Creature, from: Vec2, fallback: f64, dist: f64, str: i32) {
        match c {
            effects::Creature::Player(i) => self.knock_player(i, from, fallback, dist, str),
            effects::Creature::Monster(i) => self.knock_monster(i, from, dist, str),
        }
    }

    /// Heals monster `mi` up to its maximum; returns what it gained. Shown like a hero's heal for an ally.
    pub fn heal_monster(&mut self, mi: usize, amount: f64, by: Option<(u32, What)>) -> f64 {
        if !self.monsters[mi].alive || self.monsters[mi].side == Side::Neutral || self.under(effects::Creature::Monster(mi)) {
            return 0.0;
        }
        let m = &mut self.monsters[mi];
        let hp_before = m.hp;
        let healed = amount.min(m.max_hp - m.hp).max(0.0);
        m.hp += healed;
        let (pos, ally) = (m.pos, m.side == Side::Friendly);
        if healed > 0.0 {
            let ev = Ev::Heal { x: pos.x as f32, y: pos.y as f32 - 10.0, v: healed as f32, p: ally };
            if ally {
                self.event_on_hero(ev, pos);
            } else {
                self.event(ev, Some(pos));
            }
        }
        rules_log::heal(self, rules_log::HealFacts { target: effects::Creature::Monster(mi), by, healed, hp_before });
        healed
    }

    /// A hit on a wild animal that fights back gives it a grudge against the side that caused the hit: the hero it comes from
    /// (`src_player`), else the creature in `dmg.why.by` (a hero or an ally: the heroes; an enemy: the
    /// enemies). Terrain has no `by` and gives none.
    fn hit_gives_grudge(&mut self, mi: usize, dmg: &Damage, src_player: Option<usize>) {
        let Some(wild) = self.monsters[mi].wild else { return };
        let by = dmg.why.by;
        // A fleeing animal runs from whoever hit it (a hit with no attacker, like lava, scares nothing).
        if wild.reaction == targets::Reaction::Flee {
            // The one it runs from: the creature that struck (the wolf, not the ranger it bites for), else the hero.
            let attacker = by.filter(|&id| self.monster_idx(id).is_some_and(|bi| self.monsters[bi].alive)).or(src_player.map(|pi| self.players[pi].id)).or(by);
            let from = attacker.and_then(|id| ai::living_pos(self, id));
            if let (Some(id), Some(from)) = (attacker, from) {
                let dist = from.dist(self.monsters[mi].pos);
                if let Some(w) = self.monsters[mi].wild.as_mut() {
                    // It runs at least `WILD_MIN_FLEE`, then until the attacker is 48 px farther than it was at the hit.
                    *w = targets::Wild { scare: Some(id), min_flee: enemies::WILD_MIN_FLEE, scare_from: from, calm_dist: enemies::WILD_CALM_DIST.max(dist + 48.0), ..*w };
                }
            }
            return;
        }
        // The side of the hero it comes from (a hero an enemy's Charm turned makes the animal grudge the enemies).
        let hero = src_player.or_else(|| by.and_then(|id| self.player_idx(id)));
        let grudge = if let Some(pi) = hero {
            Some(self.players[pi].side)
        } else {
            by.and_then(|id| self.monster_idx(id)).map(|bi| self.monsters[bi].side)
        };
        match grudge {
            Some(Side::Friendly) => self.monsters[mi].grudge.heroes = true,
            Some(Side::Hostile) => self.monsters[mi].grudge.enemies = true,
            Some(Side::Neutral) | None => {}
        }
    }

    /// Returns true if the monster took damage.
    pub fn hurt_monster(&mut self, mi: usize, dmg: Damage, crit: bool, src_player: Option<usize>) -> bool {
        // Nothing hurts a Neutral monster that is not wild, not even a hit that would pass through it.
        if self.monsters[mi].side == Side::Neutral && self.monsters[mi].wild.is_none() {
            return false;
        }
        if self.under(effects::Creature::Monster(mi)) {
            return false;
        }
        // One central guard: a hit a bodiless monster fully resists is no hit at all (no keystone, reveal, number or effect).
        if self.monsters[mi].alive && !dmg.from_effect && self.passes_through(effects::Creature::Monster(mi), &dmg.split) {
            return false;
        }
        self.hit_gives_grudge(mi, &dmg, src_player);
        let dmg = keystones::on_hit(self, mi, dmg);
        #[cfg(test)]
        {
            self.last_hit = Some(dmg.clone());
        }
        if !self.monsters[mi].alive {
            return false;
        }
        let pos = self.monsters[mi].pos;
        let ally = self.monsters[mi].side == Side::Friendly;
        // No hit from a hero hurts a monster of the hero's own side (the heroes' allies, for a hero on the heroes' side).
        if src_player.is_some_and(|pi| self.players[pi].side == self.monsters[mi].side) {
            return false;
        }
        if !dmg.from_effect {
            // Any direct hit shows an invisible monster, even one it resists or a shield absorbs.
            self.reveal(effects::Creature::Monster(mi), rules_log::EndReason::RevealedByHit);
        }
        if self.monsters[mi].is_boss && !Level::on_boss_hurt(self, mi) {
            let (hp, res) = (self.monsters[mi].hp, self.monsters[mi].res);
            rules_log::hit_begin(self, rules_log::HitFacts { target: effects::Creature::Monster(mi), dmg: dmg.clone(), res, parts: [0.0; DamageType::COUNT], hp_before: hp, hp_after: hp, dealt: 0.0, taken: 0.0, outcome: rules_log::HitOutcome::Shielded }); rules_log::hit_end(self);
            return false;
        }
        if dmg.amount == 0.0 && !dmg.on_hit.is_empty() && !dmg.from_effect {
            self.hit_effects(effects::Creature::Monster(mi), &dmg);
            return true;
        }
        let res = self.monsters[mi].effects.res(self.monsters[mi].res);
        let parts = resolve_parts(&dmg, &res);
        let raw: f64 = parts.iter().sum();
        let ty = dmg.split.main_type() as u8;
        // Hits by heroes go to the whole party, even out of view: the shot was seen leaving.
        let seen_by = src_player.is_none().then_some(pos);
        // Only a tick of an effect can reach an invisible enemy now (a hit revealed it): no number at its spot.
        let hidden = !ally && self.monsters[mi].effects.has(crate::defs::effects::EffectKind::Invisible);
        let imm = raw == 0.0 && dmg.amount > 0.0;
        let m = &mut self.monsters[mi];
        let hp_before = m.hp;
        m.hp -= raw;
        if !imm {
            m.hurt_t = 0.15;
            m.hurt_dir = dmg.dir.map(|d| d.angle());
        }
        let applied = raw.min(m.hp + raw);
        let hp_after = m.hp.max(0.0);
        rules_log::hit_begin(self, rules_log::HitFacts { target: effects::Creature::Monster(mi), dmg: dmg.clone(), res, parts, hp_before, hp_after, dealt: applied, taken: raw, outcome: if imm { rules_log::HitOutcome::Immune } else { rules_log::HitOutcome::Dealt } });
        let ev = Ev::Dmg { x: pos.x as f32, y: pos.y as f32 - 10.0, v: raw as f32, crit, p: ally, ty, imm };
        if ally {
            self.event_on_hero(ev, pos); // shown like damage on a hero
        } else if !hidden {
            self.event(ev, seen_by);
        }
        // A hero an enemy's Charm turned earns nothing from an effect it started before.
        let last_hit_by = self.monsters[mi].last_hit_by.filter(|&pi| pi < self.players.len() && self.players[pi].side == Side::Friendly);
        if src_player.is_none() && dmg.from_effect {
            if let Some(pi) = last_hit_by {
                self.players[pi].damage += applied;
            }
        }
        if let Some(pi) = src_player {
            self.monsters[mi].last_hit_by = Some(pi);
            self.players[pi].damage += applied;
        }
        if src_player.is_some() {
            if self.monsters[mi].hiding {
                self.wake_mimic(mi);
            }
            self.monsters[mi].dormant = false;
        }
        // Getting hit makes a creature look back along the attack (never at the attacker's position).
        // After the wake: `notice` skips a hiding Mimic.
        if let Some(d) = dmg.dir.filter(|_| !dmg.from_effect && self.monsters[mi].hp > 0.0) {
            facing::notice(self, mi, crate::math::angle_diff(d.angle() + std::f64::consts::PI, 0.0));
        }
        if self.monsters[mi].hp <= 0.0 {
            // Back to its old self first: the kill counts, and pays, as the enemy's.
            charm::revert(self, mi);
            // The kill goes to the hero who struck, or whose effect ticked it down.
            let credit = if src_player.is_some() { src_player } else if dmg.from_effect { last_hit_by } else { None };
            // A calm wild animal is no kill; a boar with a grudge against the heroes is.
            let counts = targets::kill_counts(&self.monsters[mi]);
            if let Some(pi) = credit.filter(|_| counts) {
                self.players[pi].kills += 1;
            }
            rules_log::death(self, rules_log::DeathFacts { target: effects::Creature::Monster(mi), by: dmg.why.by, tick: if let What::Tick(k) = dmg.why.what { Some(k) } else { None }, credit: credit.filter(|_| counts) });
            // Killed on the heroes' side: a hero, or an ally of theirs (the wolf, a recruit).
            let by_ally = dmg.why.by.and_then(|id| self.monster_idx(id)).is_some_and(|bi| self.monsters[bi].side == Side::Friendly);
            self.kill_monster_by(mi, credit.is_some() || by_ally);
        }
        if self.monsters[mi].alive && !dmg.from_effect {
            if raw > 0.0 {
                self.damage_wakes(effects::Creature::Monster(mi));
            }
            self.type_effect_hit(effects::Creature::Monster(mi), &dmg);
            self.hit_effects(effects::Creature::Monster(mi), &dmg);
        }
        rules_log::hit_end(self);
        true
    }

    pub fn kill_monster(&mut self, mi: usize) {
        self.kill_monster_by(mi, false);
    }

    /// Kills monster `mi`. `by_heroes`: it fell on the heroes' side (a hero, an ally of theirs, or a fall
    /// after a hero's hit); only that makes a wild animal with a grudge against the heroes pay its XP. A
    /// wild animal pays no coins and gives no message, whoever killed it.
    pub fn kill_monster_by(&mut self, mi: usize, by_heroes: bool) {
        if !self.monsters[mi].alive {
            return;
        }
        // A charmed monster dies as the enemy it is, not as a fallen companion.
        charm::revert(self, mi);
        let m = &mut self.monsters[mi];
        // Bosses end their level; minions die with, and are raised by, their master.
        if !m.is_boss && m.owner.is_none() {
            m.fell_at = Some(self.time);
        }
        if m.companion.as_ref().is_some_and(|c| c.summoned && self.players.iter().any(|p| p.wolf == Some(m.id))) {
            wolf::wolf_died(self, mi);
            return;
        }
        if m.companion.is_some() {
            companion::died(self, mi);
            return;
        }
        m.alive = false;
        m.hp = 0.0;
        let (id, pos, kind) = (m.id, m.pos, m.kind as u8);
        let (xp, coins) = match m.wild {
            Some(_) if !(by_heroes && m.grudge.heroes) => (0, 0),
            Some(_) => (progression::xp_for_kill(m.etype), 0),
            None => (progression::xp_for_kill(m.etype), progression::coins_for_kill(m.etype)),
        };
        self.event(Ev::Died { id, x: pos.x as f32, y: pos.y as f32, kind }, Some(pos));
        // XP goes to every living party member (spent later via progression).
        for p in self.players.iter_mut().filter(|p| p.alive) {
            p.xp += xp;
        }
        self.give_coins(pos, coins);
        // Raised and bound minions die with their master.
        let minions: Vec<usize> = self.monsters.iter().enumerate().filter(|(_, o)| o.alive && o.owner == Some(id)).map(|(i, _)| i).collect();
        for i in minions {
            self.kill_monster(i);
        }
        Level::on_killed(self, id);
    }

    fn check_end(&mut self) {
        if self.ended.is_none() && Level::failed(self) {
            self.ended = Some((false, self.time + END_DELAY));
        }
    }

    pub fn finished(&self) -> Option<bool> {
        match self.ended {
            Some((victory, at)) if self.time >= at => Some(victory),
            _ => None,
        }
    }

    pub fn end_msg(&self, victory: bool) -> ServerMsg {
        ServerMsg::RunEnded {
            victory,
            level: self.level.id(),
            boss: self.level.boss_id(),
            time: self.time as f32,
            stats: self
                .players
                .iter()
                .map(|p| PlayerStats {
                    name: p.name.clone(),
                    class: p.class,
                    kills: p.kills,
                    damage: p.damage as f32,
                    healing: p.healing as f32,
                    xp: p.xp,
                    coins: p.coins,
                    alive: p.alive,
                })
                .collect(),
        }
    }

    /// The run for the statistics; `victory` is `None` when everyone left.
    pub fn record(&self, victory: Option<bool>) -> RunRecord {
        RunRecord {
            level: self.level.id(),
            boss: self.level.boss_id(),
            outcome: match victory {
                Some(true) => Outcome::Victory,
                Some(false) => Outcome::Defeat,
                None => Outcome::Abandoned,
            },
            duration_s: self.time,
            debug: self.debug,
            players: self
                .players
                .iter()
                .map(|p| RunPlayerRecord {
                    account: p.account,
                    character: p.character,
                    class: p.class,
                    kills: p.kills,
                    damage: p.damage,
                    healing: p.healing,
                    xp: p.xp,
                    coins: p.coins,
                    survived: p.alive,
                    left: p.left,
                })
                .collect(),
        }
    }

    /// XP and coins to bank per character. Players who left early keep
    /// what they earned. A debug run awards too: the database banks only
    /// characters whose account kind matches `record().debug`.
    pub fn awards(&self) -> Vec<Award> {
        self.players
            .iter()
            .filter_map(|p| {
                let items = p.items_changed.then(|| crate::progress::RunItems { start_equipment: p.start_items.0, start_inventory: p.start_items.1.clone(), equipment: p.build.equipment, inventory: p.inventory.clone(), found: p.found.clone() });
                Some(Award { character: p.character?, xp: p.xp, coins: p.coins, items })
            })
            .filter(|a| a.xp > 0 || a.coins > 0 || a.items.is_some())
            .collect()
    }
}

/// Runs a dungeon until it ends or everyone has left, then tells the lobby.
#[tracing::instrument(name = "run", skip_all, fields(run = run.id, level = ?run.level.id(), boss = ?run.level.boss_id(), players = run.players.len(), outcome = tracing::field::Empty))]
pub async fn run_task(mut run: Run, mut rx: UnboundedReceiver<RunCmd>, lobby: SharedLobby) {
    let mut outcome = None;
    run.begin_loading();
    let held_since = Instant::now();
    for p in &run.players {
        run.send(p, &run.start_info(p));
    }
    if run.debug {
        for pi in 0..run.players.len() {
            run.set_debug(pi, true);
        }
    }
    let mut interval = tokio::time::interval(Duration::from_secs_f64(DT));
    interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Burst);
    let mut avg_ms = 0.0f32;
    loop {
        interval.tick().await;
        while let Ok(cmd) = rx.try_recv() {
            run.handle(cmd);
        }
        if run.waiting {
            if run.hold_over(held_since.elapsed().as_secs_f64()) {
                run.release();
            } else {
                if run.players.iter().all(|p| p.tx.is_none()) {
                    break;
                }
                continue;
            }
        }
        let t0 = Instant::now();
        run.step();
        run.send_live_sheets();
        if run.tick % debug::PATH_EVERY == 0 {
            debug::send_paths(&run);
        }
        if run.tick % SNAPSHOT_EVERY == 0 {
            visibility::send_snapshots(&mut run);
        }
        let ms = t0.elapsed().as_secs_f32() * 1000.0;
        avg_ms = avg_ms * 0.95 + ms * 0.05;
        run.srv_ms = avg_ms;
        telemetry::metrics().tick_ms(ms as f64);

        if let Some(victory) = run.finished() {
            let msg = run.end_msg(victory);
            for p in &run.players {
                run.send(p, &msg);
            }
            outcome = Some(victory);
            break;
        }
        if run.players.iter().all(|p| p.tx.is_none()) {
            break;
        }
    }
    let record = run.record(outcome);
    tracing::Span::current().record("outcome", record.outcome.as_str());
    crate::lobby::finish_run(&lobby, run.id, run.awards(), record).await;
}

#[cfg(test)]
pub mod tests {
    use super::*;
    /// Removes the Neutral monsters (the start room's knight) so a test sees only what it set up.
    pub fn without_neutrals(run: &mut Run) {
        run.monsters.retain(|m| m.side != Side::Neutral);
    }

    /// A pusher's STR above every hero's weight + 4: its pushes keep their full distance.
    pub const PUSH_STR: i32 = 30;
    use crate::defs::abilities::AbilityId;
    use crate::defs::items::{EquipSlot, Equipment, ItemId};
    use tokio::sync::mpsc::unbounded_channel;

    /// Turns monster `mi`'s body towards `at`, its head straight ahead: a creature sees in a cone, so a test that
    /// wants it to see a hero first has it look there.
    pub fn face(run: &mut Run, mi: usize, at: Vec2) {
        let m = &mut run.monsters[mi];
        m.aim = m.pos.angle_to(at);
        m.gaze = 0.0;
    }

    pub fn test_run(classes: &[ClassId], boss: BossId) -> Run {
        let with: Vec<(ClassId, Build)> = classes.iter().map(|&c| (c, Build::start(c))).collect();
        test_run_with(&with, boss)
    }

    /// A real shot for a test: an enemy of `etype` spawns at `from` and uses `id` toward `to` through
    /// `monster_use`. If its kit lacks `id`, the kit is replaced by a kit of just `id` (made from its
    /// Attributes: a spell needs no weapon). It stays dormant afterwards, so it does nothing more. Returns its id.
    pub fn enemy_use(run: &mut Run, etype: EnemyType, from: Vec2, id: AbilityId, to: Vec2) -> u32 {
        let owner = run.spawn_enemy(etype, from, None);
        let mi = run.monster_idx(owner).unwrap();
        if run.monsters[mi].kit.get(id).is_none() {
            let m = &run.monsters[mi];
            run.monsters[mi].kit = crate::sheet::monster_kit(&[id], &m.attrs, &[], crate::sheet::Body::of(m.radius), &[]);
        }
        face(run, mi, to); // a release goes no further than the gate off the body
        assert!(abilities::monster_use(run, mi, id, to), "{id:?} is used");
        run.monsters[mi].dormant = true;
        owner
    }

    /// The class start with `item` in `slot`.
    pub fn build_with(class: ClassId, slot: EquipSlot, item: ItemId) -> Build {
        Build { equipment: Equipment::starter(class).with(slot, item), ..Build::start(class) }
    }

    /// A run whose heroes bring the given builds.
    pub fn test_run_with(classes: &[(ClassId, Build)], boss: BossId) -> Run {
        let members = classes
            .iter()
            .enumerate()
            .map(|(i, (c, build))| {
                let (tx, _rx) = unbounded_channel();
                std::mem::forget(_rx);
                Member { conn: i as u32 + 1, name: format!("p{i}"), class: *c, tx, account: None, character: None, build: build.clone(), inventory: Vec::new() }
            })
            .collect();
        Run::new(1, members, 7, LevelChoice::Dungeon { boss: Some(boss) })
    }

    pub fn test_run_seed(classes: &[ClassId], boss: BossId, seed: u64) -> Run {
        let members = classes
            .iter()
            .enumerate()
            .map(|(i, c)| {
                let (tx, _rx) = unbounded_channel();
                std::mem::forget(_rx);
                Member { conn: i as u32 + 1, name: format!("p{i}"), class: *c, tx, account: None, character: None, build: Build::start(*c), inventory: Vec::new() }
            })
            .collect();
        Run::new(1, members, seed, LevelChoice::Dungeon { boss: Some(boss) })
    }

    #[test]
    fn players_carry_their_sheet() {
        use crate::defs::companions::{wolf_attr_sources, WOLF_WEIGHT};
        use crate::sheet::{boss_stats, enemy_stats, hero_sheet};
        let mut run = test_run(&[ClassId::Barbarian], BossId::Lich);
        crate::run::levels::boss::start(&mut run);
        assert!(run.monsters.iter().any(|m| m.is_boss), "the boss's stat block is checked");
        let want = hero_sheet(ClassId::Barbarian, &Build::start(ClassId::Barbarian)).unwrap();
        let s = &run.players[0].sheet;
        assert_eq!(s.max_hp, want.max_hp);
        assert_eq!(s.speed, want.speed);
        assert_eq!(s.primary, want.primary);
        assert_eq!(run.players[0].max_hp, want.max_hp);
        assert!(!run.monsters.is_empty());
        for m in &run.monsters {
            let block = match m.etype {
                Some(t) => enemy_stats(t),
                None => {
                    assert!(m.is_boss);
                    boss_stats(BossId::Lich)
                }
            };
            assert_eq!(m.weight, block.weight, "{:?}", m.kind);
            assert_eq!(m.attrs, block.attrs, "{:?}", m.kind);
        }
        let mut run = test_run(&[ClassId::ElvenRanger], BossId::Lich);
        let id = wolf::spawn_wolf(&mut run, 0);
        let w = run.monsters.iter().find(|m| m.id == id).unwrap();
        assert_eq!(w.weight, WOLF_WEIGHT);
        assert_eq!(w.attrs, wolf_attr_sources().total());
    }

    #[test]
    fn a_resisted_hit_is_shown_as_immune_and_over_100_percent_is_capped() {
        use crate::defs::damage::Resistances;
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        run.monsters.retain(|m| m.is_boss);
        let at = run.players[0].pos() + Vec2::new(30.0, 0.0);
        let id = run.spawn_enemy(EnemyType::SkeletonWarrior, at, None);
        let mi = run.monster_idx(id).unwrap();
        let hp = run.monsters[mi].hp;
        run.events.clear();
        run.hurt_monster(mi, Damage::new(10.0, DamageSplit::pure(DamageType::Poison)), false, Some(0));
        assert_eq!(run.monsters[mi].hp, hp, "undead resist poison fully");
        assert!(run.events.iter().any(|(e, _)| matches!(e, Ev::Dmg { imm: true, .. })));
        // Above 100 %: capped, so still immune and no heal.
        run.monsters[mi].hp = hp - 20.0;
        run.monsters[mi].res = Resistances::of(&[(DamageType::Poison, 1.5)]);
        run.events.clear();
        run.hurt_monster(mi, Damage::new(10.0, DamageSplit::pure(DamageType::Poison)), false, Some(0));
        assert_eq!(run.monsters[mi].hp, hp - 20.0);
        assert!(!run.events.iter().any(|(e, _)| matches!(e, Ev::Heal { .. })));
        // The number carries the main type.
        run.events.clear();
        run.hurt_monster(mi, Damage::new(10.0, DamageSplit::split(&[(DamageType::Heat, 0.7)])), false, Some(0));
        assert!(run.events.iter().any(|(e, _)| matches!(e, Ev::Dmg { ty, imm: false, .. } if *ty == DamageType::Heat as u8)));
    }

    /// FNV-1a over everything a level setup decides, so the level refactor
    /// can prove it changed nothing.
    fn fingerprint(run: &Run) -> u64 {
        let mut h: u64 = 0xcbf29ce484222325;
        let mut eat = |v: u64| {
            for b in v.to_le_bytes() {
                h ^= b as u64;
                h = h.wrapping_mul(0x100000001b3);
            }
        };
        for &t in &run.layout.map.tiles {
            eat(t as u64);
        }
        for m in &run.monsters {
            eat(m.id as u64);
            eat(m.kind as u64);
            eat(m.pos.x.to_bits() as u64);
            eat(m.pos.y.to_bits() as u64);
            eat(m.hp.to_bits() as u64);
            eat(m.is_boss as u64);
            eat((m.dormant || m.hiding) as u64);
        }
        // Chests only: barrels and torches are spawned last (after every other
        // id) and left out, so the rest of the setup is compared with the old values.
        let is_late = |o: &objects::WorldObject| matches!(o.kind, EntityKind::Barrel | EntityKind::Torch | EntityKind::Crystal);
        let barrels = run.objects.iter().filter(|o| is_late(o)).count() as u32;
        for o in run.objects.iter().filter(|o| !is_late(o)) {
            eat(o.id as u64);
            eat(o.pos.x.to_bits() as u64);
        }
        for p in &run.players {
            eat(p.id as u64);
            eat(p.mv.x.to_bits() as u64);
            eat(p.mv.y.to_bits() as u64);
            eat(p.hp.to_bits() as u64);
        }
        eat((run.next_id - barrels) as u64);
        h
    }

    fn random_boss_run(seed: u64) -> Run {
        let (tx, _rx) = unbounded_channel();
        std::mem::forget(_rx);
        let members = vec![Member { conn: 1, name: "p0".into(), class: ClassId::Paladin, tx, account: None, character: None, build: Build::start(ClassId::Paladin), inventory: Vec::new() }];
        Run::new(1, members, seed, LevelChoice::Dungeon { boss: None })
    }

    #[test]
    fn enemy_hp_ignores_party_size() {
        let four = [ClassId::Wizard, ClassId::Paladin, ClassId::Barbarian, ClassId::ElvenRanger];
        for b in BossId::ALL {
            let mut run = test_run(&four, b);
            crate::run::levels::boss::start(&mut run);
            let boss = run.monsters.iter().find(|m| m.is_boss).unwrap();
            assert_eq!(boss.max_hp, crate::defs::bosses::def(b).hp, "{b:?} with four heroes");
            for m in run.monsters.iter().filter(|m| !m.is_boss) {
                if let Some(t) = m.etype {
                    assert_eq!(m.max_hp, crate::defs::enemies::def(t).hp, "{t:?} with four heroes");
                }
            }
        }
    }

    #[test]
    fn player_info_carries_the_worn_weapons() {
        let run = test_run_with(&[(ClassId::Paladin, build_with(ClassId::Paladin, EquipSlot::Melee, ItemId::WarHammer)), (ClassId::ElvenRanger, Build::start(ClassId::ElvenRanger))], BossId::Lich);
        let ServerMsg::RunStarted(info) = run.start_info(&run.players[0]) else { panic!() };
        assert_eq!((info.players[0].melee, info.players[0].ranged), (ItemId::WarHammer, None));
        assert_eq!((info.players[1].melee, info.players[1].ranged), (ItemId::Rapier, Some(ItemId::ElvenBow)));
    }

    #[test]
    fn start_info_carries_the_wall_tops() {
        let run = test_run(&[ClassId::Wizard], BossId::Lich);
        let ServerMsg::RunStarted(info) = run.start_info(&run.players[0]) else { panic!() };
        assert_eq!(info.wall_top, run.layout.map.wall_top);
        assert_eq!(info.wall_top.len(), info.tiles.len());
    }

    #[test]
    fn start_info_carries_the_stone_kinds() {
        let run = test_run(&[ClassId::Wizard], BossId::Lich);
        let ServerMsg::RunStarted(info) = run.start_info(&run.players[0]) else { panic!() };
        assert_eq!(info.stone.len(), info.tiles.len());
        assert_eq!(info.stone, run.layout.stone);
        let (members, seed) = (vec![], 7);
        let wood = Run::new(1, members, seed, LevelChoice::Woodland {});
        assert!(wood.layout.stone.is_empty(), "a woodland has no stonework");
        assert!(wood.layout.woodland.is_some());
    }

    #[test]
    fn start_info_sends_the_cove() {
        let run = test_run(&[ClassId::Wizard], BossId::Lich);
        let ServerMsg::RunStarted(info) = run.start_info(&run.players[0]) else { panic!() };
        let c = run.layout.cove.expect("a dungeon has a cove");
        let got = info.cove.expect("the cove is sent");
        assert_eq!((got.x, got.y, got.w, got.h), (c.rect.x, c.rect.y, c.rect.w, c.rect.h));
        assert_eq!((got.tree_x, got.tree_y, got.seed), (c.tree.0, c.tree.1, c.seed));
        assert_eq!(run.layout.map.get(got.tree_x, got.tree_y), crate::dungeon::Tile::Trunk as u8);
    }

    #[test]
    fn start_and_end_messages_name_the_level_and_boss() {
        let run = test_run(&[ClassId::Wizard], BossId::Lich);
        let ServerMsg::RunStarted(info) = run.start_info(&run.players[0]) else { panic!() };
        assert_eq!(info.level, LevelId::Dungeon);
        let ServerMsg::RunEnded { level, boss, .. } = run.end_msg(true) else { panic!() };
        assert_eq!((level, boss), (LevelId::Dungeon, Some(BossId::Lich)));
    }

    #[test]
    fn level_setup_is_unchanged() {
        let got: Vec<u64> = (0..6).map(|s| fingerprint(&random_boss_run(s))).collect();
        // The original values: barrels are left out of the fingerprint, so
        // this proves the rest of the setup is unchanged by them.
        // 2026-11-21, crystals (#380): in rock the server drops a torch of a sunlit room instead of keeping it unlit, and the cove's animal spots keep 16 px clear of every torch in `layout.torches`. Dragon dungeons are all rock and demon dungeons partly, so their cove animals stand elsewhere (seeds 0, 3 and 5; ids unchanged). Proved before re-recording: with the drop switched off, the old values come back. Re-recorded once, on purpose.
        // 2026-11-23, torch caves (#391): in rock a region is a crystal cave or a torch cave, and unlit rock torches stay; the cove's animal spots keep clear of every torch, so the wild animals in the hash stand elsewhere (seeds 0, 3 and 5, the demon's and dragon's dungeons). Proved before re-recording: with ROCK_TORCH_SHARE 0 and unlit rock torches dropped, the old values come back. Re-recorded once, on purpose.
        // 2026-11-27, the coin for fire or ice (#442): a random demon dungeon draws one more number from the run's rng, so seeds 0, 3, 4 and 5 differ. Re-recorded once, on purpose.
        // 2026-11-28, rand 0.10 (#445): `random_range` and `random_bool` map random numbers differently than `gen_range` and `gen_bool` did, so every seeded dungeon differs. The game's rules are unchanged. Re-recorded once, on purpose (the same applies to the three pinned fights, the dragon's flight and the boss simulations below).
        // 2026-11-28, wider shallows (#448): water pools have two rings of shallows and grow to 11x9, and the ogre stands on floor, so seed 4 (a water dungeon) differs, old 8850039180668434083, new 1948873238254605753. Re-recorded again, on purpose:
        // 2026-11-28, deep cores (#448): a tile is deep where everything within two tiles is pool (before, the whole 5x5 square: almost no pool had deep water), so seed 4 differs again, 1948873238254605753 to 12159987013742696874.
        // 2026-11-29, the party starts the hall (#162): the boss and its servants no longer exist at setup; they appear when the whole party is inside. So every seed's hash loses the boss row (and the lich's disciples) and the ids of everything set up after the boss shift (haunts' Ghosts, the cove's animals, the knight). Proof: `canon` (map tiles, monsters sorted without ids, objects sorted, players, the next rng value) of main without the boss and its extras equals the branch's for seeds 0 to 5: the same layouts, the same monsters at the same places, no random draw moved (neither `spawn` nor `spawn_extras` draws). Re-recorded once, on purpose.
        // 2026-11-30, no animals in the cove (#471): every dungeon loses its 15 wild animals (spawned last, after the knight). Proof: main's fingerprint with the wild monsters left out of the hash and of `next_id` gives exactly the new values. Re-recorded once, on purpose.
        // 2026-12-01, the dragon's size 2.5 and 2.0, its hall 38 x 28 (#377): seed 4 is the only dragon seed and since the coin for red or white it rolls the white dragon; its hall is larger (38 x 28, chasm gaps and barrel ring from its body), so the layout differs (old 15828312091625905317). The other five seeds did not move. Re-recorded once, on purpose.
        assert_eq!(got, vec![5182400877524254442, 11711576181257511735, 2035973190178890477, 15534340971555733635, 6258444382553642594, 15598502870103204796]);
        assert_ne!(got[0], got[1]);
        // 2026-10-21, plan 3a: checked again, unchanged.
        // 2026-11-01, the Ghost (#169): seeds 1 and 2 (lich dungeons) changed, the others did not; the lich's
        // dungeon now spawns Ghosts at its haunts (extra monsters, so extra ids and rows in the hash). The map
        // tiles are unchanged (`haunts_leave_the_map_unchanged`).
        // 2026-11-01, the Shade (#170): seeds 4 and 5 (demon dungeons) changed, the others did not, for the same reason.
        // 2026-11-02, the cove (#202): every dungeon has a dedicated 26×20 cove room, so the other rooms, the maps and everything placed in them changed for every seed. Re-recorded once, on purpose.
        // 2026-11-05, the start room's knight (#149): every dungeon has a Neutral knight, an extra monster (and the ids of everything spawned after the monsters shift by one). Re-recorded once, on purpose.
        // 2026-11-06, the cove's animals (#227): every dungeon spawns 15 wild animals (boar, stag, three deer, ten bunnies) after the knight, so every seed gains 15 monsters and the ids after them shift. Proved before re-recording: with the wild monsters (and their 15 ids) left out of the hash, the old values come back. Re-recorded once, on purpose.
    }

    #[test]
    fn the_cove_holds_no_animals() {
        // #471: the cove is no home to wildlife (the woodland keeps its animals).
        for seed in 0..6 {
            let run = random_boss_run(seed);
            assert!(run.monsters.iter().all(|m| m.wild.is_none()), "seed {seed}");
        }
    }

    #[test]
    fn level_setup_is_unchanged_with_the_log_on() {
        let got: Vec<u64> = (0..6)
            .map(|s| {
                let mut run = random_boss_run(s);
                run.log.forced = true;
                fingerprint(&run)
            })
            .collect();
        // 2026-11-29, the party starts the hall (#162): same as in `level_setup_is_unchanged`.
        // Same re-recording as `level_setup_is_unchanged` (crystals, #380).
        // 2026-11-23, torch caves (#391): in rock a region is a crystal cave or a torch cave, and unlit rock torches stay; the cove's animal spots keep clear of every torch, so the wild animals in the hash stand elsewhere (seeds 0, 3 and 5, the demon's and dragon's dungeons). Proved before re-recording: with ROCK_TORCH_SHARE 0 and unlit rock torches dropped, the old values come back. Re-recorded once, on purpose.
        // 2026-11-27, the coin for fire or ice (#442): same as in `level_setup_is_unchanged`.
        // 2026-11-28, wider shallows and deep cores (#448): same as in `level_setup_is_unchanged`.
        // 2026-11-29, the party starts the hall (#162): same as in `level_setup_is_unchanged`.
        // 2026-11-30, no animals in the cove (#471): every dungeon loses its 15 wild animals (spawned last, after the knight). Proof: main's fingerprint with the wild monsters left out of the hash and of `next_id` gives exactly the new values. Re-recorded once, on purpose.
        assert_eq!(got, vec![5182400877524254442, 11711576181257511735, 2035973190178890477, 15534340971555733635, 6258444382553642594, 15598502870103204796]);
    }

    // Unchanged after pushes by weight and durations by save (2026-10-19); the
    // pushes by weight need a pusher above every hero weight + 4 (PUSH_STR).
    #[test]
    fn simulation_is_unchanged_after_waking_the_boss() {
        let mut got = Vec::new();
        for boss in BossId::ALL {
            let mut run = test_run(&[ClassId::Paladin, ClassId::Wizard], boss);
            let hall = run.level.boss().unwrap().arena.center_px();
            for p in &mut run.players {
                p.mv.x = hall.x;
                p.mv.y = hall.y + 40.0;
            }
            for _ in 0..300 {
                run.step();
            }
            got.push(fingerprint(&run));
        }
        // Re-recorded with barrels (2026-10-14): the boss halls now hold barrels,
        // which block movement, shots and paths and can be lit, so the fight differs.
        // 2026-10-15, vision: the second boss hall (disciples are Human, no darkvision) lies partly
        // in the dark: its six disciples no longer see the heroes there (they stay Idle instead of
        // Chase) and one orc warrior loses them too, so it wanders elsewhere. Only that hall changed.
        // 2026-10-15, effects: the lich casts its blinding curse after 4 s (an orb id and a blind hero), so its hall
        // differs; demon and dragon unchanged.
        // 2026-10-15, damage-type effects: a barrel blast (half heat) now sets a monster on fire in the lich hall; the
        // burn damage changes its hp. (Lich cause confirmed from an event trace: a barrel blast of 30, half heat, set a monster on fire at about 3.7 s.) Dragon: its heat hits set heroes on fire; the burn damage changes their hp. Demon unchanged.
        // 2026-10-19, TODO 4b: enemy and boss HP no longer scale with the party size. This run has two heroes,
        // so every boss loses a third of its HP (×1.5 → ×1) and every enemy a fifth (×1.25 → ×1): all three
        // halls differ. Part A (effect resistances) left all three values unchanged before this.
        // 2026-10-21, plan 3a (Charge 25.6, reach 22, staffs and punches in melee, overkill piercing): checked
        // again, values unchanged by plan 3a. `plan_3a_fight_is_pinned` pins a fight that does exercise it.
        // 2026-10-31, #177 (one name, one ability): monsters and bosses use shared abilities with their own
        // cooldowns, so the Demon and Lich fights (the first two values) play out differently; the Dragon's is unchanged. Re-recorded once, on purpose.
        // 2026-11-01, the Ghost (#169): the lich's value (the middle one) changed: its dungeon now has Ghosts. Demon and dragon unchanged.
        // 2026-11-01, the Shade (#170): the demon's value (the first one) changed: its dungeon now has Shades. Lich and dragon unchanged.
        // 2026-11-02, the cove (#202): every dungeon has a dedicated 26×20 cove room, so the other rooms, the maps and everything placed in them changed for every seed. Re-recorded once, on purpose.
        // 2026-11-04, the cooldown chain (#198): every ability cooldown now scales with its Attribute and effects change how fast cooldowns count down, so the Demon and Lich fights (the first two values) play out differently; the Dragon's is unchanged. Re-recorded once, on purpose.
        // 2026-11-05, the start room's knight (#149): every dungeon has a Neutral knight, an extra monster, and the chests' ids after it shift by one, so all three halls differ. Re-recorded once, on purpose.
        // 2026-11-06, the cove's animals (#227): every dungeon has 15 wild animals, extra monsters in the hash and in the next id, so all three halls differ. Proved before re-recording: with the wild monsters left out of the hash, the old values come back. Re-recorded once, on purpose.
        // 2026-11-20, the demon's new fight (#379): its kit and script changed (tail, Fireball, breath, flight, a random pick), so the demon's value (the first) differs; lich and dragon unchanged. Re-recorded once, on purpose.
        // 2026-11-21, crystals (#380): the demon's (first) and dragon's (third) values differ. Those dungeons are rock or part rock, where the server drops a torch of a sunlit room instead of keeping it unlit; the cove's animal spots keep 16 px clear of every torch in `layout.torches`, so the wild animals (in the hash) stand elsewhere. Proved before re-recording: with the drop switched off, the old values come back. The lich's is unchanged. Re-recorded once, on purpose.
        // 2026-11-23, torch caves (#391): the demon's (first) and dragon's (third) values differ, for the reason in `level_setup_is_unchanged` (the cove's animals stand elsewhere). Proved before re-recording: with ROCK_TORCH_SHARE 0 and unlit rock torches dropped, the old values come back. The lich's is unchanged. Re-recorded once, on purpose.
        // 2026-11-24, facing vision (#341): creatures see in a cone on their head's direction and turn at limited speeds, so all three fights play out differently. Re-recorded once, on purpose.
        // 2026-11-27, the ice demon (#442): a fourth value (BossId::ALL has four); it moves again when its own kit comes.
        // 2026-11-27, the demon's second blow (#442): the scimitar (Cleave) joins the demon's kit and script, so the fire demon's (first) and, sharing its kit until its own comes, the ice demon's (fourth) values differ. Lich and dragon unchanged. Re-recorded once, on purpose.
        // 2026-11-27, the ice kit (#442): the ice demon has its own cold abilities, claws, scimitar and script roles, so only its (fourth) value differs. Re-recorded once, on purpose.
        // 2026-11-28, wider shallows (#448): the lich's (second) and dragon's (third) dungeons are water dungeons whose pools changed (old 9158270328425899040, 10680021631323931416). Re-recorded once, on purpose.
        // 2026-11-28, deep cores (#448): the pools now keep a deep core; the lich's (second) and dragon's (third) values moved again (2516629471373438529 to 16255856733048739777, 16950142130191230015 to 12978903233366606015). Re-recorded once, on purpose.
        // 2026-11-29, the party starts the hall (#162): the boss and its servants appear when the whole party is inside (here at tick 1, both heroes stand in the hall) and every entity id shifts. Proof: on main and on the branch, `canon` (map, monsters sorted without ids, objects, players, the next rng value) was equal on every one of the 300 steps for the fire demon (first), the dragon (third) and the ice demon (fourth): only ids and the boss's place in `run.monsters` changed. The lich's (second) differs for one reason: at its start one disciple moves 8 px from (1040, 2032) to (1048, 2024), onto free ground (its ring spot straddled the wall column x = 64, a blocking tile under its box, and `appear` moves every servant to the nearest free spot), and the fight follows from there. Re-recorded once, on purpose.
        // 2026-11-30, sunken chests (#459): the lich's (second) and dragon's (third) water dungeons now hold chests under water (old 7693247694990785212, 9994089297518625044). Proved before re-recording: with SUNKEN_CHEST_CHANCE 0 the old values come back. Re-recorded once, on purpose.
        // 2026-11-30, no animals in the cove (#471): the 15 wild animals no longer exist, so they leave the hash and no longer act (or draw from the run's rng) during the 300 steps. The setup without them is unchanged (proof in `level_setup_is_unchanged`). Re-recorded once, on purpose.
        // 2026-12-01, the coin for red or white, the red dragon's weakness to cold (#377): `BossId::ALL` has a fifth boss, the white dragon (fifth value, new); the first four values did not move.
        // 2026-12-01, the dragon's size 2.5 and 2.0, its hall 38 x 28, take-off and landing 0.8 s (#377): the red dragon's (third) and the white dragon's (fifth) values moved (old 10532322631182469412 and 14708400257971322676): both dragons' bodies, reaches and halls changed. The lich's and the demons' values did not move.
        // 2026-12-01, chasms the body can pass (#377): the boss hall keeps a chasm only if every floor tile still lies within the body's radius plus two tiles of a spot the body can walk to, so the dragons' halls keep other chasms. Red (third) 6538936993915804851 -> 15321234834353029747, white (fifth) 17596181869663008094 -> 11128773171923557918.
        // 2026-12-01, the white dragon's own kit (#377): only the white dragon's (fifth) value moved, 11128773171923557918 -> 17779442033033136360 (frost breath, ball, cold claws and bite instead of the red kit). The other four did not move.
        assert_eq!(got, vec![1377094847473207638, 12209484155273070546, 15321234834353029747, 3737999164574305236, 17779442033033136360]);
    }

    #[test]
    fn simulation_is_unchanged_after_waking_the_boss_with_the_log_on() {
        let mut got = Vec::new();
        for boss in BossId::ALL {
            let mut run = test_run(&[ClassId::Paladin, ClassId::Wizard], boss);
            run.log.forced = true;
            let hall = run.level.boss().unwrap().arena.center_px();
            for p in &mut run.players {
                p.mv.x = hall.x;
                p.mv.y = hall.y + 40.0;
            }
            for _ in 0..300 {
                run.step();
            }
            got.push(fingerprint(&run));
        }
        // Same re-recording as in the test without the log (crystals, #380).
        // 2026-11-23, torch caves (#391): the demon's (first) and dragon's (third) values differ, for the reason in `level_setup_is_unchanged` (the cove's animals stand elsewhere). Proved before re-recording: with ROCK_TORCH_SHARE 0 and unlit rock torches dropped, the old values come back. The lich's is unchanged. Re-recorded once, on purpose.
        // Same re-recording as in the test without the log (facing vision, #341).
        // 2026-11-27, the ice demon (#442): a fourth value, as in the test without the log.
        // 2026-11-27, the demon's second blow (#442): the same re-recording as in the test without the log.
        // 2026-11-27, the ice kit (#442): only the ice demon's (fourth) value differs (its own abilities, weapons and script roles); the same re-recording as in the test without the log.
        // 2026-11-28, wider shallows (#448): the lich's (second) and dragon's (third) dungeons are water dungeons whose pools changed (old 9158270328425899040, 10680021631323931416). Re-recorded once, on purpose.
        // 2026-11-28, deep cores (#448): the pools now keep a deep core; the lich's (second) and dragon's (third) values moved again (2516629471373438529 to 16255856733048739777, 16950142130191230015 to 12978903233366606015). Re-recorded once, on purpose.
        // 2026-11-29, the party starts the hall (#162): same re-recording as in the test without the log.
        // 2026-11-30, sunken chests (#459): same re-recording as in the test without the log.
        // 2026-11-30, no animals in the cove (#471): the 15 wild animals no longer exist, so they leave the hash and no longer act (or draw from the run's rng) during the 300 steps. The setup without them is unchanged (proof in `level_setup_is_unchanged`). Re-recorded once, on purpose.
        // 2026-12-01, the coin for red or white, the red dragon's weakness to cold (#377): the fifth value (white dragon) is new, as in the test without the log.
        // 2026-12-01, the dragon's size 2.5 and 2.0, its hall 38 x 28, take-off and landing 0.8 s (#377): same re-recording as in the test without the log.
        // 2026-12-01, chasms the body can pass (#377): same re-recording as in the test without the log.
        // 2026-12-01, the white dragon's own kit (#377): same re-recording as in the test without the log (fifth value only).
        assert_eq!(got, vec![1377094847473207638, 12209484155273070546, 15321234834353029747, 3737999164574305236, 17779442033033136360]);
    }

    /// The dragon's behaviour over a whole flight (#379): with today's timings the first flight starts at 10 s
    /// and lands at 15.1 s (0.8 s take-off, 3.5 s in the air, 0.8 s landing), and the second interval is under way at 18.3 s. The heroes are kept alive so the
    /// fight lasts. The hash runs over every step (the run's fingerprint, the boss's anim and airborne flag),
    /// so a shift of a few ticks shows even when the end state is the same.
    #[test]
    fn dragon_flight_is_pinned() {
        let mut got = Vec::new();
        for log in [false, true] {
            let mut run = test_run(&[ClassId::Paladin, ClassId::Wizard], BossId::RedDragon);
            run.log.forced = log;
            let hall = run.level.boss().unwrap().arena.center_px();
            for p in &mut run.players {
                p.mv.x = hall.x;
                p.mv.y = hall.y + 40.0;
            }
            let (mut saw_air, mut saw_land) = (false, false);
            let mut h: u64 = 0xcbf29ce484222325;
            for _ in 0..1100 {
                for p in &mut run.players {
                    p.hp = p.max_hp;
                }
                run.step();
                let boss = run.monsters.iter().find(|m| m.is_boss).expect("the boss");
                saw_air |= boss.airborne;
                saw_land |= boss.anim == Anim::Land;
                for v in [fingerprint(&run), boss.anim as u64, boss.airborne as u64] {
                    for b in v.to_le_bytes() {
                        h ^= b as u64;
                        h = h.wrapping_mul(0x100000001b3);
                    }
                }
            }
            let boss = run.monsters.iter().find(|m| m.is_boss).expect("the boss");
            assert!(saw_air && saw_land, "a whole flight is inside the pin");
            assert!(!boss.airborne, "it ends on the ground");
            got.push(h);
        }
        // 2026-11-21, crystals (#380): dragon dungeons are all rock, where the server drops a torch of a sunlit room; the cove's animals (in the fingerprint) stand elsewhere. The flight is unchanged (the asserts above). Proved before re-recording: with the drop switched off, the old value comes back. Re-recorded once, on purpose.
        // 2026-11-23, torch caves (#391): dragon dungeons are all rock; the cove's animals (in the fingerprint) stand elsewhere, the flight is unchanged. Proved before re-recording: with ROCK_TORCH_SHARE 0 and unlit rock torches dropped, the old value comes back. Re-recorded once, on purpose.
        // 2026-11-24, facing vision (#341): the dragon sees in a cone, turns its head and body at limited speeds and gates its attacks by facing, so the flight's hash differs. The flight itself still happens (the asserts above). Re-recorded once, on purpose.
        // 2026-11-28, wider shallows (#448): the dragon's dungeon has bigger pools; the flight is unchanged (the asserts above). Old 8766253933822080779. Re-recorded once, on purpose.
        // 2026-11-28, deep cores (#448): the pools keep a deep core; the flight is unchanged. 2061272295453902320 to 8668000233150697117. Re-recorded once, on purpose.
        // 2026-11-29, the party starts the hall (#162): the boss and its servants appear when the whole party is inside (here at tick 1, both heroes stand in the hall) and the entity ids shift. Proof: on main and on the branch, `canon` (map, monsters sorted without ids, objects, players, the next rng value) was equal on every one of the 1100 steps, so only ids and the boss's later spawn (and its place in `run.monsters`) changed. The flight is unchanged (the asserts above). Re-recorded once, on purpose.
        // 2026-11-30, sunken chests (#459): the dragon's water dungeon holds a chest under water; the flight is unchanged. Proved before re-recording: with SUNKEN_CHEST_CHANCE 0 the old value comes back (old 17407654229986555964). Re-recorded once, on purpose.
        // 2026-11-30, no animals in the cove (#471): the cove's 15 animals (in the fingerprint, acting during the flight) are gone; the flight is unchanged (the asserts above). Re-recorded once, on purpose.
        // 2026-12-01, the dragon's size 2.5 and 2.0, its hall 38 x 28, take-off and landing 0.8 s (#377): the dragon's body, reaches, hall, flight times changed; the flight still happens (the asserts above). Old 9850339629638733737. Re-recorded once, on purpose.
        // 2026-12-01, chasms the body can pass (#377): the hall keeps a chasm only where the body can still get near every floor tile, so its chasms changed; the flight still happens (the asserts above). 8359692978978193235 -> 16104343382313107034.
        // 2026-12-01, hover and walk-in distances follow the body (#377): the flight still happens (the asserts above). 16104343382313107034 -> 16104441878409803940.
        assert_eq!(got, [16104441878409803940, 16104441878409803940]); // log off, log on: the same value
    }

    /// A short fight over `run.step()`: hero 0 aims east, holding its primary if `fire`, at enemies
    /// of type `t` placed `dists` px east of it with `hps`; the run after 2 s.
    fn fight(class: ClassId, t: crate::defs::enemies::EnemyType, dists: &[f64], hps: &[f64], fire: bool) -> Run {
        fight_with_log(class, t, dists, hps, fire, false)
    }

    /// Where `fight`'s ids start: above every id the dungeon setup takes.
    const FIGHT_IDS: u32 = 10_000;

    /// `fight`, with the rules log forced on or not.
    fn fight_with_log(class: ClassId, t: crate::defs::enemies::EnemyType, dists: &[f64], hps: &[f64], fire: bool, log: bool) -> Run {
        let mut run = test_run(&[class], BossId::FireDemon);
        run.log.forced = log;
        run.monsters.retain(|m| m.is_boss);
        // The fight's ids from a fixed base, so the haunts removed above (how many, #199) leave no trace in the hash.
        assert!(run.next_id <= FIGHT_IDS, "the setup's ids stay below the fight's");
        run.next_id = FIGHT_IDS;
        let p = run.players[0].pos();
        for (&d, &hp) in dists.iter().zip(hps) {
            let id = run.spawn_enemy(t, p + Vec2::new(d, 0.0), None);
            let mi = run.monster_idx(id).unwrap();
            run.monsters[mi].hp = hp;
            // The enemies face the hero (west), as the fights were written before creatures had a facing (#341).
            run.monsters[mi].aim = std::f64::consts::PI;
            run.monsters[mi].ai.home_aim = std::f64::consts::PI;
        }
        for i in 0..120u16 {
            let seq = run.players[0].ack + 1;
            let primary = fire.then_some(i + 1);
            run.players[0].inputs.push_back(InputMsg { seq, aim: 0.0, aim_dist: 60.0, primary, ..Default::default() });
            run.step();
        }
        run
    }

    // 2026-11-01, the Shade (#170): re-recorded because these fights run in a demon dungeon, whose Shades take monster ids
    // before the fight's enemies are spawned, so every id in the hash shifted; the outcomes (the asserts above) are the same.
    // 2026-11-02, the cove (#202): every dungeon has a dedicated 26×20 cove room, so the other rooms, the maps and everything placed in them changed for every seed. Re-recorded once, on purpose. (Same cause: the demon dungeon's map changed; the asserts on the outcomes are unchanged.)
    // 2026-10-21: pins plan 3a's behaviour in a real fight: a ranger's bolts piercing a line of goblins
    // on overkill, a Wizard's staff on an orc in melee, a goblin archer punching a hero beside it.
    // 2026-11-04, the cooldown chain (#198): cooldowns scale with Attributes, so the ranger and wizard fights (the first two values) differ; the paladin's is unchanged. Re-recorded once, on purpose.
    // 2026-11-04, haunts out of the hash (#199): `fight` numbers its enemies from `FIGHT_IDS`, so the haunt tuning no longer moves these values. Re-recorded once, on purpose; the outcomes are unchanged.
    // 2026-11-07, dodging and keeping distance (#220): the ranger's and the paladin's fights changed on purpose (goblin archers dodge and no longer back away); the wizard's is unchanged.
    // 2026-11-19, hit circles from the models (#356): the Orc Warrior's circle is 4 px (was 6), and its melee range with it (24, was 26), so the wizard's fight (the second value) differs; the other two are unchanged. Re-recorded once, on purpose.
    #[test]
    fn plan_3a_fight_is_pinned() {
        use crate::defs::enemies::EnemyType as E;
        let enemies = |run: &Run| run.monsters.iter().filter(|m| !m.is_boss).map(|m| (m.alive, m.hp)).collect::<Vec<_>>();
        let ranger = fight(ClassId::ElvenRanger, E::GoblinArcher, &[40.0, 50.0, 60.0], &[5.0, 5.0, 24.0], true);
        let wizard = fight(ClassId::Wizard, E::OrcWarrior, &[12.0], &[60.0], true);
        let paladin = fight(ClassId::Paladin, E::GoblinArcher, &[12.0], &[24.0], false);
        // 2026-11-07, dodging (#220): goblin archers (INT 10) step aside from shots they see coming, so the third goblin survives hurt.
        // 2026-11-27, one hit cylinder per creature (#323): the goblin archers' hit radius is 6 (was 4), so the third no longer steps clear in time and all three fall.
        assert!(enemies(&ranger).is_empty(), "all three goblins fall");
        assert!(matches!(enemies(&wizard)[..], [(true, hp)] if hp < 60.0) && wizard.projectiles.is_empty(), "the staff, not missiles");
        assert!(paladin.players[0].hp < paladin.players[0].max_hp, "the archer punches");
        let got = [fingerprint(&ranger), fingerprint(&wizard), fingerprint(&paladin)];
        // 2026-11-21, crystals (#380): `fight` runs in a demon dungeon, partly rock, where the server drops a torch of a sunlit room; the cove's animal spots keep clear of torches, so the wild animals in the hash stand elsewhere. The fights themselves are unchanged (the asserts above). Proved before re-recording: with the drop switched off, the old values come back. Re-recorded once, on purpose.
        // 2026-11-23, torch caves (#391): `fight` runs in a demon dungeon, partly rock; the cove's animals in the hash stand elsewhere, the fights themselves are unchanged (the asserts above). Proved before re-recording: with ROCK_TORCH_SHARE 0 and unlit rock torches dropped, the old values come back. Re-recorded once, on purpose.
        // 2026-11-24, facing vision (#341): values unchanged. `fight` now turns its enemies to face the hero (they would otherwise face east, away from it and unable to see it); with that the fights play out as before.
        // 2026-11-27, one hit cylinder per creature (#323): the ranger's fight (the first value) differs, the goblin archers' hit radius being 6 (was 4) so all three fall; the wizard's and the paladin's are unchanged. Re-recorded once, on purpose.
        // 2026-11-29, the party starts the hall (#162): the boss and its servants no longer exist at setup (`fight` keeps no boss now: `retain(|m| m.is_boss)` leaves nothing), so the hash loses the dormant demon's row and the ids of everything set up after the boss shift. The outcomes (the asserts above) hold. Proof: the setup without the boss rows is equal for seeds 0 to 5 (same layouts, monsters, objects and rng state). Re-recorded once, on purpose.
        assert_eq!(got, [2557593321344493515, 11721522012645557496, 10994744409953950639]);
    }

    #[test]
    fn plan_3a_fight_is_pinned_with_the_log_on() {
        use crate::defs::enemies::EnemyType as E;
        let ranger = fight_with_log(ClassId::ElvenRanger, E::GoblinArcher, &[40.0, 50.0, 60.0], &[5.0, 5.0, 24.0], true, true);
        let wizard = fight_with_log(ClassId::Wizard, E::OrcWarrior, &[12.0], &[60.0], true, true);
        let paladin = fight_with_log(ClassId::Paladin, E::GoblinArcher, &[12.0], &[24.0], false, true);
        let got = [fingerprint(&ranger), fingerprint(&wizard), fingerprint(&paladin)];
        // Same re-recording as in the test without the log (crystals, #380).
        // 2026-11-23, torch caves (#391): `fight` runs in a demon dungeon, partly rock; the cove's animals in the hash stand elsewhere, the fights themselves are unchanged (the asserts above). Proved before re-recording: with ROCK_TORCH_SHARE 0 and unlit rock torches dropped, the old values come back. Re-recorded once, on purpose.
        // 2026-11-27, one hit cylinder per creature (#323): the ranger's fight (the first value) differs, the goblin archers' hit radius being 6 (was 4) so all three fall; the wizard's and the paladin's are unchanged. Re-recorded once, on purpose.
        // 2026-11-29, the party starts the hall (#162): same re-recording as in the test without the log.
        assert_eq!(got, [2557593321344493515, 11721522012645557496, 10994744409953950639]);
    }

    #[test]
    fn awards_go_to_characters_in_both_kinds_of_run() {
        for debug in [false, true] {
            let mut run = test_run(&[ClassId::Wizard, ClassId::Paladin], BossId::FireDemon);
            run.debug = debug;
            run.players[0].character = Some(5);
            run.players[0].xp = 40;
            run.players[0].coins = 12;
            run.players[1].xp = 10; // no character
            assert_eq!(run.awards(), vec![Award { character: 5, xp: 40, coins: 12, items: None }]);
            assert_eq!(run.record(Some(true)).debug, debug);
        }
    }

    #[test]
    fn debug_messages_do_nothing_in_a_normal_run() {
        let mut run = test_run(&[ClassId::Wizard], BossId::FireDemon);
        assert!(!run.debug);
        run.handle(RunCmd::Msg { conn: 1, msg: ClientMsg::DebugDarkvision { ratio: 1.0 } });
        run.handle(RunCmd::Msg { conn: 1, msg: ClientMsg::DebugEffect { kind: 0 } });
        run.handle(RunCmd::Msg { conn: 1, msg: ClientMsg::DebugImmortal { on: false } });
        run.set_debug(0, true);
        assert!(run.players[0].darkvision.is_none());
        assert!(run.players[0].effects.list().is_empty());
        assert!(!run.players[0].debug && !run.players[0].immortal());
        assert!(!run.record(Some(true)).debug);
        let ServerMsg::RunStarted(info) = run.start_info(&run.players[0]) else { panic!() };
        assert!(!info.debug);
    }

    #[test]
    fn a_debug_run_puts_every_hero_in_debug_mode_and_still_banks() {
        let mut run = test_run(&[ClassId::Wizard, ClassId::Paladin], BossId::FireDemon);
        run.debug = true;
        for pi in 0..2 {
            run.players[pi].character = Some(pi as i32 + 1);
            run.players[pi].xp = 10;
            run.players[pi].coins = 3;
            run.set_debug(pi, true);
        }
        assert!(run.players.iter().all(|p| p.debug && p.immortal()));
        assert_eq!(run.awards().len(), 2);
        assert!(run.record(Some(true)).debug);
        let ServerMsg::RunStarted(info) = run.start_info(&run.players[0]) else { panic!() };
        assert!(info.debug);
    }

    #[test]
    fn the_record_has_the_outcome_and_every_player() {
        let mut run = test_run(&[ClassId::Wizard, ClassId::Paladin], BossId::Lich);
        run.players[0].account = Some(3);
        run.players[0].character = Some(5);
        run.players[0].kills = 9;
        run.players[1].alive = false;
        run.time = 75.5;
        assert!(run.record(Some(false)).players[1].died());
        run.handle(RunCmd::Leave { conn: 1 });
        assert!(run.record(None).players[0].left && !run.record(None).players[0].died(), "leaving is not dying");
        run.players[0].alive = true;
        run.players[0].left = false;
        let r = run.record(Some(false));
        assert_eq!((r.level, r.boss, r.outcome, r.duration_s, r.debug), (LevelId::Dungeon, Some(BossId::Lich), Outcome::Defeat, 75.5, false));
        assert_eq!(r.players.len(), 2);
        assert_eq!((r.players[0].account, r.players[0].character, r.players[0].kills), (Some(3), Some(5), 9));
        assert!(r.players[0].survived && !r.players[1].survived);
        assert_eq!(run.record(Some(true)).outcome, Outcome::Victory);
        assert_eq!(run.record(None).outcome, Outcome::Abandoned, "everyone left");
    }

    /// Moves player 0 onto `pos` and steps once.
    fn stand_at(run: &mut Run, pos: Vec2) {
        run.players[0].mv.x = pos.x;
        run.players[0].mv.y = pos.y;
        run.step();
    }

    /// Player `pi` presses E for one step.
    fn press_e(run: &mut Run, pi: usize) {
        let seq = run.players[pi].ack + 1;
        run.players[pi].inputs.push_back(InputMsg { seq, act: true, ..Default::default() });
        run.step();
    }

    fn chest_open(run: &Run, id: u32) -> bool {
        matches!(run.objects.iter().find(|o| o.id == id).unwrap().state, objects::ObjState::Chest { opened: Some(_) })
    }

    #[test]
    fn e_opens_a_closed_chest_and_pays_everyone() {
        let mut run = test_run(&[ClassId::Wizard, ClassId::Paladin], BossId::FireDemon);
        run.monsters.clear(); // keep the test about the chest
        let at = run.players[0].pos();
        let gap = crate::defs::objects::USE_REACH - 1.0;
        let pos = at + Vec2::new(crate::defs::classes::PLAYER_RADIUS + crate::defs::objects::CHEST_RADIUS + gap, 0.0);
        let id = run.spawn_object(EntityKind::Chest, pos, objects::ObjState::Chest { opened: None });
        run.events.clear();
        press_e(&mut run, 0);
        assert!(chest_open(&run, id));
        let coins = run.players[0].coins;
        assert!(progression::CHEST_COINS.contains(&coins));
        assert_eq!(run.players[1].coins, coins, "the whole party gets the coins");
        assert!(run.events.iter().any(|(e, _)| matches!(e, Ev::Coins { .. })));
        let msgs: Vec<_> = run.events.iter().filter_map(|(e, to)| match e { Ev::Notice { text } if !text.starts_with("+ ") => Some((text.clone(), *to)), _ => None }).collect();
        assert_eq!(msgs.len(), 1, "one party notice (item finds are each hero's own)");
        assert!(msgs[0].0.starts_with(&run.players[0].name) && msgs[0].0.contains("found a chest") && msgs[0].1.is_none(), "{msgs:?}");
        press_e(&mut run, 0);
        assert_eq!(run.players[0].coins, coins, "a chest pays only once");
    }

    #[test]
    fn walking_into_a_chest_no_longer_opens_it() {
        let mut run = test_run(&[ClassId::Wizard, ClassId::Paladin], BossId::FireDemon);
        run.monsters.clear();
        let pos = run.layout.player_spawns[0] + Vec2::new(40.0, 0.0);
        let id = run.spawn_object(EntityKind::Chest, pos, objects::ObjState::Chest { opened: None });
        for _ in 0..(1.0 / DT) as usize {
            stand_at(&mut run, pos);
        }
        assert!(!chest_open(&run, id));
        assert_eq!(run.players[0].coins, 0);
    }

    #[test]
    fn every_object_resists_poison_fully() {
        let p = crate::defs::objects::profile(EntityKind::Chest);
        assert_eq!(p.res.get(DamageType::Poison), 1.0);
        assert_eq!(p.res.get(DamageType::Physical), 0.5);
    }

    #[test]
    fn a_mimic_is_hiding_not_dormant_and_the_boss_is_neither_and_comes_only_at_the_start() {
        let mut run = (1..200)
            .map(|seed| test_run_seed(&[ClassId::Paladin], BossId::FireDemon, seed))
            .find(|r| r.monsters.iter().any(|m| m.etype == Some(EnemyType::Mimic)))
            .expect("some seed has a mimic");
        let mimics: Vec<&Monster> = run.monsters.iter().filter(|m| m.etype == Some(EnemyType::Mimic)).collect();
        assert!(mimics.iter().all(|m| m.hiding && !m.dormant));
        assert!(!run.monsters.iter().any(|m| m.is_boss), "no boss before the start");
        crate::run::levels::boss::start(&mut run);
        let boss = run.monsters.iter().find(|m| m.is_boss).unwrap();
        assert!(!boss.dormant && !boss.hiding, "the boss appears awake and in the open");
    }

    #[test]
    fn mimic_sleeps_until_touched_then_waits_before_hunting() {
        let mut run = test_run(&[ClassId::Paladin], BossId::FireDemon);
        run.monsters.retain(|m| m.is_boss);
        let pos = run.layout.player_spawns[0] + Vec2::new(60.0, 0.0);
        let id = run.spawn_enemy(EnemyType::Mimic, pos, None);
        let mi = run.monster_idx(id).unwrap();
        run.monsters[mi].hiding = true;
        // A player in plain sight does not wake it; only touching does.
        stand_at(&mut run, pos - Vec2::new(30.0, 0.0));
        let mi = run.monster_idx(id).unwrap();
        assert!(run.monsters[mi].hiding);
        assert_eq!(run.monsters[mi].pos, pos);
        stand_at(&mut run, pos - Vec2::new(8.0, 0.0));
        let mi = run.monster_idx(id).unwrap();
        assert!(!run.monsters[mi].hiding);
        assert!(run.monsters[mi].ai.hold > 0.0);
        // The boss waking does not wake other mimics.
        let id2 = run.spawn_enemy(EnemyType::Mimic, pos + Vec2::new(0.0, 32.0), None);
        let m2 = run.monster_idx(id2).unwrap();
        run.monsters[m2].hiding = true;
        let hall = run.level.boss().unwrap().arena.center_px();
        stand_at(&mut run, hall);
        let m2 = run.monster_idx(id2).unwrap();
        assert!(run.level.boss().unwrap().started);
        assert!(run.monsters[m2].hiding);
    }

    /// Player 0 alone with the (sleeping) boss, next to a fresh terrain tile.
    fn terrain_run(t: Tile) -> (Run, Vec2) {
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        run.monsters.retain(|m| m.is_boss);
        let (tx, ty) = dungeon::Map::tile_of(run.layout.player_spawns[0]);
        run.layout.map.set(tx + 2, ty, t);
        (run, dungeon::Map::center_of(tx + 2, ty))
    }

    /// A lone orc east of player 0 next to fresh terrain `t` two tiles further east.
    fn orc_by(t: Tile) -> (Run, u32, Vec2) {
        let (mut run, at) = terrain_run(t);
        let orc = at - Vec2::new(16.0, 0.0);
        let id = run.spawn_enemy(EnemyType::OrcWarrior, orc, None);
        run.players[0].debug = true;
        (run, id, at)
    }

    #[test]
    fn incorporeal_monsters_are_never_knocked_back() {
        let (mut run, id, _) = orc_by(Tile::Floor);
        let mi = run.monster_idx(id).unwrap();
        run.monsters[mi].traits.knock_immune = true;
        let from = run.monsters[mi].pos - Vec2::new(10.0, 0.0);
        run.knock_monster(mi, from, 400.0, 30);
        assert_eq!(run.monsters[mi].knock, Vec2::ZERO);
        run.monsters[mi].traits.knock_immune = false;
        run.knock_monster(mi, from, 400.0, 30);
        assert_ne!(run.monsters[mi].knock, Vec2::ZERO, "control: an orc is pushed");
    }

    #[test]
    fn phasing_monster_hovers_over_terrain_unharmed() {
        for t in [Tile::Chasm, Tile::DeepWater, Tile::Lava] {
            let (mut run, id, at) = orc_by(t);
            let mi = run.monster_idx(id).unwrap();
            run.monsters[mi].traits.phasing = true;
            run.monsters[mi].mover = Mover::Incorporeal;
            run.monsters[mi].dormant = true; // held on the spot: terrain is the only thing at work
            let hp = run.monsters[mi].hp;
            for _ in 0..180 {
                let mi = run.monster_idx(id).expect("still there");
                run.monsters[mi].pos = at;
                run.step();
                let m = &run.monsters[run.monster_idx(id).expect("still there")];
                assert!(m.sinking.is_none(), "{t:?}: sinking");
            }
            let m = &run.monsters[run.monster_idx(id).unwrap()];
            assert_eq!(m.hp, hp, "{t:?}: full HP");
            assert!(!run.events.iter().any(|(e, _)| matches!(e, Ev::Dmg { .. } | Ev::Sink { .. })), "{t:?}: no damage or sinking event");
        }
    }

    #[test]
    fn an_enemy_blown_into_a_chasm_falls_and_gives_xp_once() {
        let (mut run, id, _) = orc_by(Tile::Chasm);
        let mi = run.monster_idx(id).unwrap();
        run.monsters[mi].last_hit_by = Some(0);
        let from = run.monsters[mi].pos - Vec2::new(10.0, 0.0);
        run.knock_monster(mi, from, 40.0, PUSH_STR);
        for _ in 0..30 {
            run.step();
        }
        assert!(run.events.iter().any(|(e, _)| matches!(e, Ev::Sink { id: i, how: 0, .. } if *i == id)));
        for _ in 0..=(dungeon::FALL_TIME / DT) as usize {
            run.step();
        }
        assert!(run.monster_idx(id).is_none(), "fell");
        let xp = run.players[0].xp;
        assert!(xp > 0 && run.players[0].kills == 1);
        for _ in 0..30 {
            run.step();
        }
        assert_eq!(run.players[0].xp, xp, "XP only once");
    }

    /// A pool `w` tiles wide, a row of floor west of it (where player 0 stands), and a creature `kind` on the
    /// centre of its `at`-th tile (0 = the first). Returns the run and the creature's id.
    fn creature_in_pool(kind: EnemyType, w: i32, at: i32) -> (Run, u32) {
        let (mut run, _) = terrain_run(Tile::Floor);
        run.lights.fill();
        let (tx, ty) = dungeon::Map::tile_of(run.players[0].pos());
        for y in ty - 12..=ty + 12 {
            for x in tx - 2..tx + 2 + w + 8 {
                run.layout.map.set(x, y, if (tx + 2..tx + 2 + w).contains(&x) { Tile::DeepWater } else { Tile::Floor });
            }
        }
        let id = run.spawn_enemy(kind, dungeon::Map::center_of(tx + 2 + at, ty), None);
        run.monster_idx(id).unwrap();
        (run, id)
    }

    /// Hero 0 hits the creature (the kill credit) and the game's own push drives it east, into the pool.
    fn push_in(run: &mut Run, id: u32) {
        let mi = run.monster_idx(id).unwrap();
        let from = run.monsters[mi].pos - Vec2::new(10.0, 0.0);
        run.hurt_monster(mi, Damage::new(1.0, DamageSplit::pure(DamageType::Physical)), false, Some(0));
        run.knock_monster(mi, from, 40.0, PUSH_STR);
    }

    #[test]
    fn a_channelling_monster_put_into_deep_water_stops_channelling() {
        let (mut run, id) = creature_in_pool(EnemyType::SkeletonWarrior, 7, 3);
        let mi = run.monster_idx(id).unwrap();
        let (m, d) = (&run.monsters[mi], enemies::def(EnemyType::SkeletonWarrior));
        let abilities = [d.abilities, &[crate::defs::abilities::AbilityId::FireBreath]].concat();
        run.monsters[mi].kit = crate::sheet::monster_kit(&abilities, &m.attrs, d.weapons, crate::sheet::Body::of(m.radius), &[]);
        run.monsters[mi].channel = Some((crate::defs::abilities::AbilityId::FireBreath, 100.0, 0.0));
        run.events.clear();
        for _ in 0..30 {
            run.step();
            let m = &run.monsters[run.monster_idx(id).unwrap()];
            assert!(m.channel.is_none(), "no channel from the water");
        }
        // Already swimming (the clear of the step loop), a fresh channel is dropped at once too.
        let mi = run.monster_idx(id).unwrap();
        run.monsters[mi].channel = Some((crate::defs::abilities::AbilityId::FireBreath, 100.0, 0.0));
        run.step();
        assert!(run.monsters[run.monster_idx(id).unwrap()].channel.is_none());
    }

    #[test]
    fn a_pushed_orc_swims_out_or_drowns() {
        // One tile into a strip three wide: it walks out and lives.
        let (mut run, id) = creature_in_pool(EnemyType::OrcWarrior, 3, 0);
        let breath = dungeon::breath(run.monsters[run.monster_idx(id).unwrap()].attrs.get(crate::defs::attributes::Attr::Con), Default::default());
        for _ in 0..(breath / DT) as usize + 60 {
            run.step();
        }
        let mi = run.monster_idx(id).expect("it lived");
        assert!(!run.layout.map.blocks_at(run.monsters[mi].pos, Mover::Enemy), "out of the water");
        assert_eq!(run.monsters[mi].water_t, 0.0);
        // The real push: the hero hits an orc on the shore and knocks it into the strip.
        let (mut run, id) = creature_in_pool(EnemyType::OrcWarrior, 3, -1);
        push_in(&mut run, id);
        for _ in 0..(breath / DT) as usize + 60 {
            run.step();
        }
        assert!(run.monster_idx(id).is_some_and(|mi| run.monsters[mi].water_t == 0.0), "pushed into the strip, it swam out");
        // Pushed into a pool fifteen wide it cannot get out in time: it drowns, the pusher's kill.
        let (mut run, id) = creature_in_pool(EnemyType::OrcWarrior, 15, -1);
        push_in(&mut run, id);
        for _ in 0..30 {
            run.step();
        }
        let mi = run.monster_idx(id).unwrap();
        assert!(run.monsters[mi].last_hit_by == Some(0), "the hero's hit is remembered");
        run.monsters[mi].pos = dungeon::Map::center_of(dungeon::Map::tile_of(run.players[0].pos()).0 + 9, dungeon::Map::tile_of(run.players[0].pos()).1); // out in the middle
        run.monsters[mi].water_t = 0.0;
        run.monsters[mi].breath_t = 0.0;
        let breath = dungeon::breath(run.monsters[mi].attrs.get(crate::defs::attributes::Attr::Con), Default::default());
        let mut steps = 0;
        while run.monster_idx(id).is_some() && steps < 600 {
            run.step();
            steps += 1;
        }
        assert!(run.monster_idx(id).is_none(), "drowned");
        assert!(((steps as f64 * DT) - breath).abs() < 0.1, "after its breath: {} s vs {breath} s", steps as f64 * DT);
        assert_eq!(run.players[0].kills, 1, "the pusher's kill");
    }

    #[test]
    fn a_monster_in_deep_water_does_not_attack() {
        // A skeleton (breathless: it wades on) beside the hero, who stands on the shore; no blow lands while it is in the water.
        let (mut run, id) = creature_in_pool(EnemyType::SkeletonWarrior, 4, 0);
        let hp = run.players[0].hp;
        let mi = run.monster_idx(id).unwrap();
        let (tx, ty) = dungeon::Map::tile_of(run.monsters[mi].pos);
        run.players[0].mv = MoveState::at(dungeon::Map::center_of(tx - 1, ty).x, dungeon::Map::center_of(tx - 1, ty).y);
        // The wind-up, cast and slam of the entry tick are cleared.
        run.monsters[mi].ai.windup = Some(entities::Windup { t: 0.3, aim: 0.0, alt: false, at: None, id: None });
        run.monsters[mi].ai.cast = Some((crate::defs::abilities::AbilityId::RaiseDead, 5.0));
        run.monsters[mi].ai.cd = 0.0;
        let mut swum = 0;
        for _ in 0..90 {
            run.step();
            let m = &run.monsters[run.monster_idx(id).unwrap()];
            if m.water_t > 0.0 {
                swum += 1;
                assert!(m.ai.windup.is_none() && m.ai.cast.is_none() && m.slam.is_none() && m.announced.is_none(), "nothing winds up in the water");
                assert_eq!(run.players[0].hp, hp, "no blow lands from the water");
            }
        }
        assert!(swum > 10, "it was in the water: {swum} ticks");
    }

    #[test]
    fn a_skeleton_wades_through_deep_water_and_never_drowns() {
        let (mut run, id) = creature_in_pool(EnemyType::SkeletonWarrior, 7, 3);
        let mi = run.monster_idx(id).unwrap();
        assert!(run.monsters[mi].traits.breathless && run.monsters[mi].mover == Mover::Breathless);
        for _ in 0..400 {
            run.step();
        }
        assert!(run.monster_idx(id).is_some(), "never drowns");
    }

    /// The lich pinned on one tile of `tile` for three breaths with a hero in sight: did it cast, and how it ended.
    fn lich_pinned_on(tile: Tile) -> (bool, f64, bool) {
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        crate::run::levels::boss::start(&mut run);
        let bi = bosses::boss_idx(&run).unwrap();
        assert_eq!(run.monsters[bi].mover, Mover::Breathless);
        let (tx, ty) = dungeon::Map::tile_of(run.monsters[bi].pos);
        run.layout.map.set(tx, ty, tile);
        run.monsters[bi].pos = dungeon::Map::center_of(tx, ty);
        // A hero in plain sight, where the lich would cast at once.
        let at = run.monsters[bi].pos + Vec2::new(100.0, 0.0);
        run.players[0].mv = MoveState::at(at.x, at.y);
        let hp = run.monsters[bi].hp;
        if tile == Tile::DeepWater {
            run.monsters[bi].water_t = DT; // already swimming
        }
        let mut cast = false;
        for _ in 0..(dungeon::BREATH / DT) as usize * 3 {
            let bi = bosses::boss_idx(&run).unwrap();
            run.monsters[bi].pos = dungeon::Map::center_of(tx, ty);
            run.step();
            let m = &run.monsters[bosses::boss_idx(&run).unwrap()];
            cast |= m.kit.iter().any(|a| !m.cds.ready(a.id));
        }
        let m = &run.monsters[bosses::boss_idx(&run).unwrap()];
        assert!(m.alive && m.hp == hp && m.sinking.is_none(), "never dies");
        (cast, m.water_t, m.alive)
    }

    #[test]
    fn a_silent_tick_does_not_move_the_predicted_water_clock() {
        let (mut run, at) = terrain_run(Tile::DeepWater);
        run.players[0].mv.x = at.x;
        run.players[0].mv.y = at.y;
        run.step(); // silent: no input queued
        assert_eq!((run.players[0].mv.water_t, run.players[0].stall_water_t), (0.0, DT), "the stall is kept apart");
        for seq in 1..=4 {
            send_input(&mut run, seq, (0, 0));
        }
        run.step(); // a burst of two: one covers the tick, the surplus pays the stall back
        assert!((run.players[0].mv.water_t - 2.0 * DT).abs() < 1e-9, "two inputs, two dt: what the client predicts");
        assert_eq!(run.players[0].stall_water_t, 0.0, "the surplus input paid the stall back");
        run.players[0].mv = MoveState::at(at.x - 3.0 * dungeon::TILE, at.y);
        run.step();
        assert_eq!(run.players[0].stall_water_t, 0.0);
    }

    #[test]
    fn an_input_every_other_tick_drowns_at_the_same_time_as_one_per_tick() {
        let ticks_to_drown = |every: usize| {
            let (mut run, at) = terrain_run(Tile::DeepWater);
            run.players[0].mv.x = at.x;
            run.players[0].mv.y = at.y;
            let (mut n, mut seq) = (0, 0);
            while run.players[0].alive && n < 600 {
                if n % every == 0 {
                    seq += 1;
                    send_input(&mut run, seq, (0, 0));
                }
                run.step();
                n += 1;
            }
            n as i64
        };
        let (full, throttled) = (ticks_to_drown(1), ticks_to_drown(2));
        assert!((full - throttled).abs() <= 1, "{full} vs {throttled} ticks");
    }

    #[test]
    fn a_breathless_skeleton_one_tile_into_deep_water_walks_out() {
        let (mut run, id) = creature_in_pool(EnemyType::SkeletonWarrior, 1, 0);
        for _ in 0..120 {
            run.step();
        }
        let m = &run.monsters[run.monster_idx(id).unwrap()];
        assert!(run.layout.map.can_stop_at(m.pos, Mover::Breathless), "it rests on dry ground, not in the water");
        assert_eq!(m.water_t, 0.0);
    }

    /// How far one `move_toward` step takes the creature (a clear way east).
    fn step_len(run: &mut Run, mi: usize) -> f64 {
        let (from, aim) = (run.monsters[mi].pos, run.monsters[mi].aim);
        ai::move_toward(run, mi, from + Vec2::new(500.0, 0.0), 100.0, DT);
        let d = run.monsters[mi].pos.dist(from);
        run.monsters[mi].pos = from;
        run.monsters[mi].aim = aim;
        d
    }

    #[test]
    fn a_phantom_and_a_flier_ignore_the_water_under_them() {
        for flier in [false, true] {
            let (mut run, id) = creature_in_pool(EnemyType::OrcWarrior, 7, 3);
            let mi = run.monster_idx(id).unwrap();
            let (tx, ty) = dungeon::Map::tile_of(run.monsters[mi].pos);
            if flier {
                run.monsters[mi].airborne = true;
            } else {
                run.monsters[mi].traits.phasing = true;
                run.monsters[mi].mover = Mover::Incorporeal;
            }
            run.layout.map.set(tx, ty, Tile::Floor);
            let floor = step_len(&mut run, mi);
            for tile in [Tile::ShallowWater, Tile::DeepWater] {
                run.layout.map.set(tx, ty, tile);
                run.monsters[mi].water_t = DT;
                assert!((step_len(&mut run, mi) - floor).abs() < 1e-9, "flier {flier} on {tile:?}");
            }
        }
    }

    #[test]
    fn a_monster_wades_slower_in_shallow_water() {
        let (mut run, id) = creature_in_pool(EnemyType::OrcWarrior, 7, 3);
        let mi = run.monster_idx(id).unwrap();
        let (tx, ty) = dungeon::Map::tile_of(run.monsters[mi].pos);
        run.layout.map.set(tx, ty, Tile::Floor);
        let floor = step_len(&mut run, mi);
        run.layout.map.set(tx, ty, Tile::ShallowWater);
        let wading = step_len(&mut run, mi);
        assert!((wading - floor * dungeon::WADE_SPEED).abs() < 1e-9, "{wading} vs {floor}");
    }

    #[test]
    fn a_monster_in_deep_water_is_at_under_speed_at_once() {
        let (mut run, id) = creature_in_pool(EnemyType::OrcWarrior, 7, 0);
        let mi = run.monster_idx(id).unwrap();
        let (tx, ty) = dungeon::Map::tile_of(run.monsters[mi].pos);
        run.layout.map.set(tx, ty, Tile::Floor);
        let floor = step_len(&mut run, mi);
        run.layout.map.set(tx, ty, Tile::DeepWater);
        run.monsters[mi].mover = Mover::Breathless; // so the step is not undone by the terrain; traits stay the orc's
        run.monsters[mi].water_t = DT; // the first tick in the water
        let under = step_len(&mut run, mi);
        assert!((under - floor * dungeon::UNDER_SPEED).abs() < 1e-9, "{under} vs {floor}");
    }

    #[test]
    fn a_swimming_monster_never_drowns() {
        let (mut run, id) = creature_in_pool(EnemyType::OrcWarrior, 40, 3);
        let mi = run.monster_idx(id).unwrap();
        run.monsters[mi].traits.swim = true;
        run.monsters[mi].mover = Mover::of_creature(run.monsters[mi].traits, false);
        let mut swum = 0;
        for _ in 0..(10.0 / DT) as usize {
            run.step();
            let m = &run.monsters[run.monster_idx(id).expect("alive")];
            swum += (m.water_t > 0.0) as usize;
            assert_eq!(m.breath_t, 0.0, "a surface swimmer's breath never drains");
        }
        assert!(swum > 60, "it swam for a while: {swum} ticks");
    }

    #[test]
    fn a_leaping_monster_zeroes_its_water_clock_like_a_dashing_hero() {
        let (mut run, id) = creature_in_pool(EnemyType::OrcWarrior, 7, 3);
        let mi = run.monster_idx(id).unwrap();
        run.monsters[mi].water_t = 0.5;
        run.monsters[mi].dash = Some(entities::MonsterDash { id: crate::defs::abilities::AbilityId::Pounce, dir: Vec2::new(1.0, 0.0), left: 50.0, hit: Vec::new(), attack: false });
        run.terrain_monster(mi);
        assert_eq!(run.monsters[mi].water_t, 0.0);
    }

    /// The pool of `creature_in_pool(.., 7, ..)` is a river flowing south.
    fn pool_is_a_river(run: &mut Run) {
        let (tx, _) = dungeon::Map::tile_of(run.players[0].pos());
        let h = run.layout.map.h as usize;
        run.layout.map.river = Some(dungeon::water_shapes::RiverLine { line: vec![(tx + 2) as f64 + 3.5; h], half: vec![3.5; h], flow: 1 });
    }

    #[test]
    fn a_monster_pushed_into_the_channel_drifts_downstream() {
        let (mut run, id) = creature_in_pool(EnemyType::OrcWarrior, 7, 3);
        pool_is_a_river(&mut run);
        let mi = run.monster_idx(id).unwrap();
        let at = run.monsters[mi].pos;
        for _ in 0..30 {
            run.terrain_monster(mi);
        }
        let m = &run.monsters[mi];
        assert!((m.pos.y - at.y - dungeon::water_shapes::CURRENT_SPEED * 0.5).abs() < 1e-6, "dy {}", m.pos.y - at.y);
        assert_eq!(m.pos.x, at.x);
    }

    #[test]
    fn a_ghost_over_the_channel_does_not() {
        let (mut run, id) = creature_in_pool(EnemyType::OrcWarrior, 7, 3);
        pool_is_a_river(&mut run);
        let mi = run.monster_idx(id).unwrap();
        run.monsters[mi].mover = Mover::Incorporeal;
        let at = run.monsters[mi].pos;
        for _ in 0..30 {
            run.terrain_monster(mi);
        }
        assert_eq!(run.monsters[mi].pos, at);
    }

    #[test]
    fn a_barrel_in_the_channel_sinks_where_it_is() {
        let (mut run, _) = creature_in_pool(EnemyType::OrcWarrior, 7, 3);
        pool_is_a_river(&mut run);
        let at = run.monsters[run.monsters.iter().position(|m| !m.is_boss).unwrap()].pos;
        run.spawn_object(crate::defs::kinds::EntityKind::Barrel, at + Vec2::new(0.0, 30.0), crate::run::objects::ObjState::Barrel(crate::run::objects::Barrel::new()));
        let oi = run.objects.len() - 1;
        let start = run.objects[oi].pos;
        for _ in 0..30 {
            run.step();
        }
        assert_eq!(run.objects[oi].pos, start);
        assert!(run.objects[oi].gone || matches!(&run.objects[oi].state, crate::run::objects::ObjState::Barrel(b) if b.sinking.is_some()));
    }

    #[test]
    fn the_lich_in_deep_water_casts_nothing_and_never_drowns() {
        let (cast, water_t, _) = lich_pinned_on(Tile::DeepWater);
        assert!(!cast, "casts nothing while it swims");
        assert!(water_t > dungeon::BREATH, "the clock runs: {water_t}");
        let (cast, water_t, _) = lich_pinned_on(Tile::Floor);
        assert!(cast, "control: on dry floor the same lich casts within the same time");
        assert_eq!(water_t, 0.0);
    }

    #[test]
    fn an_enemy_in_lava_burns_and_walks_out() {
        let (mut run, id, at) = orc_by(Tile::Lava);
        let mi = run.monster_idx(id).unwrap();
        run.monsters[mi].pos = at;
        let hp = run.monsters[mi].hp;
        for _ in 0..90 {
            run.step();
        }
        let mi = run.monster_idx(id).unwrap();
        assert!(run.monsters[mi].hp < hp, "burned");
        assert!(!run.layout.map.blocks_at(run.monsters[mi].pos, Mover::Enemy), "out of the lava");
    }

    #[test]
    fn orc_pushes_the_barbarian_less() {
        use crate::run::effects::Creature;
        let mut run = test_run(&[ClassId::Wizard, ClassId::Barbarian], BossId::Lich);
        run.monsters.retain(|m| m.is_boss);
        let at = run.players[0].pos();
        run.players[1].mv.x = at.x;
        run.players[1].mv.y = at.y;
        let id = run.spawn_enemy(EnemyType::OrcWarrior, at - Vec2::new(16.0, 0.0), None);
        let oi = run.monster_idx(id).unwrap();
        // STR 16: the Wizard (weight 9) the full 20 px, the Barbarian (weight 13) 20 x 3/4 = 15 px.
        crate::run::ai::perform_attack(&mut run, oi, Creature::Player(0), false, None);
        run.monsters[oi].cds = Default::default();
        crate::run::ai::perform_attack(&mut run, oi, Creature::Player(1), false, None);
        assert_eq!(run.players[0].mv.knock_vx, crate::collision::knock_speed(20.0, DT));
        assert_eq!(run.players[1].mv.knock_vx, crate::collision::knock_speed(15.0, DT));
    }

    #[test]
    fn bosses_are_never_pushed() {
        let mut run = test_run(&[ClassId::Paladin], BossId::FireDemon);
        crate::run::levels::boss::start(&mut run);
        let bi = run.monsters.iter().position(|m| m.is_boss).unwrap();
        let from = run.monsters[bi].pos - Vec2::new(10.0, 0.0);
        run.knock_monster(bi, from, 40.0, PUSH_STR);
        assert_eq!(run.monsters[bi].knock, Vec2::ZERO);
    }

    fn said(run: &Run, what: &str) -> bool {
        run.events.iter().any(|e| matches!(&e.0, Ev::Msg { text } if text.contains(what)))
    }

    #[test]
    fn chasm_kills_after_the_fall_and_debug_climbs_back_out() {
        let (mut run, at) = terrain_run(Tile::Chasm);
        let spawn = run.players[0].pos();
        // Mid-dash heroes jump it.
        run.players[0].mv.dash_t = 0.5;
        stand_at(&mut run, at);
        assert!(run.players[0].sinking.is_none());
        run.players[0].mv.dash_t = 0.0;
        stand_at(&mut run, at);
        assert!(matches!(run.players[0].sinking, Some((_, Sink::Fall))));
        assert!(run.events.iter().any(|e| matches!(e.0, Ev::Sink { how: 0, .. })));
        assert!(run.players[0].alive, "still falling");
        for _ in 0..=(dungeon::FALL_TIME / DT) as usize {
            run.step();
        }
        assert!(!run.players[0].alive);
        assert!(said(&run, "fell into the abyss"));

        let (mut run, at) = terrain_run(Tile::Chasm);
        run.debug = true;
        run.set_debug(0, true);
        stand_at(&mut run, at);
        for _ in 0..=(dungeon::FALL_TIME / DT) as usize {
            run.step();
        }
        assert!(run.players[0].alive, "debug heroes survive");
        assert_eq!(run.players[0].pos(), dungeon::Map::center_of(dungeon::Map::tile_of(spawn).0, dungeon::Map::tile_of(spawn).1), "back on safe ground");
        assert!(run.events.iter().any(|e| matches!(e.0, Ev::Sink { how: 2, .. })));
    }

    /// Hero 0's CON, as the breath reads it.
    fn con0(run: &Run) -> i32 {
        run.players[0].sheet.attrs.get(crate::defs::attributes::Attr::Con)
    }

    #[test]
    fn a_dash_ending_in_deep_water_starts_the_drowning_state() {
        let (mut run, at) = terrain_run(Tile::DeepWater);
        run.players[0].mv.dash_t = 0.5; // mid-dash: in the air, no clock
        stand_at(&mut run, at);
        assert_eq!(run.players[0].mv.water_t, 0.0);
        run.players[0].mv.dash_t = 0.0;
        stand_at(&mut run, at);
        assert!(run.players[0].sinking.is_none(), "no instant sinking any more");
        assert!(run.players[0].stall_water_t > 0.0, "a stalled hero's clock runs apart from the predicted one");
        let breath = dungeon::breath(con0(&run), run.players[0].sheet.traits);
        for _ in 0..(breath / DT) as usize + 2 {
            run.step();
        }
        assert!(!run.players[0].alive);
        assert!(said(&run, "drowned"));
        assert!(!run.events.iter().any(|e| matches!(e.0, Ev::Sink { how: 1, .. })), "no sink event for water");
    }

    #[test]
    fn a_push_into_deep_water_starts_the_drowning_state() {
        let (mut run, at) = terrain_run(Tile::DeepWater);
        stand_at(&mut run, at - Vec2::new(32.0, 0.0));
        let start = run.players[0].pos();
        run.knock_player(0, start - Vec2::new(10.0, 0.0), 0.0, 36.0, PUSH_STR);
        for _ in 0..30 {
            walk(&mut run, 0, None);
            if run.players[0].mv.water_t > 0.0 {
                break;
            }
        }
        assert!(run.players[0].mv.water_t > 0.0, "pushed into the water");
        assert!(run.players[0].sinking.is_none() && run.players[0].alive);
    }

    #[test]
    fn a_hero_walks_in_and_drowns_when_breath_runs_out() {
        let (mut run, at) = terrain_run(Tile::DeepWater);
        stand_at(&mut run, at - Vec2::new(12.0, 0.0)); // clear of the tile's edge (8 px from its centre)
        let breath = dungeon::breath(con0(&run), run.players[0].sheet.traits);
        let (mut ticks, mut entered) = (0, None);
        while run.players[0].alive && ticks < 600 {
            // Walk in, then hold still in the water (an input every tick).
            let mx = if run.players[0].mv.water_t > 0.0 { 0 } else { 1 };
            walk(&mut run, mx, None);
            ticks += 1;
            if entered.is_none() && dungeon::drowning_tile(run.layout.map.tile_at(run.players[0].pos()), false) {
                entered = Some(ticks); // the step that carried the centre onto the deep tile
            }
            if run.players[0].alive {
                assert!(run.players[0].sinking.is_none(), "no sinking");
                assert!(run.players[0].mv.water_t < breath);
            }
        }
        assert!(!run.players[0].alive);
        assert!(said(&run, "drowned"));
        let want = (breath / DT).ceil() as i64;
        let in_water = (ticks - entered.expect("walked in")) as i64;
        assert!((in_water - want).abs() <= 1, "died {in_water} ticks after entering, breath {want}");
    }

    /// Ticks in the water at `at` (a held hero with no input queued), then stop.
    fn soak(run: &mut Run, at: Vec2, secs: f64) {
        for _ in 0..(secs / DT) as usize {
            run.players[0].mv.x = at.x;
            run.players[0].mv.y = at.y;
            run.step();
        }
    }

    #[test]
    fn a_hero_who_gets_out_lives_and_breath_refills() {
        let (mut run, at) = terrain_run(Tile::DeepWater);
        let dry = at - Vec2::new(32.0, 0.0);
        let breath = dungeon::breath(con0(&run), run.players[0].sheet.traits);
        soak(&mut run, at, breath - 0.3);
        assert!(run.players[0].alive && run.players[0].stall_water_t > 0.0);
        stand_at(&mut run, dry);
        assert_eq!((run.players[0].mv.water_t, run.players[0].stall_water_t), (0.0, 0.0));
        soak(&mut run, at, breath - 0.3);
        assert!(run.players[0].alive, "the breath refilled");
    }

    /// A lone Elven Ranger (swim and dive) on the deep tile `terrain_run` lays two tiles from its spawn, already in the water.
    fn ranger_in_deep_water() -> (Run, Vec2) {
        let mut run = test_run(&[ClassId::ElvenRanger], BossId::Lich);
        run.monsters.retain(|m| m.is_boss);
        let (tx, ty) = dungeon::Map::tile_of(run.layout.player_spawns[0]);
        run.layout.map.set(tx + 2, ty, Tile::DeepWater);
        let at = dungeon::Map::center_of(tx + 2, ty);
        stand_at(&mut run, at);
        walk(&mut run, 0, None);
        assert!(run.players[0].mv.water_t > 0.0 && run.players[0].alive);
        (run, at)
    }

    fn press_dive(run: &mut Run) {
        let seq = run.players[0].ack + 1;
        run.players[0].inputs.push_back(InputMsg { seq, dive: true, ..Default::default() });
        run.step();
    }

    #[test]
    fn a_diving_ranger_is_out_of_reach_and_a_surface_one_is_not() {
        use crate::run::effects::Creature;
        let (mut run, _) = ranger_in_deep_water();
        assert!(!run.under(Creature::Player(0)), "swimming at the surface");
        press_dive(&mut run);
        assert!(run.players[0].mv.diving && run.under(Creature::Player(0)), "head under");
        press_dive(&mut run);
        assert!(!run.players[0].mv.diving && !run.under(Creature::Player(0)), "up again");
        // A non-swimmer's head goes under by time alone.
        let (mut run, at) = terrain_run(Tile::DeepWater);
        stand_at(&mut run, at);
        assert!(!run.under(Creature::Player(0)));
        soak(&mut run, at, dungeon::HEAD_UNDER + 0.1);
        assert!(run.under(Creature::Player(0)));
    }

    /// A closed chest at `pos`; its id.
    fn closed_chest(run: &mut Run, pos: Vec2) -> u32 {
        run.spawn_object(EntityKind::Chest, pos, objects::ObjState::Chest { opened: None })
    }

    #[test]
    fn a_diver_does_not_reach_a_land_chest() {
        let (mut run, at) = ranger_in_deep_water();
        let id = closed_chest(&mut run, at - Vec2::new(12.0, 0.0)); // on the shore tile, a flat gap of 1
        press_dive(&mut run);
        assert!(run.under(effects::Creature::Player(0)));
        press_e(&mut run, 0);
        assert!(!chest_open(&run, id), "the diver is 16 px below it");
        // Control: the same chest and gap opens for a hero on land.
        let mut land = test_run(&[ClassId::ElvenRanger], BossId::Lich);
        land.monsters.retain(|m| m.is_boss);
        let pos = land.players[0].pos() + Vec2::new(12.0, 0.0);
        let id = closed_chest(&mut land, pos);
        press_e(&mut land, 0);
        assert!(chest_open(&land, id));
    }

    #[test]
    fn a_surface_swimmer_does_not_reach_a_sunken_chest_but_a_diver_does() {
        let (mut run, at) = ranger_in_deep_water();
        let id = closed_chest(&mut run, at);
        assert!(run.object_under_water(run.objects.len() - 1));
        press_e(&mut run, 0);
        assert!(!chest_open(&run, id), "a swimmer at the surface cannot even press E");
        run.players[0].mv.diving = false;
        assert!(!crate::defs::objects::in_use_reach(0.0, run.object_height(run.objects.len() - 1) - run.creature_height(effects::Creature::Player(0))));
        press_dive(&mut run);
        assert!(run.under(effects::Creature::Player(0)));
        press_e(&mut run, 0);
        assert!(chest_open(&run, id), "the diver opens it");
    }

    #[test]
    fn a_diver_does_not_wake_a_teammate_on_the_shore() {
        let mut run = test_run(&[ClassId::ElvenRanger, ClassId::Paladin], BossId::Lich);
        run.monsters.retain(|m| m.is_boss);
        let (tx, ty) = dungeon::Map::tile_of(run.layout.player_spawns[0]);
        run.layout.map.set(tx + 2, ty, Tile::DeepWater);
        let at = dungeon::Map::center_of(tx + 2, ty);
        run.players[0].mv.x = at.x;
        run.players[0].mv.y = at.y;
        run.players[1].mv.x = at.x - 12.0;
        run.players[1].mv.y = at.y;
        run.apply_effect(effects::Creature::Player(1), crate::defs::effects::EffectKind::Sleep, None);
        run.step();
        press_dive(&mut run);
        assert!(run.under(effects::Creature::Player(0)));
        press_e(&mut run, 0);
        assert!(run.has_effect(effects::Creature::Player(1), crate::defs::effects::EffectKind::Sleep), "still asleep");
        press_dive(&mut run); // up again: a swimmer's E input is ignored, so use the object step directly
        objects::use_object(&mut run, 0);
        assert!(!run.has_effect(effects::Creature::Player(1), crate::defs::effects::EffectKind::Sleep), "control: from the surface it is in reach");
    }

    fn hiding_mimic(run: &mut Run, pos: Vec2) -> usize {
        let id = run.spawn_enemy(EnemyType::Mimic, pos, None);
        let mi = run.monster_idx(id).unwrap();
        run.monsters[mi].hiding = true;
        mi
    }

    #[test]
    fn a_mimic_wakes_at_a_chests_e_reach() {
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        run.monsters.retain(|m| m.is_boss);
        let at = run.players[0].pos();
        let reach = crate::defs::classes::PLAYER_RADIUS + crate::defs::enemies::def(EnemyType::Mimic).radius;
        let far = hiding_mimic(&mut run, at + Vec2::new(reach + crate::defs::objects::USE_REACH + 1.0, 0.0));
        let near = hiding_mimic(&mut run, at - Vec2::new(reach + crate::defs::objects::USE_REACH - 0.5, 0.0));
        run.step();
        assert!(run.monsters[far].hiding && !run.monsters[near].hiding);
    }

    #[test]
    fn a_diver_below_does_not_wake_a_mimic() {
        let (mut run, at) = ranger_in_deep_water();
        press_dive(&mut run);
        let pos = at - Vec2::new(12.0, 0.0);
        let mi = hiding_mimic(&mut run, pos);
        run.step();
        assert!(run.monsters[mi].hiding, "the diver is below its reach");
        press_dive(&mut run); // up again
        run.step();
        assert!(!run.monsters[mi].hiding, "control: at the surface it wakes");
    }

    #[test]
    fn a_stunned_ranger_cannot_dive() {
        let (mut run, _) = ranger_in_deep_water();
        run.players[0].effects.add(crate::defs::effects::EffectKind::Petrified, 4.0);
        press_dive(&mut run);
        assert!(!run.players[0].mv.diving);
    }

    #[test]
    fn a_stalled_diver_surfaces_and_never_drowns() {
        let (mut run, at) = ranger_in_deep_water();
        press_dive(&mut run);
        assert!(run.players[0].mv.diving);
        let breath = dungeon::breath(con0(&run), run.players[0].sheet.traits);
        soak(&mut run, at, breath + 1.0); // no inputs for longer than the breath
        let p = &run.players[0];
        assert!(p.alive && p.sinking.is_none(), "never drowns");
        assert!(!p.mv.diving, "came up on its own");
        soak(&mut run, at, breath + 1.0);
        assert!(run.players[0].alive, "and stays up");
    }

    #[test]
    fn a_ranger_never_drowns_at_the_surface() {
        let (mut run, at) = ranger_in_deep_water();
        for _ in 0..(10.0 / DT) as usize {
            walk(&mut run, 0, None);
        }
        soak(&mut run, at, 10.0);
        let p = &run.players[0];
        assert!(p.alive && !p.mv.diving && p.mv.breath_t == 0.0 && p.stall_water_t == 0.0);
        assert!(p.mv.water_t > 10.0, "still in the water: {}", p.mv.water_t);
    }

    #[test]
    fn a_sleeping_ranger_sinks_and_drowns() {
        use crate::run::effects::Creature;
        let (mut run, _) = ranger_in_deep_water();
        for _ in 0..(2.0 / DT) as usize {
            walk(&mut run, 0, None); // past HEAD_UNDER at the surface
        }
        run.players[0].effects.add(crate::defs::effects::EffectKind::Sleep, 20.0);
        walk(&mut run, 0, None);
        assert!(run.under(Creature::Player(0)), "held still: under at once");
        let breath = dungeon::breath(con0(&run), run.players[0].sheet.traits);
        for _ in 0..((breath + 0.5) / DT) as usize {
            walk(&mut run, 0, None);
        }
        assert!(!run.players[0].alive || run.players[0].sinking.is_some(), "drowned asleep");
    }

    #[test]
    fn a_short_freeze_does_not_drown_a_ranger() {
        use crate::run::effects::Creature;
        let (mut run, _) = ranger_in_deep_water();
        for _ in 0..(2.0 / DT) as usize {
            walk(&mut run, 0, None);
        }
        run.players[0].effects.add(crate::defs::effects::EffectKind::Frozen, 1.0);
        for _ in 0..(1.5 / DT) as usize {
            walk(&mut run, 0, None);
        }
        let p = &run.players[0];
        assert!(p.alive && p.sinking.is_none() && !run.under(Creature::Player(0)), "thawed and swimming again");
        assert!(p.mv.breath_t < dungeon::breath(con0(&run), p.sheet.traits));
    }

    #[test]
    fn roots_sink_a_swimmer_and_a_slow_does_not() {
        use crate::defs::effects::EffectKind;
        use crate::run::effects::Creature;
        let (mut run, _) = ranger_in_deep_water();
        for _ in 0..(2.0 / DT) as usize {
            walk(&mut run, 0, None);
        }
        run.players[0].effects.add(EffectKind::Slowed, 5.0);
        walk(&mut run, 0, None);
        assert!(!run.under(Creature::Player(0)), "slowed, it still swims");
        run.players[0].effects.add(EffectKind::Entangled, 5.0);
        walk(&mut run, 0, None);
        assert!(run.under(Creature::Player(0)), "rooted: no move, no swim");
    }

    #[test]
    fn a_sleeping_swimming_monster_drowns() {
        let (mut run, id) = creature_in_pool(EnemyType::OrcWarrior, 40, 3);
        let mi = run.monster_idx(id).unwrap();
        run.monsters[mi].traits.swim = true;
        run.monsters[mi].mover = Mover::of_creature(run.monsters[mi].traits, false);
        run.monsters[mi].water_t = DT;
        run.monsters[mi].effects.add(crate::defs::effects::EffectKind::Sleep, 20.0);
        for _ in 0..(10.0 / DT) as usize {
            run.step();
        }
        assert!(run.monster_idx(id).is_none_or(|i| !run.monsters[i].alive), "drowned in its sleep");
    }

    #[test]
    fn breath_scales_with_con() {
        assert!((dungeon::breath(10, Default::default()) - 2.2).abs() < 1e-9);
        assert!(dungeon::breath(14, Default::default()) > 2.2);
        assert!((dungeon::breath(-100, Default::default()) - 2.2 * 0.1).abs() < 1e-9);
        assert_eq!(dungeon::breath(3, crate::defs::races::Traits { breathless: true, ..Default::default() }), f64::INFINITY);
        assert_eq!(dungeon::breath(3, crate::defs::races::Traits { water_breathing: true, ..Default::default() }), f64::INFINITY);
    }

    #[test]
    fn no_abilities_in_deep_water() {
        let (mut run, at) = terrain_run(Tile::DeepWater);
        stand_at(&mut run, at);
        walk(&mut run, 0, None);
        assert!(run.players[0].mv.water_t > 0.0);
        let at_pos = run.players[0].pos();
        let seq = run.players[0].ack + 1;
        run.players[0].inputs.push_back(InputMsg { seq, primary: Some(1), secondary: Some(2), act: true, ..Default::default() });
        run.step();
        let p = &run.players[0];
        assert_eq!((p.cd1, p.cd2), (0.0, 0.0), "nothing fired");
        assert!(run.projectiles.is_empty() && run.hazards.is_empty());
        assert!(!run.events.iter().any(|e| matches!(e.0, Ev::Msg { .. })), "act used no object");
        assert!(p.alive && p.pos() == at_pos);
    }

    /// The input that enters the water still acts, as on the client (`mayAct` reads `waterT` before the step);
    /// the next one does not.
    #[test]
    fn the_input_that_starts_on_deep_water_still_fires_the_next_does_not() {
        let (mut run, at) = terrain_run(Tile::DeepWater);
        run.players[0].mv.x = at.x;
        run.players[0].mv.y = at.y; // on the deep tile, water_t still 0 (just walked in)
        walk(&mut run, 0, Some(1));
        assert!(run.players[0].cd1 > 0.0, "fired on the entry input");
        assert!(run.players[0].mv.water_t > 0.0);
        run.players[0].cd1 = 0.0;
        walk(&mut run, 0, Some(1));
        assert_eq!(run.players[0].cd1, 0.0, "ignored while swimming");
    }

    #[test]
    fn a_stalled_hero_still_drowns() {
        let (mut run, at) = terrain_run(Tile::DeepWater);
        let breath = dungeon::breath(con0(&run), run.players[0].sheet.traits);
        let mut n = 0;
        while run.players[0].alive && n < 600 {
            run.players[0].mv.x = at.x;
            run.players[0].mv.y = at.y;
            run.step();
            n += 1;
        }
        assert!(!run.players[0].alive);
        assert!((n as i64 - (breath / DT).ceil() as i64).abs() <= 1, "died after {n} ticks");
    }

    #[test]
    fn con_drain_shortens_breath_at_once() {
        let (mut run, at) = terrain_run(Tile::DeepWater);
        let before = dungeon::breath(con0(&run), run.players[0].sheet.traits);
        soak(&mut run, at, before - 0.5);
        assert!(run.players[0].alive);
        run.players[0].sheet.attrs.add(crate::defs::attributes::Attr::Con, -6);
        assert!(dungeon::breath(con0(&run), run.players[0].sheet.traits) < before - 0.5);
        soak(&mut run, at, 0.1);
        assert!(!run.players[0].alive, "the drained CON drowns the hero now");
    }

    #[test]
    fn immortal_climbs_out_at_the_end_of_breath() {
        let (mut run, at) = terrain_run(Tile::DeepWater);
        run.debug = true;
        run.set_debug(0, true);
        let breath = dungeon::breath(con0(&run), run.players[0].sheet.traits);
        let rescue = (breath / DT).ceil() as usize + 1;
        for _ in 0..rescue {
            soak(&mut run, at, DT);
            if run.events.iter().any(|e| matches!(e.0, Ev::Sink { how: 2, .. })) {
                break;
            }
        }
        let p = &run.players[0];
        assert!(p.alive, "no death");
        assert!(run.events.iter().any(|e| matches!(e.0, Ev::Sink { how: 2, .. })), "rescued");
        assert_eq!(p.pos(), p.last_safe, "back on safe ground");
        assert_eq!(p.mv.water_t, 0.0);
        assert!(!said(&run, "drowned"));
    }

    #[test]
    fn a_dash_out_of_deep_water() {
        let (mut run, at) = terrain_run(Tile::DeepWater);
        let breath = dungeon::breath(con0(&run), run.players[0].sheet.traits);
        soak(&mut run, at, breath - 0.3);
        let p = &mut run.players[0];
        p.mv.dash_t = 0.3;
        p.mv.dash_dx = -1.0;
        walk(&mut run, 0, None); // the dash moves with each input
        assert_eq!(run.players[0].mv.water_t, 0.0, "in the air: the clock is off");
        assert!(dungeon::drowning_tile(run.layout.map.tile_at(run.players[0].pos()), false), "still over deep water");
        for _ in 0..(1.0 / DT) as usize {
            walk(&mut run, 0, None);
        }
        assert!(run.players[0].alive);
        assert_eq!(run.players[0].mv.water_t, 0.0);
    }

    /// One input per step, as a connected client sends them.
    fn walk(run: &mut Run, mx: i8, primary: Option<u16>) {
        let seq = run.players[0].ack + 1;
        run.players[0].inputs.push_back(InputMsg { seq, mx, primary, ..Default::default() });
        run.step();
    }

    #[test]
    fn a_push_into_a_chasm_is_a_fall_and_the_hero_has_no_control_meanwhile() {
        let (mut run, at) = terrain_run(Tile::Chasm);
        stand_at(&mut run, at - Vec2::new(32.0, 0.0)); // a tile centre, 24 px from the chasm
        let start = run.players[0].pos();
        // Mid-dash heroes are in the air: no push.
        run.players[0].mv.dash_t = 0.1;
        run.knock_player(0, start - Vec2::new(10.0, 0.0), 0.0, 36.0, PUSH_STR);
        assert!(!run.players[0].mv.knocked());
        run.players[0].mv.dash_t = 0.0;
        // 36 px away from a hit on the left, while walking left and attacking: slides right into the chasm.
        run.knock_player(0, start - Vec2::new(10.0, 0.0), 0.0, 36.0, PUSH_STR);
        assert!(run.players[0].mv.knocked());
        walk(&mut run, -1, Some(1));
        assert_eq!(run.players[0].cd1, 0.0, "no attack while pushed");
        assert!(run.players[0].pos().x > start.x, "the input is ignored");
        for _ in 0..30 {
            if run.players[0].sinking.is_some() {
                break;
            }
            walk(&mut run, -1, None);
        }
        assert!(matches!(run.players[0].sinking, Some((_, Sink::Fall))), "pushed into the chasm at {at:?}");
        assert!(!run.players[0].mv.knocked(), "the fall ends the slide");
    }

    #[test]
    fn a_catch_up_stops_after_the_input_that_reaches_a_chasm() {
        let (mut run, at) = terrain_run(Tile::Chasm);
        let from = at - Vec2::new(8.5, 0.0); // 0.5 px short of the chasm's edge (a tile is 16 px)
        let reach = |run: &mut Run, queued: u32| {
            stand_at(run, from);
            run.players[0].sinking = None;
            run.players[0].mv = MoveState::at(from.x, from.y);
            run.players[0].input_budget = 5;
            for seq in 1..=queued {
                run.players[0].inputs.push_back(InputMsg { seq, mx: 1, ..Default::default() });
            }
            run.players[0].ack = 0;
            run.step();
            run.players[0].pos().x
        };
        let alone = reach(&mut run, 1);
        assert!(alone >= at.x - 8.0, "one input reaches the chasm");
        assert!(run.players[0].sinking.is_some());
        let burst = reach(&mut run, 5);
        assert_eq!(run.players[0].ack, 1, "the second input of the tick waits");
        assert_eq!(burst, alone);
    }

    #[test]
    fn a_short_push_stops_and_control_returns() {
        let (mut run, at) = terrain_run(Tile::Chasm);
        stand_at(&mut run, at - Vec2::new(32.0, 0.0));
        let start = run.players[0].pos();
        // 14 px (a chort): stops short of the chasm 24 px away.
        run.knock_player(0, start - Vec2::new(10.0, 0.0), 0.0, 14.0, PUSH_STR);
        for _ in 0..30 {
            walk(&mut run, 0, None);
        }
        assert!(!run.players[0].mv.knocked());
        assert!(run.players[0].sinking.is_none());
        assert!((run.players[0].pos().x - (start.x + 14.0)).abs() < 1.0, "x {}", run.players[0].pos().x);
        walk(&mut run, 0, Some(1));
        assert!(run.players[0].cd1 > 0.0, "attacks again");
    }

    #[test]
    fn lava_burns_as_heat() {
        use crate::defs::damage::{DamageType, Resistances};
        let (mut run, at) = terrain_run(Tile::Lava);
        run.players[0].res = Resistances::of(&[(DamageType::Heat, 1.0)]);
        let hp = run.players[0].hp;
        stand_at(&mut run, at);
        for _ in 0..69 {
            run.step();
        }
        assert_eq!(run.players[0].hp, hp, "immune to heat: the lava does nothing");
        let (mut run, at) = terrain_run(Tile::Lava);
        let hp = run.players[0].hp;
        stand_at(&mut run, at);
        assert_eq!(run.players[0].hp, hp - dungeon::LAVA_DAMAGE, "unprotected heroes still burn");
    }

    #[test]
    fn lava_burns_heroes_over_time() {
        let (mut run, at) = terrain_run(Tile::Lava);
        let hp = run.players[0].hp;
        stand_at(&mut run, at);
        assert_eq!(run.players[0].hp, hp - dungeon::LAVA_DAMAGE, "burns at once");
        for _ in 0..69 {
            run.step();
        }
        // About a second in lava: the first touch plus two ticks, and the lava sets the hero on fire
        // (2026-10-15, effects): two burn ticks of 3 (at 0.5 s and 1.0 s) on top.
        assert!((run.players[0].hp - (hp - 3.0 * dungeon::LAVA_DAMAGE - 6.0)).abs() < 1e-9, "hp {}", run.players[0].hp);
        assert!(run.players[0].alive);
    }

    #[test]
    fn only_demons_are_lava_walkers() {
        let mut demon = test_run(&[ClassId::Paladin], BossId::FireDemon);
        crate::run::levels::boss::start(&mut demon);
        let boss = demon.monsters.iter().find(|m| m.is_boss).unwrap();
        assert_eq!(boss.mover, Mover::Demon);
        assert!(demon.monsters.iter().filter(|m| m.etype == Some(EnemyType::Imp)).all(|m| m.mover == Mover::Demon));
        let mut lich = test_run(&[ClassId::Paladin], BossId::Lich);
        crate::run::levels::boss::start(&mut lich);
        // The undead wade (Breathless) and the rest walk as enemies: lava stops both.
        assert!(lich.monsters.iter().filter(|m| m.etype != Some(EnemyType::Ghost)).all(|m| matches!(m.mover, Mover::Enemy | Mover::Breathless) && dungeon::Map::terrain_blocks(Tile::Lava as u8, m.mover)));
    }

    #[test]
    fn the_ice_demon_walks_through_lava() {
        let mut run = test_run(&[ClassId::Paladin], BossId::IceDemon);
        crate::run::levels::boss::start(&mut run);
        let bi = run.monsters.iter().position(|m| m.is_boss).unwrap();
        assert_eq!(run.monsters[bi].mover, Mover::Demon);
        let (tx, ty) = dungeon::Map::tile_of(run.monsters[bi].pos);
        run.layout.map.set(tx, ty, Tile::Lava);
        let at = dungeon::Map::center_of(tx, ty);
        assert!(!run.layout.map.blocks_at(at, run.monsters[bi].mover), "lava does not stop it");
        assert!(run.layout.map.blocks_at(at, Mover::Enemy), "but it stops an ordinary monster");
        assert!(run.monsters.iter().filter(|m| m.etype == Some(EnemyType::Imp)).all(|m| m.mover == Mover::Demon));
    }

    #[test]
    fn mimic_moves_only_while_airborne() {
        let mut run = test_run(&[ClassId::Paladin], BossId::FireDemon);
        run.monsters.retain(|m| m.is_boss);
        let start = run.layout.player_spawns[0];
        let id = run.spawn_enemy(EnemyType::Mimic, start + Vec2::new(50.0, 0.0), None);
        let mi = run.monster_idx(id).unwrap();
        tests::face(&mut run, mi, start);
        assert!(!run.layout.map.blocks_at(start + Vec2::new(50.0, 0.0), Mover::Enemy));
        run.players[0].debug = true; // keep the target standing
        let mut moved_on_ground = false;
        let mut moved_in_air = false;
        for _ in 0..120 {
            let Some(mi) = run.monster_idx(id) else { break };
            let (before, anim_before) = (run.monsters[mi].pos, run.monsters[mi].anim);
            run.players[0].mv.x = start.x;
            run.players[0].mv.y = start.y;
            run.step();
            let mi = run.monster_idx(id).unwrap();
            if run.monsters[mi].pos.dist(before) > 0.01 {
                // The step advanced the clock before the AI ran, so this is the phase it used.
                let phase = ((run.time - run.monsters[mi].anim_start) / enemies::MIMIC_HOP_CYCLE).fract();
                let (a, b) = enemies::MIMIC_HOP_AIR;
                if anim_before == Anim::Move && phase >= a && phase < b {
                    moved_in_air = true;
                } else if phase >= 0.0 {
                    moved_on_ground = true;
                }
            }
        }
        assert!(moved_in_air, "the mimic never hopped");
        assert!(!moved_on_ground, "the mimic slid along the ground");
    }

    #[test]
    fn run_simulates_without_panicking() {
        for boss in BossId::ALL {
            let mut run = test_run(&ClassId::ALL, boss);
            for _ in 0..600 {
                run.step();
                visibility::send_snapshots(&mut run);
            }
        }
    }

    #[test]
    fn enemy_melee_splits_are_unchanged() {
        let mut run = test_run(&[ClassId::Wizard], BossId::Lich);
        for t in EnemyType::ALL {
            let id = run.spawn_enemy(t, Vec2::new(40.0, 40.0), None);
            let m = run.monsters.iter().find(|m| m.id == id).unwrap();
            let today = match t {
                EnemyType::Imp | EnemyType::SummonedImp | EnemyType::Chort => DamageSplit::split(&[(DamageType::Heat, 0.2)]),
                EnemyType::Ghost | EnemyType::Shade => DamageSplit::split(&[(DamageType::Magical, 0.9), (DamageType::Cold, 0.1)]),
                _ => DamageSplit::physical(),
            };
            let melee = [AbilityId::Strike, AbilityId::Bite, AbilityId::Touch].into_iter().find_map(|a| m.kit.get(a));
            // The bunny, the deer and the stag have no attack (#227).
            let Some(melee) = melee else {
                assert!(matches!(t, EnemyType::Bunny | EnemyType::Deer | EnemyType::Stag), "{t:?}: a melee ability");
                continue;
            };
            assert_eq!(melee.split, today, "{t:?}");
        }
    }

    #[test]
    fn fire_patches_still_burn_heroes() {
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        let at = run.players[0].pos();
        let hp = run.players[0].hp;
        spawn_fire_patch(&mut run, at, 10.0, 3.0, 8.0);
        assert_eq!((run.hazards[0].side, run.hazards[0].owner), (Side::Hostile, None));
        run.tick_hazards(0.3);
        assert!(run.players[0].hp < hp, "the first pulse comes at 0.25 s");
        let after = run.players[0].hp;
        run.tick_hazards(0.3);
        assert_eq!(run.players[0].hp, after, "the next is 0.5 s later");
    }

    #[test]
    fn a_running_cooldown_ends_sooner_when_hasted_and_later_when_slowed() {
        use crate::defs::effects::EffectKind;
        use crate::run::effects::Creature;
        let left = |effect: Option<EffectKind>| {
            let mut run = test_run(&[ClassId::Wizard], BossId::FireDemon);
            if let Some(k) = effect {
                run.apply_effect(Creature::Player(0), k, Some(10.0));
            }
            run.players[0].cd1 = 1.0;
            for _ in 0..30 {
                walk(&mut run, 0, None);
            }
            run.players[0].cd1
        };
        assert!((left(None) - (1.0 - 30.0 * DT)).abs() < 1e-9);
        assert!((left(Some(EffectKind::Accelerated)) - (1.0 - 30.0 * 1.25 * DT)).abs() < 1e-9);
        assert!((left(Some(EffectKind::Slowed)) - (1.0 - 30.0 * 0.75 * DT)).abs() < 1e-9);
    }

    #[test]
    fn a_running_cooldown_is_not_rescaled_when_haste_starts() {
        use crate::defs::effects::EffectKind;
        use crate::run::effects::Creature;
        let mut run = test_run(&[ClassId::Wizard], BossId::FireDemon);
        run.players[0].cd1 = 1.0;
        for _ in 0..10 {
            walk(&mut run, 0, None);
        }
        run.apply_effect(Creature::Player(0), EffectKind::Accelerated, Some(10.0));
        assert!((run.players[0].cd1 - (1.0 - 10.0 * DT)).abs() < 1e-9, "starting haste leaves the remaining time alone");
        for _ in 0..10 {
            walk(&mut run, 0, None);
        }
        assert!((run.players[0].cd1 - 0.625).abs() < 1e-9, "{}", run.players[0].cd1);
    }

    /// Player 0 alone with the sleeping boss; `send` is called once per tick to hand the run that tick's inputs
    /// through `Run::handle`, as the connection does. Returns the run after `ticks` ticks.
    fn input_run(ticks: usize, mut send: impl FnMut(&mut Run, usize)) -> Run {
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        run.monsters.retain(|m| m.is_boss);
        run.players[0].cd1 = 10.0;
        for tick in 0..ticks {
            send(&mut run, tick);
            run.step();
        }
        run
    }

    fn send_input(run: &mut Run, seq: u32, (mx, my): (i8, i8)) {
        let conn = run.players[0].conn;
        run.handle(RunCmd::Msg { conn, msg: ClientMsg::Input(InputMsg { seq, mx, my, ..Default::default() }) });
    }

    #[test]
    fn an_input_with_a_non_finite_aim_is_dropped() {
        let mut run = input_run(0, |_, _| {});
        let conn = run.players[0].conn;
        for (seq, aim, aim_dist) in [(1, f32::NAN, 0.0), (2, f32::INFINITY, 0.0), (3, 0.0, f32::NEG_INFINITY), (4, 0.5, 20.0)] {
            run.handle(RunCmd::Msg { conn, msg: ClientMsg::Input(InputMsg { seq, aim, aim_dist, ..Default::default() }) });
        }
        assert_eq!(run.players[0].inputs.iter().map(|i| i.seq).collect::<Vec<_>>(), [4]);
    }

    /// The direction (east, west, south, north) with the most walkable tiles in a row from player 0's spawn.
    fn longest_walk(run: &Run) -> (i8, i8) {
        let (sx, sy) = dungeon::Map::tile_of(run.layout.player_spawns[0]);
        let room = |&(dx, dy): &(i8, i8)| (1..).take_while(|&k| !run.layout.map.blocks(sx + k * dx as i32, sy + k * dy as i32, Mover::Hero)).count();
        [(1, 0), (-1, 0), (0, 1), (0, -1)].into_iter().max_by_key(room).unwrap()
    }

    #[test]
    fn a_client_sending_two_inputs_per_tick_runs_no_faster_than_one() {
        // One second: the spawn room leaves a little more than a second's walk in its longest direction.
        let walk_for = |ticks: usize, per_tick: u32| {
            let run = input_run(ticks, |run, tick| {
                let dir = longest_walk(run);
                for k in 1..=per_tick {
                    send_input(run, per_tick * tick as u32 + k, dir);
                }
            });
            (run.players[0].pos().dist(run.layout.player_spawns[0]), run.players[0].cd1)
        };
        let ((walked, cd), (flooded, cd_flood), (half, _)) = (walk_for(60, 1), walk_for(60, 2), walk_for(30, 1));
        assert!(half > 20.0 && (walked - 2.0 * half).abs() < 1.0, "no wall stops the steady hero: {half} px, then {walked} px");
        assert!((flooded - walked).abs() <= walked * 0.03, "flooding walks {flooded} px, steady play {walked} px");
        assert!((cd_flood - cd).abs() <= (10.0 - cd) * 0.03, "flooding leaves {cd_flood} s of cooldown, steady play {cd} s");
    }

    #[test]
    fn a_stall_as_long_as_the_backlog_allows_is_caught_up_while_the_client_keeps_sending() {
        // The client sends one input per tick throughout; the network holds them for INPUT_BACKLOG_MAX ticks and then
        // delivers them all at once. The catch-up of two per tick must clear the backlog, as before the budget.
        let stall = INPUT_BACKLOG_MAX;
        let mut run = input_run(stall, |_, _| {});
        for seq in 1..=stall {
            send_input(&mut run, seq as u32, (0, 0));
        }
        let mut longest = run.players[0].inputs.len();
        for tick in 0..stall + 10 {
            send_input(&mut run, (stall + tick + 1) as u32, (0, 0));
            run.step();
            longest = longest.max(run.players[0].inputs.len());
        }
        assert_eq!(longest, stall, "nothing was dropped");
        // The catch-up only applies while more than three are queued, so it has always left up to three behind.
        let queued = run.players[0].inputs.len();
        assert!(queued <= 3, "the backlog is gone: {queued} still queued");
        assert_eq!(run.players[0].ack as usize + queued, 2 * stall + 10, "every input sent was processed or is about to be");
    }

    #[test]
    fn a_burst_after_silent_ticks_drains_at_two_per_tick() {
        // 30 silent ticks bank the budget; the 30 inputs sent meanwhile then arrive at once.
        let burst = |silent: usize| {
            let mut run = input_run(silent, |_, _| {});
            for seq in 1..=30 {
                send_input(&mut run, seq, (1, 0));
            }
            let mut ticks = 0;
            while !run.players[0].inputs.is_empty() {
                run.step();
                ticks += 1;
            }
            assert_eq!(run.players[0].ack, 30, "every input is processed");
            ticks
        };
        assert_eq!(burst(30), 16, "two per tick while more than three are queued");
        assert_eq!(burst(0), 30, "without the silence the same burst runs at one per tick");
    }

    #[test]
    fn a_repeated_or_older_sequence_number_is_queued_once() {
        let mut run = test_run(&[ClassId::Paladin], BossId::Lich);
        for seq in [1, 1, 2, 2, 1, 3] {
            send_input(&mut run, seq, (1, 0));
        }
        let seqs: Vec<u32> = run.players[0].inputs.iter().map(|i| i.seq).collect();
        assert_eq!(seqs, [1, 2, 3]);
    }
}
