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
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::access::{authorize_share, resolve_share, Visibility};
use crate::auth::routes::current_user;
use crate::constants::{MAX_CLIENT_ID_LEN, MAX_MAP_NAME_LEN, MAX_PLAYBOOK_TITLE_LEN};
use crate::db::{log_db, log_sql, DbRows};
use crate::error::{AppError, AppResult};
use crate::ids::is_unique_violation;
use crate::payload::require_object_payload;
use crate::AppState;

const PLAYBOOK_COLUMNS: &str = "id, client_id, owner_steam_id, title, map_name, visibility, team_id, share_slug, payload, version, created_at, updated_at";

const SLUG_ATTEMPTS: usize = 5;

#[derive(Debug, sqlx::FromRow, Serialize)]
struct PlaybookRecord {
    id: Uuid,
    client_id: Option<String>,
    owner_steam_id: String,
    title: String,
    map_name: Option<String>,
    visibility: String,
    team_id: Option<Uuid>,
    share_slug: Option<String>,
    payload: serde_json::Value,
    version: i64,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

impl DbRows for PlaybookRecord {
    fn row_count(&self, _hint: u64) -> u64 {
        1
    }
}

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
    let sql = format!(
        r#"
        SELECT {PLAYBOOK_COLUMNS}
        FROM playbooks
        WHERE owner_steam_id = $1
           OR (
                visibility = 'team'
                AND team_id IN (SELECT team_id FROM team_members WHERE steam_id = $1)
           )
        ORDER BY updated_at DESC, id ASC
        "#
    );
    let playbooks = log_db("read", "playbooks.list", 0, async {
        Ok(sqlx::query_as::<_, PlaybookRecord>(&sql)
            .bind(&user.steam_id)
            .fetch_all(&state.pool)
            .await?)
    })
    .await?;
    Ok(Json(PlaybookList { playbooks }))
}

async fn find_by_client(
    state: &AppState,
    steam_id: &str,
    client_id: &str,
) -> AppResult<Option<PlaybookRecord>> {
    let sql = format!(
        "SELECT {PLAYBOOK_COLUMNS} FROM playbooks WHERE owner_steam_id = $1 AND client_id = $2"
    );
    let row = log_db("read", "playbooks.by_client", 0, async {
        Ok(sqlx::query_as::<_, PlaybookRecord>(&sql)
            .bind(steam_id)
            .bind(client_id)
            .fetch_optional(&state.pool)
            .await?)
    })
    .await?;
    Ok(row)
}

async fn find_by_id(state: &AppState, id: Uuid) -> AppResult<Option<PlaybookRecord>> {
    let sql = format!("SELECT {PLAYBOOK_COLUMNS} FROM playbooks WHERE id = $1");
    let row = log_db("read", "playbooks.by_id", 0, async {
        Ok(sqlx::query_as::<_, PlaybookRecord>(&sql)
            .bind(id)
            .fetch_optional(&state.pool)
            .await?)
    })
    .await?;
    Ok(row)
}

struct PlaybookWrite<'a> {
    state: &'a AppState,
    id: Uuid,
    steam_id: &'a str,
    book: &'a NormalizedBook,
    team_id: Option<Uuid>,
    payload: &'a serde_json::Value,
    existing_slug: Option<String>,
    insert: bool,
}

async fn write_playbook(write: PlaybookWrite<'_>) -> AppResult<PlaybookRecord> {
    let PlaybookWrite {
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
        let result = if insert {
            let sql = format!(
                r#"
                INSERT INTO playbooks (
                    id, client_id, owner_steam_id, title, map_name, visibility, team_id,
                    share_slug, payload, version, created_at, updated_at
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, NOW(), NOW())
                RETURNING {PLAYBOOK_COLUMNS}
                "#
            );
            log_sql("write", "playbooks.insert", 1, async {
                sqlx::query_as::<_, PlaybookRecord>(&sql)
                    .bind(id)
                    .bind(&book.client_id)
                    .bind(steam_id)
                    .bind(&book.title)
                    .bind(&book.map_name)
                    .bind(share.visibility.as_str())
                    .bind(share.team_id)
                    .bind(&share.share_slug)
                    .bind(payload)
                    .fetch_one(&state.pool)
                    .await
            })
            .await
        } else {
            let sql = format!(
                r#"
                UPDATE playbooks
                SET client_id = $2,
                    title = $3,
                    map_name = $4,
                    visibility = $5,
                    team_id = $6,
                    share_slug = $7,
                    payload = $8,
                    version = version + 1,
                    updated_at = NOW()
                WHERE id = $1 AND owner_steam_id = $9
                RETURNING {PLAYBOOK_COLUMNS}
                "#
            );
            log_sql("write", "playbooks.update", 1, async {
                sqlx::query_as::<_, PlaybookRecord>(&sql)
                    .bind(id)
                    .bind(&book.client_id)
                    .bind(&book.title)
                    .bind(&book.map_name)
                    .bind(share.visibility.as_str())
                    .bind(share.team_id)
                    .bind(&share.share_slug)
                    .bind(payload)
                    .bind(steam_id)
                    .fetch_one(&state.pool)
                    .await
            })
            .await
        };
        match result {
            Ok(row) => return Ok(row),
            Err(err) if is_unique_violation(&err) && attempt + 1 < SLUG_ATTEMPTS => continue,
            Err(err) if is_unique_violation(&err) => {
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
        if let Some(existing) = find_by_client(&state, &user.steam_id, client_id).await? {
            let row = write_playbook(PlaybookWrite {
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
    let row = write_playbook(PlaybookWrite {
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
    let Some(existing) = find_by_id(&state, path.id).await? else {
        return Err(AppError::NotFound);
    };
    if existing.owner_steam_id != user.steam_id {
        return Err(AppError::Forbidden);
    }
    let row = write_playbook(PlaybookWrite {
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
    let Some(existing) = find_by_id(&state, path.id).await? else {
        return Err(AppError::NotFound);
    };
    if existing.owner_steam_id != user.steam_id {
        return Err(AppError::Forbidden);
    }
    log_db("write", "playbooks.delete", 1, async {
        sqlx::query("DELETE FROM playbooks WHERE id = $1 AND owner_steam_id = $2")
            .bind(path.id)
            .bind(&user.steam_id)
            .execute(&state.pool)
            .await?;
        Ok(())
    })
    .await?;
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
    let sql = format!("SELECT {PLAYBOOK_COLUMNS} FROM playbooks WHERE share_slug = $1");
    let row = log_db("read", "playbooks.shared", 0, async {
        Ok(sqlx::query_as::<_, PlaybookRecord>(&sql)
            .bind(slug)
            .fetch_optional(&state.pool)
            .await?)
    })
    .await?;
    let Some(row) = row else {
        return Err(AppError::NotFound);
    };
    authorize_share(&state, &jar, &row.visibility, row.team_id).await?;
    Ok(Json(row))
}
