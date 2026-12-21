mod access;
mod http;
mod protocol;
mod store;
mod ws;

use std::sync::Arc;

pub use store::RoomStore;

use crate::config::Config;

pub fn routes(max_payload_bytes: usize) -> axum::Router<crate::AppState> {
    http::routes(max_payload_bytes).merge(ws::routes())
}

pub fn start(config: &Config) -> Arc<RoomStore> {
    let rooms = Arc::new(RoomStore::new(config));
    rooms.spawn_reaper();
    rooms
}
