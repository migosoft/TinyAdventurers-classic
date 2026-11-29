//! The start room's knight's talk (#161): his lines and the riddles he asks. English, a first version; lore can
//! replace it later (#251).

pub struct Riddle {
    pub text: &'static str,
    pub right: &'static str,
    pub wrong: [&'static str; 3],
}

/// Mixes the run's seed into the riddle's own random stream, so no other draw moves.
pub const RIDDLE_SALT: u64 = 0x91DD_1E5A_C0DE_F00D;

pub const KNIGHT_ASKS: [&str; 2] = [
    "Hold, travellers. I have kept this hall alone longer than I can count.",
    "My sword is yours if you are worth following. Answer me this.",
];
pub const KNIGHT_RIGHT: &str = "Wisely answered. Lead on, and I will follow.";
pub const KNIGHT_WRONG: &str = "No. I will not follow fools into the dark.";
pub const KNIGHT_DONE: &str = "I have nothing more to say to you.";

pub const RIDDLES: [Riddle; 8] = [
    Riddle { text: "The more of me you take, the more you leave behind. What am I?", right: "Footsteps", wrong: ["Coins", "Breaths", "Shadows"] },
    Riddle { text: "I have a neck but no head, and I wear a cork for a cap. What am I?", right: "A bottle", wrong: ["A sword", "A candle", "A goose"] },
    Riddle { text: "Feed me and I grow; give me water and I die. What am I?", right: "Fire", wrong: ["A plant", "A hound", "Hunger"] },
    Riddle { text: "I run but never walk, I have a mouth but never talk, a bed but never sleep. What am I?", right: "A river", wrong: ["A wolf", "A road", "The wind"] },
    Riddle { text: "I have one eye but cannot see. What am I?", right: "A needle", wrong: ["A lantern", "A shield", "A crow"] },
    Riddle { text: "Say my name and you break me. What am I?", right: "Silence", wrong: ["A vow", "A spell", "Glass"] },
    Riddle { text: "I am always ahead of you, yet you never reach me. What am I?", right: "Tomorrow", wrong: ["A rival", "The road", "The moon"] },
    Riddle { text: "The more I dry, the wetter I get. What am I?", right: "A cloth", wrong: ["Sand", "A cloak", "Bread"] },
];
