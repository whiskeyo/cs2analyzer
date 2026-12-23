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
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::access::{authorize_share, resolve_share, Visibility};
use crate::auth::routes::current_user;
use crate::constants::MAX_DEMO_HASH_LEN;
use crate::db::{log_db, log_sql, DbRows};
use crate::error::{AppError, AppResult};
use crate::ids::is_unique_violation;
use crate::payload::require_object_payload;
use crate::AppState;

const NOTE_COLUMNS: &str = "id, demo_hash, owner_steam_id, visibility, team_id, share_slug, payload, version, created_at, updated_at";

const SLUG_ATTEMPTS: usize = 5;

#[derive(Debug, sqlx::FromRow, Serialize)]
struct NoteRecord {
    id: Uuid,
    demo_hash: String,
    owner_steam_id: String,
    visibility: String,
    team_id: Option<Uuid>,
    share_slug: Option<String>,
    payload: serde_json::Value,
    version: i64,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

impl DbRows for NoteRecord {
    fn row_count(&self, _hint: u64) -> u64 {
        1
    }
}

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
    let sql = format!(
        r#"
        SELECT {NOTE_COLUMNS}
        FROM demo_notes
        WHERE (
            owner_steam_id = $1
            OR (
                visibility = 'team'
                AND team_id IN (SELECT team_id FROM team_members WHERE steam_id = $1)
            )
        )
        AND ($2::text IS NULL OR demo_hash = $2)
        ORDER BY updated_at DESC, id ASC
        "#
    );
    let notes = log_db("read", "demo_notes.list", 0, async {
        Ok(sqlx::query_as::<_, NoteRecord>(&sql)
            .bind(&user.steam_id)
            .bind(demo_hash.as_deref())
            .fetch_all(&state.pool)
            .await?)
    })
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
    let sql = format!(
        "SELECT {NOTE_COLUMNS} FROM demo_notes WHERE owner_steam_id = $1 AND demo_hash = $2"
    );
    let note = log_db("read", "demo_notes.by_demo", 0, async {
        Ok(sqlx::query_as::<_, NoteRecord>(&sql)
            .bind(&user.steam_id)
            .bind(demo_hash)
            .fetch_optional(&state.pool)
            .await?)
    })
    .await?;
    note.map(Json).ok_or(AppError::NotFound)
}

async fn load_own(
    state: &AppState,
    steam_id: &str,
    demo_hash: &str,
) -> AppResult<Option<NoteRecord>> {
    let sql = format!(
        "SELECT {NOTE_COLUMNS} FROM demo_notes WHERE owner_steam_id = $1 AND demo_hash = $2"
    );
    let note = log_db("read", "demo_notes.load_own", 0, async {
        Ok(sqlx::query_as::<_, NoteRecord>(&sql)
            .bind(steam_id)
            .bind(demo_hash)
            .fetch_optional(&state.pool)
            .await?)
    })
    .await?;
    Ok(note)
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
    let existing = load_own(&state, &user.steam_id, &demo_hash).await?;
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
        let sql = format!(
            r#"
            INSERT INTO demo_notes (
                id, demo_hash, owner_steam_id, visibility, team_id, share_slug, payload, version, created_at, updated_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, 1, NOW(), NOW())
            ON CONFLICT (owner_steam_id, demo_hash) DO UPDATE
            SET visibility = EXCLUDED.visibility,
                team_id = EXCLUDED.team_id,
                share_slug = EXCLUDED.share_slug,
                payload = EXCLUDED.payload,
                version = demo_notes.version + 1,
                updated_at = NOW()
            RETURNING {NOTE_COLUMNS}
            "#
        );
        let inserted = log_sql("write", "demo_notes.upsert", 1, async {
            sqlx::query_as::<_, NoteRecord>(&sql)
                .bind(Uuid::new_v4())
                .bind(&demo_hash)
                .bind(&user.steam_id)
                .bind(share.visibility.as_str())
                .bind(share.team_id)
                .bind(&share.share_slug)
                .bind(&body.payload)
                .fetch_one(&state.pool)
                .await
        })
        .await;
        match inserted {
            Ok(row) => return Ok(Json(row)),
            Err(err) if is_unique_violation(&err) && attempt + 1 < SLUG_ATTEMPTS => continue,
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
    let owner = log_db("read", "demo_notes.owner", 0, async {
        Ok(
            sqlx::query_scalar::<_, String>("SELECT owner_steam_id FROM demo_notes WHERE id = $1")
                .bind(path.id)
                .fetch_optional(&state.pool)
                .await?,
        )
    })
    .await?;
    let Some(owner) = owner else {
        return Err(AppError::NotFound);
    };
    if owner != user.steam_id {
        return Err(AppError::Forbidden);
    }
    log_db("write", "demo_notes.delete", 1, async {
        sqlx::query("DELETE FROM demo_notes WHERE id = $1 AND owner_steam_id = $2")
            .bind(path.id)
            .bind(&user.steam_id)
            .execute(&state.pool)
            .await?;
        Ok(())
    })
    .await?;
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
    let sql = format!("SELECT {NOTE_COLUMNS} FROM demo_notes WHERE share_slug = $1");
    let note = log_db("read", "demo_notes.shared", 0, async {
        Ok(sqlx::query_as::<_, NoteRecord>(&sql)
            .bind(slug)
            .fetch_optional(&state.pool)
            .await?)
    })
    .await?;
    let Some(note) = note else {
        return Err(AppError::NotFound);
    };
    authorize_share(&state, &jar, &note.visibility, note.team_id).await?;
    Ok(Json(note))
}
