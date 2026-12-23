//! Playbook sync.
//!
//! `payload` round-trips the browser document:
//! `{ "playbook": Playbook, "images": { "<id>": "data:image/..." } }`.
//! `Playbook` includes strat pages and photo `title` / `description`.
//! Image bytes are optional data URLs inside `images` so a shared book can be
//! imported without the original browser. The `.dem` is never involved.

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::routing::{get, put};
use axum::Json;
use axum::Router;
use axum_extra::extract::cookie::CookieJar;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::access::{authorize_share, resolve_share, Visibility};
use crate::auth::routes::current_user;
use crate::constants::{MAX_CLIENT_ID_LEN, MAX_MAP_NAME_LEN, MAX_PLAYBOOK_TITLE_LEN};
use crate::error::{AppError, AppResult};
use crate::payload::require_object_payload;
use crate::store::{PlaybookRecord, PlaybookWrite, StoreWriteError};
use crate::AppState;

const SLUG_ATTEMPTS: usize = 5;

#[derive(Serialize)]
struct PlaybookList {
    playbooks: Vec<PlaybookRecord>,
}

#[derive(Deserialize)]
struct PlaybookBody {
    title: String,
    map_name: Option<String>,
    payload: serde_json::Value,
    visibility: String,
    team_id: Option<Uuid>,
    client_id: Option<String>,
}

#[derive(Deserialize)]
struct IdPath {
    id: Uuid,
}

#[derive(Deserialize)]
struct SlugPath {
    share_slug: String,
}

struct NormalizedBook {
    title: String,
    map_name: Option<String>,
    client_id: Option<String>,
    visibility: Visibility,
}

pub fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/api/v1/playbooks",
            get(list_playbooks).post(create_playbook),
        )
        .route(
            "/api/v1/playbooks/{id}",
            put(update_playbook).delete(delete_playbook),
        )
        .route(
            "/api/v1/shared/playbooks/{share_slug}",
            get(shared_playbook),
        )
}

fn normalize(body: &PlaybookBody) -> AppResult<NormalizedBook> {
    let title = body.title.trim();
    if title.is_empty() || title.len() > MAX_PLAYBOOK_TITLE_LEN {
        return Err(AppError::BadRequest(
            "title must be 1 to 120 characters".to_string(),
        ));
    }
    let map_name = match body.map_name.as_deref() {
        Some(value) => {
            let value = value.trim();
            if value.is_empty() {
                None
            } else if value.len() > MAX_MAP_NAME_LEN {
                return Err(AppError::BadRequest("map_name is too long".to_string()));
            } else {
                Some(value.to_string())
            }
        }
        None => None,
    };
    let client_id = match body.client_id.as_deref() {
        Some(value) => {
            let value = value.trim();
            if value.is_empty() {
                None
            } else if value.len() > MAX_CLIENT_ID_LEN {
                return Err(AppError::BadRequest("client_id is too long".to_string()));
            } else {
                Some(value.to_string())
            }
        }
        None => None,
    };
    require_object_payload(&body.payload)?;
    Ok(NormalizedBook {
        title: title.to_string(),
        map_name,
        client_id,
        visibility: Visibility::parse(&body.visibility)?,
    })
}

async fn list_playbooks(
    State(state): State<AppState>,
    jar: CookieJar,
) -> AppResult<Json<PlaybookList>> {
    let user = current_user(&state, &jar).await?;
    let playbooks = state.store.list_playbooks(&user.steam_id).await?;
    Ok(Json(PlaybookList { playbooks }))
}

struct WriteArgs<'a> {
    state: &'a AppState,
    id: Uuid,
    steam_id: &'a str,
    book: &'a NormalizedBook,
    team_id: Option<Uuid>,
    payload: &'a serde_json::Value,
    existing_slug: Option<String>,
    insert: bool,
}

async fn write_playbook(write: WriteArgs<'_>) -> AppResult<PlaybookRecord> {
    let WriteArgs {
        state,
        id,
        steam_id,
        book,
        team_id,
        payload,
        existing_slug,
        insert,
    } = write;
    for attempt in 0..SLUG_ATTEMPTS {
        let slug_seed = if attempt == 0 {
            existing_slug.clone()
        } else {
            None
        };
        let share = resolve_share(state, steam_id, book.visibility, team_id, slug_seed).await?;
        let row = PlaybookWrite {
            id,
            client_id: book.client_id.clone(),
            owner_steam_id: steam_id.to_string(),
            title: book.title.clone(),
            map_name: book.map_name.clone(),
            visibility: share.visibility.as_str().to_string(),
            team_id: share.team_id,
            share_slug: share.share_slug,
            payload: payload.clone(),
        };
        let result = if insert {
            state.store.insert_playbook(row).await
        } else {
            state.store.update_playbook(row).await
        };
        match result {
            Ok(record) => return Ok(record),
            Err(StoreWriteError::UniqueViolation) if attempt + 1 < SLUG_ATTEMPTS => continue,
            Err(StoreWriteError::UniqueViolation) => {
                return Err(AppError::BadRequest(
                    "client_id is already used".to_string(),
                ));
            }
            Err(err) => return Err(err.into()),
        }
    }
    Err(AppError::Internal(
        "could not allocate a share slug".to_string(),
    ))
}

async fn create_playbook(
    State(state): State<AppState>,
    jar: CookieJar,
    Json(body): Json<PlaybookBody>,
) -> AppResult<(StatusCode, Json<PlaybookRecord>)> {
    let user = current_user(&state, &jar).await?;
    let book = normalize(&body)?;
    if let Some(client_id) = book.client_id.as_deref() {
        if let Some(existing) = state
            .store
            .playbook_by_client(&user.steam_id, client_id)
            .await?
        {
            let row = write_playbook(WriteArgs {
                state: &state,
                id: existing.id,
                steam_id: &user.steam_id,
                book: &book,
                team_id: body.team_id,
                payload: &body.payload,
                existing_slug: existing.share_slug,
                insert: false,
            })
            .await?;
            return Ok((StatusCode::OK, Json(row)));
        }
    }
    let row = write_playbook(WriteArgs {
        state: &state,
        id: Uuid::new_v4(),
        steam_id: &user.steam_id,
        book: &book,
        team_id: body.team_id,
        payload: &body.payload,
        existing_slug: None,
        insert: true,
    })
    .await?;
    Ok((StatusCode::CREATED, Json(row)))
}

async fn update_playbook(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(path): Path<IdPath>,
    Json(body): Json<PlaybookBody>,
) -> AppResult<Json<PlaybookRecord>> {
    let user = current_user(&state, &jar).await?;
    let book = normalize(&body)?;
    let Some(existing) = state.store.playbook_by_id(path.id).await? else {
        return Err(AppError::NotFound);
    };
    if existing.owner_steam_id != user.steam_id {
        return Err(AppError::Forbidden);
    }
    let row = write_playbook(WriteArgs {
        state: &state,
        id: existing.id,
        steam_id: &user.steam_id,
        book: &book,
        team_id: body.team_id,
        payload: &body.payload,
        existing_slug: existing.share_slug,
        insert: false,
    })
    .await?;
    Ok(Json(row))
}

async fn delete_playbook(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(path): Path<IdPath>,
) -> AppResult<StatusCode> {
    let user = current_user(&state, &jar).await?;
    let Some(existing) = state.store.playbook_by_id(path.id).await? else {
        return Err(AppError::NotFound);
    };
    if existing.owner_steam_id != user.steam_id {
        return Err(AppError::Forbidden);
    }
    state.store.delete_playbook(path.id, &user.steam_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn shared_playbook(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(path): Path<SlugPath>,
) -> AppResult<Json<PlaybookRecord>> {
    let slug = path.share_slug.trim();
    if slug.is_empty() {
        return Err(AppError::NotFound);
    }
    let Some(row) = state.store.playbook_by_slug(slug).await? else {
        return Err(AppError::NotFound);
    };
    authorize_share(&state, &jar, &row.visibility, row.team_id).await?;
    Ok(Json(row))
}
