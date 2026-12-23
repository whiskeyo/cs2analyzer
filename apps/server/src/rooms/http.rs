use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, Path, State};
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::Router;
use axum::{Extension, Json};
use axum_extra::extract::cookie::CookieJar;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::routes::current_user;
use crate::constants::{MAX_MAP_NAME_LEN, MAX_MATCH_LABEL_LEN};
use crate::error::{AppError, AppResult};
use crate::membership::is_member;
use crate::request_id::RequestLog;
use crate::rooms::access::ensure_room_access;
use crate::rooms::store::RoomVisibility;
use crate::AppState;

#[derive(Deserialize)]
struct DemoMetaInput {
    map_name: String,
    match_label: String,
}

#[derive(Deserialize)]
struct CreateRoom {
    visibility: String,
    team_id: Option<Uuid>,
    demo_meta: DemoMetaInput,
}

#[derive(Serialize)]
struct DemoMetaBody {
    map_name: String,
    match_label: String,
    payload_bytes: usize,
}

#[derive(Serialize)]
struct RoomBody {
    id: Uuid,
    visibility: &'static str,
    team_id: Option<Uuid>,
    host_steam_id: String,
    host_display_name: String,
    demo_meta: DemoMetaBody,
    payload_ready: bool,
    participant_count: usize,
}

#[derive(Serialize)]
struct PayloadAck {
    payload_bytes: usize,
}

pub fn routes(max_payload_bytes: usize) -> Router<AppState> {
    Router::new()
        .route("/api/v1/rooms", post(create_room))
        .route("/api/v1/rooms/{id}", get(get_room).delete(delete_room))
        .route(
            "/api/v1/rooms/{id}/payload",
            put(upload_payload)
                .get(download_payload)
                .layer(DefaultBodyLimit::max(max_payload_bytes)),
        )
}

fn log_room(log: &Option<Extension<RequestLog>>, room_id: Option<Uuid>, action: &str) {
    let request_id = log
        .as_ref()
        .map(|Extension(log)| log.request_id.as_str())
        .unwrap_or("");
    match room_id {
        Some(room_id) => tracing::info!(
            request_id,
            room_id = %room_id,
            action,
            "live room"
        ),
        None => tracing::info!(request_id, action, "live room"),
    }
}

async fn create_room(
    State(state): State<AppState>,
    jar: CookieJar,
    log: Option<Extension<RequestLog>>,
    Json(body): Json<CreateRoom>,
) -> AppResult<(StatusCode, Json<RoomBody>)> {
    let user = current_user(&state, &jar).await?;
    if let Some(Extension(log)) = log.as_ref() {
        log.set_user_id(&user.steam_id);
    }
    let visibility = RoomVisibility::parse(&body.visibility)?;
    let (map_name, match_label) = clean_meta(&body.demo_meta)?;
    let team_id = match visibility {
        RoomVisibility::Link => None,
        RoomVisibility::Team => {
            let Some(team_id) = body.team_id else {
                return Err(AppError::BadRequest(
                    "team_id is required when visibility is team".to_string(),
                ));
            };
            let exists = sqlx::query_scalar::<_, i32>("SELECT 1 FROM teams WHERE id = $1")
                .bind(team_id)
                .fetch_optional(&state.pool)
                .await?;
            if exists.is_none() {
                return Err(AppError::BadRequest("unknown team".to_string()));
            }
            if !is_member(&state.pool, team_id, &user.steam_id).await? {
                return Err(AppError::Forbidden);
            }
            Some(team_id)
        }
    };
    let info = state
        .rooms
        .create(
            &user.steam_id,
            &user.display_name,
            visibility,
            team_id,
            map_name,
            match_label,
        )
        .await;
    log_room(&log, Some(info.id), "create");
    Ok((StatusCode::CREATED, Json(room_body(info))))
}

async fn get_room(
    State(state): State<AppState>,
    jar: CookieJar,
    log: Option<Extension<RequestLog>>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<RoomBody>> {
    ensure_room_access(&state, &jar, id).await?;
    log_room(&log, Some(id), "get");
    state.rooms.note_activity(id).await;
    let Some(info) = state.rooms.info(id).await else {
        return Err(AppError::NotFound);
    };
    Ok(Json(room_body(info)))
}

async fn delete_room(
    State(state): State<AppState>,
    jar: CookieJar,
    log: Option<Extension<RequestLog>>,
    Path(id): Path<Uuid>,
) -> AppResult<StatusCode> {
    let user = current_user(&state, &jar).await?;
    if let Some(Extension(log)) = log.as_ref() {
        log.set_user_id(&user.steam_id);
    }
    state.rooms.close(id, &user.steam_id).await?;
    log_room(&log, Some(id), "close");
    Ok(StatusCode::NO_CONTENT)
}

async fn upload_payload(
    State(state): State<AppState>,
    jar: CookieJar,
    log: Option<Extension<RequestLog>>,
    Path(id): Path<Uuid>,
    body: Bytes,
) -> AppResult<Json<PayloadAck>> {
    let user = current_user(&state, &jar).await?;
    if let Some(Extension(log)) = log.as_ref() {
        log.set_user_id(&user.steam_id);
    }
    let payload_bytes = state.rooms.put_payload(id, &user.steam_id, body).await?;
    tracing::info!(
        request_id = log
            .as_ref()
            .map(|Extension(log)| log.request_id.as_str())
            .unwrap_or(""),
        room_id = %id,
        payload_bytes,
        action = "upload_payload",
        "live room"
    );
    Ok(Json(PayloadAck { payload_bytes }))
}

async fn download_payload(
    State(state): State<AppState>,
    jar: CookieJar,
    log: Option<Extension<RequestLog>>,
    Path(id): Path<Uuid>,
) -> AppResult<Response> {
    ensure_room_access(&state, &jar, id).await?;
    let Some(bytes) = state.rooms.payload(id).await else {
        return Err(AppError::NotFound);
    };
    tracing::info!(
        request_id = log
            .as_ref()
            .map(|Extension(log)| log.request_id.as_str())
            .unwrap_or(""),
        room_id = %id,
        payload_bytes = bytes.len(),
        action = "download_payload",
        "live room"
    );
    state.rooms.note_activity(id).await;
    Ok(([(header::CONTENT_TYPE, "application/octet-stream")], bytes).into_response())
}

fn room_body(info: crate::rooms::store::RoomInfo) -> RoomBody {
    RoomBody {
        id: info.id,
        visibility: info.visibility.as_str(),
        team_id: info.team_id,
        host_steam_id: info.host_steam_id,
        host_display_name: info.host_display_name,
        demo_meta: DemoMetaBody {
            map_name: info.map_name,
            match_label: info.match_label,
            payload_bytes: info.payload_bytes,
        },
        payload_ready: info.payload_ready,
        participant_count: info.participant_count,
    }
}

fn clean_meta(meta: &DemoMetaInput) -> AppResult<(String, String)> {
    let map_name = meta.map_name.trim();
    let match_label = meta.match_label.trim();
    if map_name.is_empty() || map_name.len() > MAX_MAP_NAME_LEN {
        return Err(AppError::BadRequest(
            "map_name must be 1 to 64 characters".to_string(),
        ));
    }
    if match_label.is_empty() || match_label.len() > MAX_MATCH_LABEL_LEN {
        return Err(AppError::BadRequest(
            "match_label must be 1 to 160 characters".to_string(),
        ));
    }
    Ok((map_name.to_string(), match_label.to_string()))
}
