//! The own hero's live sheet during a run (#205): its build, backpack and numbers with its effects,
//! sent when the sheet changed, never on a timer.

use super::effects::Creature;
use super::Run;
use crate::protocol::{CharacterInfo, ServerMsg};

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
    use crate::defs::effects::EffectKind;
    use crate::protocol::{BossId, ClassId};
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
}
