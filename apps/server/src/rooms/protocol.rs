//! JSON control messages for a live room. The compressed demo itself is HTTP.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

use crate::constants::{
    MAX_CHAT_TEXT_LEN, MAX_DRAWING_JSON_BYTES, MAX_PLAYBACK_SPEED, MAX_ROOM_DRAWINGS,
    MAX_ROOM_PINGS, MIN_PLAYBACK_SPEED,
};

#[derive(Clone, Debug, Serialize)]
pub struct ParticipantBody {
    pub connection_id: Uuid,
    pub steam_id: Option<String>,
    #[serde(rename = "displayName")]
    pub display_name: String,
    #[serde(rename = "avatarUrl")]
    pub avatar_url: Option<String>,
    #[serde(rename = "isHost")]
    pub host: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct PlaybackBody {
    pub round: i64,
    pub tick: i64,
    pub playing: bool,
    pub speed: f64,
}

impl PlaybackBody {
    pub fn initial() -> Self {
        Self {
            round: 0,
            tick: 0,
            playing: false,
            speed: 1.0,
        }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct ChatBody {
    pub id: Uuid,
    pub connection_id: Uuid,
    #[serde(rename = "displayName")]
    pub display_name: String,
    #[serde(rename = "avatarUrl")]
    pub avatar_url: Option<String>,
    #[serde(rename = "isHost")]
    pub host: bool,
    pub text: String,
    #[serde(rename = "sentAt")]
    pub sent_at: i64,
    pub round: Option<i64>,
    pub tick: Option<i64>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ServerEvent {
    RoomSnapshot {
        playback: PlaybackBody,
        drawings: Vec<Value>,
        drawing_round: i64,
        pings: Vec<Value>,
        participants: Vec<ParticipantBody>,
        chat: Vec<ChatBody>,
    },
    Playback {
        round: i64,
        tick: i64,
        playing: bool,
        speed: f64,
    },
    Drawings {
        round: i64,
        drawings: Vec<Value>,
    },
    DrawingsCleared {
        round: i64,
    },
    Ping {
        ping: Value,
    },
    ParticipantJoined {
        participant: ParticipantBody,
    },
    ParticipantLeft {
        connection_id: Uuid,
        participant: ParticipantBody,
    },
    ChatMessage {
        message: ChatBody,
    },
    RoomClosed {
        reason: &'static str,
    },
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ClientMessage {
    Playback {
        round: i64,
        tick: i64,
        playing: bool,
        speed: f64,
    },
    Drawings {
        round: i64,
        drawings: Vec<Value>,
    },
    ClearDrawings {
        round: i64,
    },
    Ping {
        ping: Value,
    },
    ChatMessage {
        text: String,
        round: Option<i64>,
        tick: Option<i64>,
    },
}

pub fn playback_is_valid(round: i64, tick: i64, speed: f64) -> bool {
    round >= 0
        && tick >= 0
        && speed.is_finite()
        && (MIN_PLAYBACK_SPEED..=MAX_PLAYBACK_SPEED).contains(&speed)
}

pub fn drawings_are_valid(drawings: &[Value]) -> bool {
    if drawings.len() > MAX_ROOM_DRAWINGS {
        return false;
    }
    if drawings.iter().any(|item| !item.is_object()) {
        return false;
    }
    match serde_json::to_vec(drawings) {
        Ok(bytes) => bytes.len() <= MAX_DRAWING_JSON_BYTES,
        Err(_) => false,
    }
}

pub fn ping_is_valid(ping: &Value) -> bool {
    let Some(object) = ping.as_object() else {
        return false;
    };
    let Some(x) = object.get("x").and_then(Value::as_f64) else {
        return false;
    };
    let Some(y) = object.get("y").and_then(Value::as_f64) else {
        return false;
    };
    (0.0..=1.0).contains(&x) && (0.0..=1.0).contains(&y) && pings_fit(std::slice::from_ref(ping))
}

fn pings_fit(pings: &[Value]) -> bool {
    pings.len() <= MAX_ROOM_PINGS
}

pub fn push_ping(pings: &mut Vec<Value>, ping: Value) {
    if pings.len() >= MAX_ROOM_PINGS {
        let overflow = pings.len() + 1 - MAX_ROOM_PINGS;
        pings.drain(0..overflow);
    }
    pings.push(ping);
}

pub fn clean_chat_text(text: &str) -> Option<String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }
    let clipped: String = trimmed.chars().take(MAX_CHAT_TEXT_LEN).collect();
    if clipped.is_empty() {
        None
    } else {
        Some(clipped)
    }
}

pub fn chat_anchor_is_valid(round: Option<i64>, tick: Option<i64>) -> bool {
    match (round, tick) {
        (None, None) => true,
        (Some(round), Some(tick)) => round >= 0 && tick >= 0,
        _ => false,
    }
}
