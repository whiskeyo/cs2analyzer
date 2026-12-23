//! Live rooms stay in process memory. The compressed demo is a `Bytes` buffer
//! dropped when the room is closed or the idle reaper evicts it. Nothing here
//! is written to PostgreSQL or disk.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::body::Bytes;
use serde_json::Value;
use tokio::sync::{broadcast, Mutex};
use uuid::Uuid;

use crate::config::Config;
use crate::constants::{
    MAX_ROOM_CHAT_MESSAGES, REAPER_MAX_INTERVAL_SECS, REAPER_MIN_INTERVAL_MS,
    ROOM_BROADCAST_CAPACITY,
};
use crate::error::{AppError, AppResult};
use crate::rooms::protocol::{
    chat_anchor_is_valid, clean_chat_text, drawings_are_valid, ping_is_valid, playback_is_valid,
    push_ping, ChatBody, ClientMessage, ParticipantBody, PlaybackBody, ServerEvent,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RoomVisibility {
    Link,
    Team,
}

impl RoomVisibility {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Link => "link",
            Self::Team => "team",
        }
    }

    pub fn parse(value: &str) -> AppResult<Self> {
        match value.trim() {
            "link" => Ok(Self::Link),
            "team" => Ok(Self::Team),
            _ => Err(AppError::BadRequest(
                "visibility must be link or team".to_string(),
            )),
        }
    }
}

#[derive(Clone, Debug)]
pub struct RoomInfo {
    pub id: Uuid,
    pub visibility: RoomVisibility,
    pub team_id: Option<Uuid>,
    pub host_steam_id: String,
    pub host_display_name: String,
    pub map_name: String,
    pub match_label: String,
    pub payload_bytes: usize,
    pub payload_ready: bool,
    pub participant_count: usize,
}

#[derive(Clone)]
struct Participant {
    connection_id: Uuid,
    steam_id: Option<String>,
    display_name: String,
    avatar_url: Option<String>,
    host: bool,
}

impl Participant {
    fn body(&self) -> ParticipantBody {
        ParticipantBody {
            connection_id: self.connection_id,
            steam_id: self.steam_id.clone(),
            display_name: self.display_name.clone(),
            avatar_url: self.avatar_url.clone(),
            host: self.host,
        }
    }
}

struct Room {
    id: Uuid,
    host_steam_id: String,
    host_display_name: String,
    visibility: RoomVisibility,
    team_id: Option<Uuid>,
    map_name: String,
    match_label: String,
    payload: Option<Bytes>,
    playback: PlaybackBody,
    drawings: Vec<Value>,
    drawing_round: i64,
    pings: Vec<Value>,
    participants: Vec<Participant>,
    chat: Vec<ChatBody>,
    last_activity: Instant,
    events: broadcast::Sender<Arc<str>>,
}

impl Room {
    fn payload_len(&self) -> usize {
        self.payload.as_ref().map(Bytes::len).unwrap_or(0)
    }

    fn info(&self) -> RoomInfo {
        RoomInfo {
            id: self.id,
            visibility: self.visibility,
            team_id: self.team_id,
            host_steam_id: self.host_steam_id.clone(),
            host_display_name: self.host_display_name.clone(),
            map_name: self.map_name.clone(),
            match_label: self.match_label.clone(),
            payload_bytes: self.payload_len(),
            payload_ready: self.payload.is_some(),
            participant_count: self.participants.len(),
        }
    }

    fn touch(&mut self) {
        self.last_activity = Instant::now();
    }

    fn snapshot(&self) -> ServerEvent {
        ServerEvent::RoomSnapshot {
            playback: self.playback.clone(),
            drawings: self.drawings.clone(),
            drawing_round: self.drawing_round,
            pings: self.pings.clone(),
            participants: self.participants.iter().map(Participant::body).collect(),
            chat: self.chat.clone(),
        }
    }
}

struct Inner {
    rooms: HashMap<Uuid, Room>,
    total_payload_bytes: usize,
    max_payload_bytes: usize,
    max_total_bytes: usize,
    idle_ttl: Duration,
}

pub struct RoomStore {
    inner: Mutex<Inner>,
    sweep_every: Duration,
}

impl RoomStore {
    pub fn new(config: &Config) -> Self {
        let idle_ttl = config.room_idle_ttl;
        Self {
            inner: Mutex::new(Inner {
                rooms: HashMap::new(),
                total_payload_bytes: 0,
                max_payload_bytes: config.max_room_payload_bytes,
                max_total_bytes: config.max_total_ram_bytes,
                idle_ttl,
            }),
            sweep_every: sweep_every(idle_ttl),
        }
    }

    pub fn spawn_reaper(self: &Arc<Self>) {
        let store = Arc::clone(self);
        let every = store.sweep_every;
        tokio::spawn(async move {
            let mut ticker = tokio::time::interval(every);
            ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
            loop {
                ticker.tick().await;
                store.evict_idle().await;
            }
        });
    }

    pub async fn create(
        &self,
        host_steam_id: &str,
        host_display_name: &str,
        visibility: RoomVisibility,
        team_id: Option<Uuid>,
        map_name: String,
        match_label: String,
    ) -> RoomInfo {
        let (events, _) = broadcast::channel(ROOM_BROADCAST_CAPACITY);
        let id = Uuid::new_v4();
        let room = Room {
            id,
            host_steam_id: host_steam_id.to_string(),
            host_display_name: host_display_name.to_string(),
            visibility,
            team_id,
            map_name,
            match_label,
            payload: None,
            playback: PlaybackBody::initial(),
            drawings: Vec::new(),
            drawing_round: 0,
            pings: Vec::new(),
            participants: Vec::new(),
            chat: Vec::new(),
            last_activity: Instant::now(),
            events,
        };
        let info = room.info();
        self.inner.lock().await.rooms.insert(id, room);
        info
    }

    pub async fn info(&self, id: Uuid) -> Option<RoomInfo> {
        self.inner.lock().await.rooms.get(&id).map(Room::info)
    }

    pub async fn note_activity(&self, id: Uuid) {
        let mut guard = self.inner.lock().await;
        if let Some(room) = guard.rooms.get_mut(&id) {
            room.touch();
        }
    }

    pub async fn payload(&self, id: Uuid) -> Option<Bytes> {
        let guard = self.inner.lock().await;
        guard.rooms.get(&id).and_then(|room| room.payload.clone())
    }

    pub async fn total_payload_bytes(&self) -> usize {
        self.inner.lock().await.total_payload_bytes
    }

    pub async fn put_payload(
        &self,
        id: Uuid,
        host_steam_id: &str,
        bytes: Bytes,
    ) -> AppResult<usize> {
        if bytes.is_empty() {
            return Err(AppError::BadRequest("payload is empty".to_string()));
        }
        let mut guard = self.inner.lock().await;
        let max_payload_bytes = guard.max_payload_bytes;
        let max_total_bytes = guard.max_total_bytes;
        let total_payload_bytes = guard.total_payload_bytes;
        let new_len = bytes.len();
        let next_total = {
            let Some(room) = guard.rooms.get_mut(&id) else {
                return Err(AppError::NotFound);
            };
            if room.host_steam_id != host_steam_id {
                return Err(AppError::Forbidden);
            }
            if new_len > max_payload_bytes {
                return Err(AppError::PayloadTooLarge);
            }
            let next_total = total_payload_bytes
                .saturating_sub(room.payload_len())
                .saturating_add(new_len);
            if next_total > max_total_bytes {
                return Err(AppError::InsufficientStorage);
            }
            room.payload = Some(bytes);
            room.touch();
            next_total
        };
        guard.total_payload_bytes = next_total;
        Ok(new_len)
    }

    /// Removes the room, tells sockets, and drops the payload buffer.
    pub async fn close(&self, id: Uuid, host_steam_id: &str) -> AppResult<()> {
        let room = {
            let mut guard = self.inner.lock().await;
            let Some(existing) = guard.rooms.get(&id) else {
                return Err(AppError::NotFound);
            };
            if existing.host_steam_id != host_steam_id {
                return Err(AppError::Forbidden);
            }
            let Some(room) = guard.rooms.remove(&id) else {
                return Err(AppError::NotFound);
            };
            guard.total_payload_bytes =
                guard.total_payload_bytes.saturating_sub(room.payload_len());
            room
        };
        publish(&room, &ServerEvent::RoomClosed { reason: "closed" });
        Ok(())
    }

    pub async fn authorize_view(&self, id: Uuid) -> Option<(RoomVisibility, Option<Uuid>)> {
        let guard = self.inner.lock().await;
        guard
            .rooms
            .get(&id)
            .map(|room| (room.visibility, room.team_id))
    }

    pub async fn connect(
        &self,
        id: Uuid,
        steam_id: Option<String>,
        display_name: String,
        avatar_url: Option<String>,
        host: bool,
    ) -> Option<(Uuid, broadcast::Receiver<Arc<str>>, Arc<str>)> {
        let mut guard = self.inner.lock().await;
        let room = guard.rooms.get_mut(&id)?;
        let connection_id = Uuid::new_v4();
        let participant = Participant {
            connection_id,
            steam_id,
            display_name,
            avatar_url,
            host,
        };
        let receiver = room.events.subscribe();
        room.participants.push(participant);
        room.touch();
        let joined = room
            .participants
            .last()
            .map(Participant::body)
            .map(|body| ServerEvent::ParticipantJoined { participant: body });
        let snapshot = encode(&room.snapshot());
        let events = room.events.clone();
        drop(guard);
        if let Some(joined) = joined {
            let _ = events.send(encode(&joined));
        }
        Some((connection_id, receiver, snapshot))
    }

    pub async fn disconnect(&self, id: Uuid, connection_id: Uuid) {
        let event = {
            let mut guard = self.inner.lock().await;
            let Some(room) = guard.rooms.get_mut(&id) else {
                return;
            };
            let Some(index) = room
                .participants
                .iter()
                .position(|participant| participant.connection_id == connection_id)
            else {
                return;
            };
            let participant = room.participants.remove(index).body();
            room.touch();
            Some((
                room.events.clone(),
                ServerEvent::ParticipantLeft {
                    connection_id,
                    participant,
                },
            ))
        };
        if let Some((events, message)) = event {
            let _ = events.send(encode(&message));
        }
    }

    pub async fn apply_client(&self, id: Uuid, connection_id: Uuid, message: ClientMessage) {
        let outgoing = {
            let mut guard = self.inner.lock().await;
            let Some(room) = guard.rooms.get_mut(&id) else {
                return;
            };
            room.touch();
            let Some(sender) = room
                .participants
                .iter()
                .find(|participant| participant.connection_id == connection_id)
                .cloned()
            else {
                return;
            };
            if let ClientMessage::ChatMessage { text, round, tick } = message {
                let Some(text) = clean_chat_text(&text) else {
                    return;
                };
                if !chat_anchor_is_valid(round, tick) {
                    return;
                }
                let chat = ChatBody {
                    id: Uuid::new_v4(),
                    connection_id,
                    display_name: sender.display_name,
                    avatar_url: sender.avatar_url,
                    host: sender.host,
                    text,
                    sent_at: chrono::Utc::now().timestamp_millis(),
                    round,
                    tick,
                };
                if room.chat.len() >= MAX_ROOM_CHAT_MESSAGES {
                    let overflow = room.chat.len() + 1 - MAX_ROOM_CHAT_MESSAGES;
                    room.chat.drain(0..overflow);
                }
                room.chat.push(chat.clone());
                let events = room.events.clone();
                drop(guard);
                let _ = events.send(encode(&ServerEvent::ChatMessage { message: chat }));
                return;
            }
            if !sender.host {
                return;
            }
            let event = match message {
                ClientMessage::ChatMessage { .. } => return,
                ClientMessage::Playback {
                    round,
                    tick,
                    playing,
                    speed,
                } => {
                    if !playback_is_valid(round, tick, speed) {
                        return;
                    }
                    room.playback = PlaybackBody {
                        round,
                        tick,
                        playing,
                        speed,
                    };
                    ServerEvent::Playback {
                        round,
                        tick,
                        playing,
                        speed,
                    }
                }
                ClientMessage::Drawings { round, drawings } => {
                    if round < 0 || !drawings_are_valid(&drawings) {
                        return;
                    }
                    room.drawing_round = round;
                    room.drawings = drawings.clone();
                    if drawings.is_empty() {
                        ServerEvent::DrawingsCleared { round }
                    } else {
                        ServerEvent::Drawings { round, drawings }
                    }
                }
                ClientMessage::ClearDrawings { round } => {
                    if round < 0 {
                        return;
                    }
                    room.drawing_round = round;
                    room.drawings.clear();
                    ServerEvent::DrawingsCleared { round }
                }
                ClientMessage::Ping { ping } => {
                    if !ping_is_valid(&ping) {
                        return;
                    }
                    push_ping(&mut room.pings, ping.clone());
                    ServerEvent::Ping { ping }
                }
            };
            Some((room.events.clone(), event))
        };
        if let Some((events, event)) = outgoing {
            let _ = events.send(encode(&event));
        }
    }

    pub async fn evict_idle(&self) -> usize {
        let now = Instant::now();
        let doomed = {
            let mut guard = self.inner.lock().await;
            let ttl = guard.idle_ttl;
            let ids: Vec<Uuid> = guard
                .rooms
                .iter()
                .filter(|(_, room)| now.saturating_duration_since(room.last_activity) >= ttl)
                .map(|(id, _)| *id)
                .collect();
            let mut removed = Vec::with_capacity(ids.len());
            for id in ids {
                if let Some(room) = guard.rooms.remove(&id) {
                    guard.total_payload_bytes =
                        guard.total_payload_bytes.saturating_sub(room.payload_len());
                    removed.push(room);
                }
            }
            removed
        };
        let count = doomed.len();
        for room in doomed {
            tracing::info!(room_id = %room.id, "evicting idle live room");
            publish(&room, &ServerEvent::RoomClosed { reason: "idle" });
        }
        count
    }
}

fn publish(room: &Room, event: &ServerEvent) {
    let _ = room.events.send(encode(event));
}

fn encode(event: &ServerEvent) -> Arc<str> {
    serde_json::to_string(event)
        .unwrap_or_else(|_| "{\"kind\":\"room_closed\",\"reason\":\"closed\"}".to_string())
        .into()
}

fn sweep_every(ttl: Duration) -> Duration {
    let quarter = ttl / 4;
    let min = Duration::from_millis(REAPER_MIN_INTERVAL_MS);
    let max = Duration::from_secs(REAPER_MAX_INTERVAL_SECS);
    quarter.clamp(min, max)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config(payload_mb: u64, total_mb: u64, idle: Duration) -> Config {
        Config::from_map(|key| match key {
            "DATABASE_URL" => {
                Some("postgres://cs2analyzer:cs2analyzer@localhost/cs2analyzer".into())
            }
            "SESSION_SECRET" => Some("0123456789abcdef0123456789abcdef".into()),
            "PUBLIC_BASE_URL" => Some("http://localhost:8080".into()),
            "FRONTEND_ORIGIN" => Some("http://localhost:5173".into()),
            "MAX_ROOM_PAYLOAD_MB" => Some(payload_mb.to_string()),
            "MAX_TOTAL_RAM_MB" => Some(total_mb.to_string()),
            "ROOM_IDLE_TTL_MS" => Some(idle.as_millis().to_string()),
            _ => None,
        })
        .expect("config")
    }

    #[tokio::test]
    async fn close_drops_payload_accounting() {
        let store = RoomStore::new(&config(1, 1, Duration::from_secs(60)));
        let room = store
            .create(
                "76561198000000001",
                "Host",
                RoomVisibility::Link,
                None,
                "de_mirage".into(),
                "A vs B".into(),
            )
            .await;
        let payload = Bytes::from(vec![7_u8; 1000]);
        store
            .put_payload(room.id, "76561198000000001", payload)
            .await
            .expect("put");
        assert_eq!(store.total_payload_bytes().await, 1000);
        store
            .close(room.id, "76561198000000001")
            .await
            .expect("close");
        assert_eq!(store.total_payload_bytes().await, 0);
        assert!(store.payload(room.id).await.is_none());
    }

    #[tokio::test]
    async fn rejects_a_room_over_the_payload_cap_and_the_global_cap() {
        let store = RoomStore::new(&config(1, 1, Duration::from_secs(60)));
        let room = store
            .create(
                "host",
                "Host",
                RoomVisibility::Link,
                None,
                "de_mirage".into(),
                "A vs B".into(),
            )
            .await;
        let too_big = Bytes::from(vec![1_u8; 1024 * 1024 + 1]);
        let err = store
            .put_payload(room.id, "host", too_big)
            .await
            .expect_err("too big");
        assert!(matches!(err, AppError::PayloadTooLarge));

        let first = Bytes::from(vec![1_u8; 700 * 1024]);
        store
            .put_payload(room.id, "host", first)
            .await
            .expect("first");
        let other = store
            .create(
                "host",
                "Host",
                RoomVisibility::Link,
                None,
                "de_mirage".into(),
                "C vs D".into(),
            )
            .await;
        let second = Bytes::from(vec![2_u8; 700 * 1024]);
        let err = store
            .put_payload(other.id, "host", second)
            .await
            .expect_err("total");
        assert!(matches!(err, AppError::InsufficientStorage));
        assert_eq!(store.total_payload_bytes().await, 700 * 1024);
    }

    #[tokio::test]
    async fn idle_eviction_frees_ram_and_notifies() {
        let store = RoomStore::new(&config(1, 1, Duration::from_millis(50)));
        let room = store
            .create(
                "host",
                "Host",
                RoomVisibility::Link,
                None,
                "de_nuke".into(),
                "A vs B".into(),
            )
            .await;
        let (_id, mut rx, _snapshot) = store
            .connect(room.id, Some("host".into()), "Host".into(), None, true)
            .await
            .expect("connect");
        store
            .put_payload(room.id, "host", Bytes::from_static(b"demo"))
            .await
            .expect("put");
        tokio::time::sleep(Duration::from_millis(80)).await;
        let removed = store.evict_idle().await;
        assert_eq!(removed, 1);
        assert_eq!(store.total_payload_bytes().await, 0);
        let mut saw_idle = false;
        for _ in 0..4 {
            let message = rx.recv().await.expect("notice");
            if message.contains("\"reason\":\"idle\"") {
                saw_idle = true;
                break;
            }
        }
        assert!(saw_idle);
    }
}
