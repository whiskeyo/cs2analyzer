//! Demo notes sync.
//!
//! `payload` is the browser `ReviewProject` document (schema 4): `key`,
//! `fileName`, `mapName`, `tick`, `notes` (round drawings, pieces, bookmarks),
//! `summaryFilter`, `floorMode`, `paletteId`, `color`, and optional
//! `scorecard` / `playerStats` / `fileSizeBytes`. The demo file itself is not
//! stored. `demo_hash` is the client's stable project key
//! (`map|rounds|steam ids|file name`).

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::routing::{delete, get};
use axum::Json;
use axum::Router;
use axum_extra::extract::cookie::CookieJar;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::access::{authorize_share, resolve_share, Visibility};
use crate::auth::routes::current_user;
use crate::constants::MAX_DEMO_HASH_LEN;
use crate::error::{AppError, AppResult};
use crate::payload::require_object_payload;
use crate::store::{NoteRecord, NoteWrite, StoreWriteError};
use crate::AppState;

const SLUG_ATTEMPTS: usize = 5;

#[derive(Serialize)]
struct NoteList {
    notes: Vec<NoteRecord>,
}

#[derive(Deserialize)]
struct NotesQuery {
    demo_hash: Option<String>,
}

#[derive(Deserialize)]
struct DemoPath {
    demo_hash: String,
}

#[derive(Deserialize)]
struct IdPath {
    id: Uuid,
}

#[derive(Deserialize)]
struct SlugPath {
    share_slug: String,
}

#[derive(Deserialize)]
struct UpsertNote {
    payload: serde_json::Value,
    visibility: String,
    team_id: Option<Uuid>,
}

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/v1/notes", get(list_notes))
        .route(
            "/api/v1/notes/by-demo/{demo_hash}",
            get(note_for_demo).put(upsert_note),
        )
        .route("/api/v1/notes/{id}", delete(delete_note))
        .route("/api/v1/shared/notes/{share_slug}", get(shared_note))
}

fn clean_hash(value: &str) -> AppResult<&str> {
    let value = value.trim();
    if value.is_empty() || value.len() > MAX_DEMO_HASH_LEN {
        return Err(AppError::BadRequest("demo_hash is invalid".to_string()));
    }
    Ok(value)
}

async fn list_notes(
    State(state): State<AppState>,
    jar: CookieJar,
    Query(query): Query<NotesQuery>,
) -> AppResult<Json<NoteList>> {
    let user = current_user(&state, &jar).await?;
    let demo_hash = match query.demo_hash.as_deref() {
        Some(value) => Some(clean_hash(value)?.to_string()),
        None => None,
    };
    let notes = state
        .store
        .list_notes(&user.steam_id, demo_hash.as_deref())
        .await?;
    Ok(Json(NoteList { notes }))
}

async fn note_for_demo(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(path): Path<DemoPath>,
) -> AppResult<Json<NoteRecord>> {
    let user = current_user(&state, &jar).await?;
    let demo_hash = clean_hash(&path.demo_hash)?;
    let note = state
        .store
        .note_for_owner_demo(&user.steam_id, demo_hash, "demo_notes.by_demo")
        .await?;
    note.map(Json).ok_or(AppError::NotFound)
}

async fn upsert_note(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(path): Path<DemoPath>,
    Json(body): Json<UpsertNote>,
) -> AppResult<Json<NoteRecord>> {
    let user = current_user(&state, &jar).await?;
    let demo_hash = clean_hash(&path.demo_hash)?.to_string();
    require_object_payload(&body.payload)?;
    let visibility = Visibility::parse(&body.visibility)?;
    let existing = state
        .store
        .note_for_owner_demo(&user.steam_id, &demo_hash, "demo_notes.load_own")
        .await?;
    let existing_slug = existing.as_ref().and_then(|row| row.share_slug.clone());

    for attempt in 0..SLUG_ATTEMPTS {
        let share = resolve_share(
            &state,
            &user.steam_id,
            visibility,
            body.team_id,
            if attempt == 0 {
                existing_slug.clone()
            } else {
                None
            },
        )
        .await?;
        let inserted = state
            .store
            .upsert_note(NoteWrite {
                demo_hash: demo_hash.clone(),
                owner_steam_id: user.steam_id.clone(),
                visibility: share.visibility.as_str().to_string(),
                team_id: share.team_id,
                share_slug: share.share_slug,
                payload: body.payload.clone(),
            })
            .await;
        match inserted {
            Ok(row) => return Ok(Json(row)),
            Err(StoreWriteError::UniqueViolation) if attempt + 1 < SLUG_ATTEMPTS => continue,
            Err(err) => return Err(err.into()),
        }
    }
    Err(AppError::Internal(
        "could not allocate a share slug".to_string(),
    ))
}

async fn delete_note(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(path): Path<IdPath>,
) -> AppResult<StatusCode> {
    let user = current_user(&state, &jar).await?;
    let Some(owner) = state.store.note_owner(path.id).await? else {
        return Err(AppError::NotFound);
    };
    if owner != user.steam_id {
        return Err(AppError::Forbidden);
    }
    state.store.delete_note(path.id, &user.steam_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn shared_note(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(path): Path<SlugPath>,
) -> AppResult<Json<NoteRecord>> {
    let slug = path.share_slug.trim();
    if slug.is_empty() {
        return Err(AppError::NotFound);
    }
    let Some(note) = state.store.note_by_slug(slug).await? else {
        return Err(AppError::NotFound);
    };
    authorize_share(&state, &jar, &note.visibility, note.team_id).await?;
    Ok(Json(note))
}
