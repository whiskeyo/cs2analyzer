use std::sync::Arc;

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::response::Response;
use axum::routing::get;
use axum::Extension;
use axum::Router;
use axum_extra::extract::cookie::CookieJar;
use futures_util::{SinkExt, StreamExt};
use tokio::sync::broadcast;
use uuid::Uuid;

use crate::auth::routes::optional_user;
use crate::constants::{MAX_PARTICIPANT_NAME_LEN, MAX_WS_MESSAGE_BYTES};
use crate::error::{AppError, AppResult};
use crate::origin::origin_is_allowed;
use crate::request_id::RequestLog;
use crate::rooms::access::ensure_room_access;
use crate::rooms::protocol::ClientMessage;
use crate::AppState;

pub fn routes() -> Router<AppState> {
    Router::new().route("/ws/rooms/{id}", get(upgrade))
}

async fn upgrade(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    headers: HeaderMap,
    jar: CookieJar,
    log: Option<Extension<RequestLog>>,
    ws: WebSocketUpgrade,
) -> AppResult<Response> {
    let origin = headers
        .get(axum::http::header::ORIGIN)
        .and_then(|value| value.to_str().ok());
    if !origin_is_allowed(origin, &state.config.frontend_origin) {
        return Err(AppError::Forbidden);
    }

    let info = ensure_room_access(&state, &jar, id).await?;
    let user = optional_user(&state, &jar).await?;
    if let (Some(Extension(log)), Some(user)) = (log.as_ref(), user.as_ref()) {
        log.set_user_id(&user.steam_id);
    }
    let host = user
        .as_ref()
        .is_some_and(|user| user.steam_id == info.host_steam_id);
    let steam_id = user.as_ref().map(|user| user.steam_id.clone());
    let display_name = clip_name(
        user.as_ref()
            .map(|user| user.display_name.as_str())
            .unwrap_or("Guest"),
    );
    let avatar_url = user.as_ref().and_then(|user| user.avatar_url.clone());
    let request_id = log
        .as_ref()
        .map(|Extension(log)| log.request_id.clone())
        .unwrap_or_default();

    tracing::info!(
        request_id = %request_id,
        room_id = %id,
        host,
        "live room websocket upgrade"
    );

    let store = Arc::clone(&state.rooms);
    let upgrade = ws
        .max_message_size(MAX_WS_MESSAGE_BYTES)
        .max_frame_size(MAX_WS_MESSAGE_BYTES)
        .on_upgrade(move |socket| async move {
            let joined = store
                .connect(id, steam_id, display_name, avatar_url, host)
                .await;
            let Some((connection_id, events, snapshot)) = joined else {
                return;
            };
            tracing::info!(
                request_id = %request_id,
                room_id = %id,
                connection_id = %connection_id,
                host,
                "live room participant connected"
            );
            run_socket(socket, &store, id, connection_id, events, snapshot).await;
            store.disconnect(id, connection_id).await;
            tracing::info!(
                request_id = %request_id,
                room_id = %id,
                connection_id = %connection_id,
                "live room participant disconnected"
            );
        });
    Ok(upgrade)
}

fn clip_name(name: &str) -> String {
    let trimmed = name.trim();
    let name = if trimmed.is_empty() { "Guest" } else { trimmed };
    name.chars().take(MAX_PARTICIPANT_NAME_LEN).collect()
}

async fn run_socket(
    socket: WebSocket,
    store: &crate::rooms::store::RoomStore,
    room_id: Uuid,
    connection_id: Uuid,
    mut events: broadcast::Receiver<Arc<str>>,
    snapshot: Arc<str>,
) {
    let (mut write, mut read) = socket.split();
    let (outbound, mut outbound_rx) = tokio::sync::mpsc::unbounded_channel::<Message>();
    let writer = tokio::spawn(async move {
        while let Some(message) = outbound_rx.recv().await {
            if write.send(message).await.is_err() {
                break;
            }
        }
    });

    if outbound.send(text_message(snapshot.as_ref())).is_err() {
        writer.abort();
        return;
    }

    loop {
        tokio::select! {
            incoming = read.next() => {
                match incoming {
                    Some(Ok(Message::Text(text))) => {
                        if let Ok(message) = serde_json::from_str::<ClientMessage>(text.as_str()) {
                            store.apply_client(room_id, connection_id, message).await;
                        }
                    }
                    Some(Ok(Message::Ping(payload))) => {
                        if outbound.send(Message::Pong(payload)).is_err() {
                            break;
                        }
                    }
                    Some(Ok(Message::Close(_))) | None => break,
                    Some(Ok(_)) => {}
                    Some(Err(_)) => break,
                }
            }
            event = events.recv() => {
                match event {
                    Ok(text) => {
                        let closed = text.contains("\"kind\":\"room_closed\"");
                        if outbound.send(text_message(text.as_ref())).is_err() {
                            break;
                        }
                        if closed {
                            break;
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => {}
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
        }
    }

    drop(outbound);
    let _ = writer.await;
}

fn text_message(text: &str) -> Message {
    Message::Text(text.to_string().into())
}
