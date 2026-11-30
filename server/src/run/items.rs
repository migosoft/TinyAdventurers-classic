//! The own hero's live sheet during a run (#205): its build, backpack and numbers with its effects,
//! sent when the sheet changed, never on a timer.

use super::effects::Creature;
use super::Run;
use crate::defs::effects::EffectKind;
use crate::defs::items::{EquipSlot, ItemId};
use crate::defs::loadout::Build;
use crate::protocol::{CharacterInfo, ClassId, ServerMsg};

/// The weapons a hero draws: the worn melee weapon (else the class starter) and the worn ranged one.
pub fn worn_weapons(class: ClassId, build: &Build) -> (ItemId, Option<ItemId>) {
    (build.equipment.get(EquipSlot::Melee).unwrap_or(crate::defs::classes::def(class).starter.0), build.equipment.get(EquipSlot::Ranged))
}

impl Run {
    /// Hero `pi`'s sheet as the run window shows it.
    pub fn live_info(&self, pi: usize) -> CharacterInfo {
        let p = &self.players[pi];
        CharacterInfo {
            id: p.character.unwrap_or(0),
            name: p.name.clone(),
            class: p.class,
            // This run's earnings, not the character's unspent XP and coins.
            xp: p.xp,
            total_xp: 0,
            coins: p.coins,
            bought: p.build.extra,
            nodes: p.build.nodes.clone(),
            equipment: p.build.equipment,
            inventory: p.inventory.clone(),
            loadout: p.build.loadout,
            xp_spent: 0,
            respec_price: 0,
            // Unused in the run window.
            prices: [0; 6],
            sheet: crate::sheet::run_summary(p.class, &p.build, p.effects.attr_delta(), &self.muted_list(Creature::Player(pi))),
        }
    }

    /// Hero `pi` moves `item` from its backpack into `slot`, or takes the slot's item off (`None`). Refused to
    /// that hero while it is dead, unable to act, sinking or charmed.
    pub fn equip(&mut self, pi: usize, slot: EquipSlot, item: Option<ItemId>) {
        let p = &self.players[pi];
        let refusal = if !p.alive {
            Some("Not while dead.")
        } else if p.effects.no_act() || p.sinking.is_some() || p.effects.has(EffectKind::Charmed) {
            Some("Not while unable to act.")
        } else {
            None
        };
        let p = &mut self.players[pi];
        if refusal.is_none() && item.is_none() && p.build.equipment.get(slot).is_none() {
            return; // nothing to take off
        }
        let moved = match refusal {
            Some(e) => Err(e),
            None => crate::progress::move_item(p.class, &mut p.build, &mut p.inventory, slot, item),
        };
        if let Err(msg) = moved {
            self.send(&self.players[pi], &ServerMsg::Error { msg: msg.into(), refused: None });
            return;
        }
        let p = &mut self.players[pi];
        p.items_changed = true;
        p.sheet_dirty = true;
        let old = std::mem::replace(&mut p.weapons, worn_weapons(p.class, &p.build));
        let (ent, weapons) = (p.id, p.weapons);
        self.refresh_attrs(Creature::Player(pi));
        if old != weapons {
            let msg = ServerMsg::HeroWeapons { ent, melee: weapons.0, ranged: weapons.1 };
            for q in &self.players {
                self.send(q, &msg);
            }
        }
    }

    /// Puts a found `item` into hero `pi`'s backpack; it banks with the run (#462 calls this).
    pub fn give_item(&mut self, pi: usize, item: ItemId) {
        let p = &mut self.players[pi];
        p.inventory.push(item);
        p.found.push(item);
        p.items_changed = true;
        p.sheet_dirty = true;
    }

    /// Sends each living, connected hero whose sheet changed its `LiveSheet`, once. Called after `step`, outside it.
    pub fn send_live_sheets(&mut self) {
        for pi in 0..self.players.len() {
            let p = &self.players[pi];
            if p.sheet_dirty && p.tx.is_some() && p.alive {
                let msg = ServerMsg::LiveSheet(self.live_info(pi));
                self.send(&self.players[pi], &msg);
                self.players[pi].sheet_dirty = false;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::defs::loadout::{Pick, Source};
    use crate::defs::abilities::AbilityId;
    use crate::protocol::BossId;
    use crate::run::tests::build_with;
    use crate::progress::RunItems;
    use crate::run::effects::Apply;
    use crate::run::tests::test_run;
    use axum::extract::ws::Message;

    fn drain(rx: &mut tokio::sync::mpsc::UnboundedReceiver<Message>) -> Vec<serde_json::Value> {
        let mut out = Vec::new();
        while let Ok(Message::Binary(b)) = rx.try_recv() {
            let v: serde_json::Value = rmp_serde::from_slice(&b).unwrap();
            // HeroChanged and the like share the channel.
            if v["t"] == "LiveSheet" {
                out.push(v);
            }
        }
        out
    }

    #[test]
    fn a_drain_sends_one_live_sheet() {
        let mut run = test_run(&[ClassId::Wizard], BossId::FireDemon);
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
        run.players[0].tx = Some(tx);
        run.send_live_sheets();
        let first = drain(&mut rx);
        assert_eq!(first.len(), 1, "a new hero gets its sheet once");
        assert_eq!(first[0]["t"], "LiveSheet");
        run.send_live_sheets();
        assert!(drain(&mut rx).is_empty(), "nothing changed");

        assert!(run.apply(Creature::Player(0), Apply::plain(EffectKind::Weakened, Some(5.0))));
        assert!(run.players[0].sheet_dirty);
        run.send_live_sheets();
        let sent = drain(&mut rx);
        assert_eq!(sent.len(), 1);
        let str_line = sent[0]["sheet"]["attrs"].as_array().unwrap().iter().find(|l| l["attr"] == "Str").unwrap();
        assert!(str_line["effects"].as_i64().unwrap() < 0);
        run.send_live_sheets();
        assert!(drain(&mut rx).is_empty());
    }

    fn all(rx: &mut tokio::sync::mpsc::UnboundedReceiver<Message>) -> Vec<serde_json::Value> {
        let mut out = Vec::new();
        while let Ok(Message::Binary(b)) = rx.try_recv() {
            out.push(rmp_serde::from_slice::<serde_json::Value>(&b).unwrap());
        }
        out
    }

    fn tagged(msgs: &[serde_json::Value], t: &str) -> usize {
        msgs.iter().filter(|v| v["t"] == t).count()
    }

    fn two_wizards() -> (Run, [tokio::sync::mpsc::UnboundedReceiver<Message>; 2]) {
        let mut run = test_run(&[ClassId::Wizard, ClassId::Wizard], BossId::FireDemon);
        let rxs = [0, 1].map(|i| {
            let (tx, rx) = tokio::sync::mpsc::unbounded_channel();
            run.players[i].tx = Some(tx);
            rx
        });
        (run, rxs)
    }

    #[test]
    fn equip_in_a_run_swaps_and_refreshes() {
        let (mut run, mut rxs) = two_wizards();
        let staff = run.players[0].build.equipment.get(EquipSlot::Melee);
        run.players[0].inventory = vec![ItemId::Knife];
        run.players[0].sheet_dirty = false;
        run.equip(0, EquipSlot::Melee, Some(ItemId::Knife));
        let p = &run.players[0];
        assert_eq!(p.build.equipment.get(EquipSlot::Melee), Some(ItemId::Knife));
        assert_eq!(p.inventory, staff.into_iter().collect::<Vec<_>>());
        assert_eq!(p.weapons.0, ItemId::Knife);
        assert!(p.sheet_dirty && p.items_changed);
        for rx in &mut rxs {
            assert_eq!(tagged(&all(rx), "HeroWeapons"), 1);
        }
    }

    #[test]
    fn equip_is_refused_when_dead_held_sinking_or_charmed() {
        for case in 0..4 {
            let (mut run, mut rxs) = two_wizards();
            run.players[0].inventory = vec![ItemId::Knife];
            match case {
                0 => run.players[0].alive = false,
                1 => assert!(run.apply(Creature::Player(0), crate::run::effects::Apply::plain(EffectKind::Sleep, Some(5.0)))),
                2 => run.players[0].sinking = Some((1.0, crate::run::entities::Sink::Fall)),
                _ => assert!(run.apply(Creature::Player(0), crate::run::effects::Apply::plain(EffectKind::Charmed, Some(5.0)))),
            }
            let before = (run.players[0].build.equipment, run.players[0].inventory.clone());
            all(&mut rxs[0]);
            run.equip(0, EquipSlot::Melee, Some(ItemId::Knife));
            assert_eq!((run.players[0].build.equipment, run.players[0].inventory.clone()), before, "case {case}");
            assert!(!run.players[0].items_changed);
            assert_eq!(tagged(&all(&mut rxs[0]), "Error"), 1, "case {case}");
        }
    }

    #[test]
    fn taking_off_an_empty_slot_changes_nothing() {
        let (mut run, mut rxs) = two_wizards();
        run.players[0].sheet_dirty = false;
        all(&mut rxs[0]);
        run.equip(0, EquipSlot::Ring1, None);
        assert!(!run.players[0].items_changed && !run.players[0].sheet_dirty);
        assert!(all(&mut rxs[0]).is_empty());
    }

    #[test]
    fn equip_of_an_item_not_held_is_refused() {
        let (mut run, mut rxs) = two_wizards();
        all(&mut rxs[0]);
        run.equip(0, EquipSlot::Melee, Some(ItemId::Knife));
        let msgs = all(&mut rxs[0]);
        assert_eq!(msgs.iter().find(|v| v["t"] == "Error").unwrap()["msg"], "That item is not in your inventory.");
        assert!(!run.players[0].items_changed);
    }

    #[test]
    fn taking_off_the_granting_item_disables_the_pick() {
        let mut build = build_with(ClassId::Paladin, EquipSlot::Ring1, ItemId::RingOfTheMagus);
        build.loadout.primary = Pick { ability: AbilityId::MagicMissile, source: Source::Item(EquipSlot::Ring1) };
        let mut run = crate::run::tests::test_run_with(&[(ClassId::Paladin, build)], BossId::FireDemon);
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
        run.players[0].tx = Some(tx);
        assert_eq!(run.players[0].sheet.disabled[0], None);
        run.equip(0, EquipSlot::Ring1, None);
        assert_eq!(run.players[0].sheet.disabled[0].as_deref(), Some("Needs its item"));
        assert_eq!(tagged(&all(&mut rx), "HeroChanged"), 1);
        run.equip(0, EquipSlot::Ring1, Some(ItemId::RingOfTheMagus));
        assert_eq!(run.players[0].sheet.disabled[0], None);
        assert_eq!(tagged(&all(&mut rx), "HeroChanged"), 1);
    }

    #[test]
    fn give_item_reaches_the_award() {
        let mut run = test_run(&[ClassId::Wizard], BossId::FireDemon);
        run.players[0].character = Some(3);
        run.give_item(0, ItemId::BandOfVigor);
        let a = &run.awards()[0];
        assert_eq!(a.items, Some(RunItems { start_equipment: run.players[0].start_items.0, start_inventory: Vec::new(), equipment: run.players[0].build.equipment, inventory: vec![ItemId::BandOfVigor], found: vec![ItemId::BandOfVigor] }));
        assert!(run.players[0].sheet_dirty);
    }

    #[test]
    fn an_unchanged_hero_banks_no_items() {
        let mut run = test_run(&[ClassId::Wizard], BossId::FireDemon);
        run.players[0].character = Some(3);
        run.players[0].xp = 5;
        assert_eq!(run.awards()[0].items, None);
    }
}
