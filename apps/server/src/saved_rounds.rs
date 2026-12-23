//! Saved round slices. The browser uploads gzip JSON of match metadata plus
//! the chosen rounds. Raw `.dem` bytes are never accepted or stored.

use axum::extract::{DefaultBodyLimit, Path, State};
use axum::http::StatusCode;
use axum::routing::get;
use axum::{Extension, Json, Router};
use axum_extra::extract::cookie::CookieJar;
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::access::{authorize_share, resolve_share, Visibility};
use crate::auth::routes::{current_user, optional_user};
use crate::constants::{
    MAX_MAP_NAME_LEN, MAX_SAVED_ROUND_NUMBERS, MAX_SAVED_ROUND_TITLE_LEN,
    SAVED_ROUND_HTTP_OVERHEAD_BYTES,
};
use crate::db::{log_db, log_sql, DbRows};
use crate::error::{AppError, AppResult};
use crate::ids::is_unique_violation;
use crate::membership::is_member;
use crate::request_id::RequestLog;
use crate::AppState;

const SLUG_ATTEMPTS: usize = 5;
const GZIP_MAGIC: [u8; 2] = [0x1f, 0x8b];

const LIST_COLUMNS: &str =
    "id, owner_id, team_id, visibility, share_slug, title, map_name, round_numbers, created_at, updated_at";
const FULL_COLUMNS: &str = "id, owner_id, team_id, visibility, share_slug, title, map_name, round_numbers, payload_gzip, created_at, updated_at";

#[derive(Debug, sqlx::FromRow, Serialize)]
struct SavedRoundSummary {
    id: Uuid,
    owner_id: String,
    team_id: Option<Uuid>,
    visibility: String,
    share_slug: Option<String>,
    title: String,
    map_name: String,
    round_numbers: Vec<i32>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

impl DbRows for SavedRoundSummary {
    fn row_count(&self, _hint: u64) -> u64 {
        1
    }
}

#[derive(Debug, sqlx::FromRow)]
struct SavedRoundRecord {
    id: Uuid,
    owner_id: String,
    team_id: Option<Uuid>,
    visibility: String,
    share_slug: Option<String>,
    title: String,
    map_name: String,
    round_numbers: Vec<i32>,
    payload_gzip: Vec<u8>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

impl DbRows for SavedRoundRecord {
    fn row_count(&self, _hint: u64) -> u64 {
        1
    }
}

#[derive(Serialize)]
struct SavedRoundList {
    saved_rounds: Vec<SavedRoundSummary>,
}

#[derive(Serialize)]
struct SavedRoundBody {
    id: Uuid,
    owner_id: String,
    team_id: Option<Uuid>,
    visibility: String,
    share_slug: Option<String>,
    title: String,
    map_name: String,
    round_numbers: Vec<i32>,
    payload_gzip: String,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

#[derive(Deserialize)]
struct CreateSavedRound {
    title: String,
    map_name: String,
    round_numbers: Vec<i32>,
    visibility: String,
    team_id: Option<Uuid>,
    payload_gzip: String,
}

#[derive(Deserialize)]
struct IdPath {
    id: Uuid,
}

#[derive(Deserialize)]
struct SlugPath {
    share_slug: String,
}

pub fn routes(max_payload_bytes: usize) -> Router<AppState> {
    let body_limit = max_payload_bytes
        .saturating_mul(2)
        .saturating_add(SAVED_ROUND_HTTP_OVERHEAD_BYTES);
    Router::new()
        .route(
            "/api/v1/saved-rounds",
            get(list_saved_rounds).post(create_saved_round),
        )
        .route(
            "/api/v1/saved-rounds/{id}",
            get(get_saved_round).delete(delete_saved_round),
        )
        .route(
            "/api/v1/shared/rounds/{share_slug}",
            get(shared_saved_round),
        )
        .layer(DefaultBodyLimit::max(body_limit))
}

fn mark_user(log: &Option<Extension<RequestLog>>, steam_id: &str) {
    if let Some(Extension(log)) = log.as_ref() {
        log.set_user_id(steam_id);
    }
}

fn log_saved(log: &Option<Extension<RequestLog>>, action: &str, id: Option<Uuid>) {
    let request_id = log
        .as_ref()
        .map(|Extension(log)| log.request_id.as_str())
        .unwrap_or("");
    match id {
        Some(id) => tracing::info!(request_id, saved_round_id = %id, action, "saved rounds"),
        None => tracing::info!(request_id, action, "saved rounds"),
    }
}

async fn create_saved_round(
    State(state): State<AppState>,
    jar: CookieJar,
    log: Option<Extension<RequestLog>>,
    Json(body): Json<CreateSavedRound>,
) -> AppResult<(StatusCode, Json<SavedRoundBody>)> {
    let user = current_user(&state, &jar).await?;
    mark_user(&log, &user.steam_id);
    let title = clean_title(&body.title)?;
    let map_name = clean_map(&body.map_name)?;
    let round_numbers = clean_rounds(&body.round_numbers)?;
    let payload = decode_payload(&body.payload_gzip, state.config.max_saved_round_bytes)?;
    let visibility = Visibility::parse(&body.visibility)?;

    for attempt in 0..SLUG_ATTEMPTS {
        let share = resolve_share(&state, &user.steam_id, visibility, body.team_id, None).await?;
        let id = Uuid::new_v4();
        let inserted = log_sql("write", "saved_rounds.insert", 1, async {
            sqlx::query_as::<_, SavedRoundRecord>(&format!(
                r#"
                INSERT INTO saved_rounds (
                    id, owner_id, team_id, visibility, share_slug, title, map_name,
                    round_numbers, payload_gzip, created_at, updated_at
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW())
                RETURNING {FULL_COLUMNS}
                "#
            ))
            .bind(id)
            .bind(&user.steam_id)
            .bind(share.team_id)
            .bind(share.visibility.as_str())
            .bind(&share.share_slug)
            .bind(&title)
            .bind(&map_name)
            .bind(&round_numbers)
            .bind(&payload)
            .fetch_one(&state.pool)
            .await
        })
        .await;
        match inserted {
            Ok(row) => {
                log_saved(&log, "create", Some(row.id));
                return Ok((StatusCode::CREATED, Json(record_body(row))));
            }
            Err(err) if is_unique_violation(&err) && attempt + 1 < SLUG_ATTEMPTS => continue,
            Err(err) => return Err(err.into()),
        }
    }
    Err(AppError::Internal(
        "could not allocate a share slug".to_string(),
    ))
}

async fn list_saved_rounds(
    State(state): State<AppState>,
    jar: CookieJar,
    log: Option<Extension<RequestLog>>,
) -> AppResult<Json<SavedRoundList>> {
    let user = current_user(&state, &jar).await?;
    mark_user(&log, &user.steam_id);
    let sql = format!(
        r#"
        SELECT {LIST_COLUMNS}
        FROM saved_rounds
        WHERE owner_id = $1
           OR (
                visibility = 'team'
                AND team_id IN (SELECT team_id FROM team_members WHERE steam_id = $1)
           )
        ORDER BY updated_at DESC, id ASC
        "#
    );
    let saved_rounds = log_db("read", "saved_rounds.list", 0, async {
        Ok(sqlx::query_as::<_, SavedRoundSummary>(&sql)
            .bind(&user.steam_id)
            .fetch_all(&state.pool)
            .await?)
    })
    .await?;
    log_saved(&log, "list", None);
    Ok(Json(SavedRoundList { saved_rounds }))
}

async fn get_saved_round(
    State(state): State<AppState>,
    jar: CookieJar,
    log: Option<Extension<RequestLog>>,
    Path(path): Path<IdPath>,
) -> AppResult<Json<SavedRoundBody>> {
    let user = optional_user(&state, &jar).await?;
    if let Some(user) = user.as_ref() {
        mark_user(&log, &user.steam_id);
    }
    let row = load_full(&state, path.id).await?;
    authorize_saved_round(
        &state,
        user.as_ref().map(|user| user.steam_id.as_str()),
        &row,
    )
    .await?;
    log_saved(&log, "get", Some(row.id));
    Ok(Json(record_body(row)))
}

async fn delete_saved_round(
    State(state): State<AppState>,
    jar: CookieJar,
    log: Option<Extension<RequestLog>>,
    Path(path): Path<IdPath>,
) -> AppResult<StatusCode> {
    let user = current_user(&state, &jar).await?;
    mark_user(&log, &user.steam_id);
    let owner = log_db("read", "saved_rounds.owner", 0, async {
        Ok(
            sqlx::query_scalar::<_, String>("SELECT owner_id FROM saved_rounds WHERE id = $1")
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
    log_db("write", "saved_rounds.delete", 1, async {
        sqlx::query("DELETE FROM saved_rounds WHERE id = $1 AND owner_id = $2")
            .bind(path.id)
            .bind(&user.steam_id)
            .execute(&state.pool)
            .await?;
        Ok(())
    })
    .await?;
    log_saved(&log, "delete", Some(path.id));
    Ok(StatusCode::NO_CONTENT)
}

async fn shared_saved_round(
    State(state): State<AppState>,
    jar: CookieJar,
    log: Option<Extension<RequestLog>>,
    Path(path): Path<SlugPath>,
) -> AppResult<Json<SavedRoundBody>> {
    let slug = path.share_slug.trim();
    if slug.is_empty() {
        return Err(AppError::NotFound);
    }
    let sql = format!("SELECT {FULL_COLUMNS} FROM saved_rounds WHERE share_slug = $1");
    let row = log_db("read", "saved_rounds.shared", 0, async {
        Ok(sqlx::query_as::<_, SavedRoundRecord>(&sql)
            .bind(slug)
            .fetch_optional(&state.pool)
            .await?)
    })
    .await?;
    let Some(row) = row else {
        return Err(AppError::NotFound);
    };
    authorize_share(&state, &jar, &row.visibility, row.team_id).await?;
    log_saved(&log, "shared", Some(row.id));
    Ok(Json(record_body(row)))
}

async fn load_full(state: &AppState, id: Uuid) -> AppResult<SavedRoundRecord> {
    let sql = format!("SELECT {FULL_COLUMNS} FROM saved_rounds WHERE id = $1");
    let row = log_db("read", "saved_rounds.by_id", 0, async {
        Ok(sqlx::query_as::<_, SavedRoundRecord>(&sql)
            .bind(id)
            .fetch_optional(&state.pool)
            .await?)
    })
    .await?;
    row.ok_or(AppError::NotFound)
}

async fn authorize_saved_round(
    state: &AppState,
    steam_id: Option<&str>,
    row: &SavedRoundRecord,
) -> AppResult<()> {
    if steam_id.is_some_and(|steam_id| steam_id == row.owner_id) {
        return Ok(());
    }
    if row.visibility == "link" {
        return Ok(());
    }
    if row.visibility == "team" {
        let Some(team_id) = row.team_id else {
            return Err(AppError::NotFound);
        };
        let Some(steam_id) = steam_id else {
            return Err(AppError::Unauthorized);
        };
        if is_member(&state.pool, team_id, steam_id).await? {
            return Ok(());
        }
        return Err(AppError::Forbidden);
    }
    Err(AppError::NotFound)
}

fn record_body(row: SavedRoundRecord) -> SavedRoundBody {
    SavedRoundBody {
        id: row.id,
        owner_id: row.owner_id,
        team_id: row.team_id,
        visibility: row.visibility,
        share_slug: row.share_slug,
        title: row.title,
        map_name: row.map_name,
        round_numbers: row.round_numbers,
        payload_gzip: BASE64.encode(row.payload_gzip),
        created_at: row.created_at,
        updated_at: row.updated_at,
    }
}

fn clean_title(value: &str) -> AppResult<String> {
    let title = value.trim();
    if title.is_empty() || title.chars().count() > MAX_SAVED_ROUND_TITLE_LEN {
        return Err(AppError::BadRequest(
            "title must be 1 to 120 characters".to_string(),
        ));
    }
    Ok(title.to_string())
}

fn clean_map(value: &str) -> AppResult<String> {
    let map_name = value.trim();
    if map_name.is_empty() || map_name.len() > MAX_MAP_NAME_LEN {
        return Err(AppError::BadRequest(
            "map_name must be 1 to 64 characters".to_string(),
        ));
    }
    Ok(map_name.to_string())
}

fn clean_rounds(values: &[i32]) -> AppResult<Vec<i32>> {
    if values.is_empty() || values.len() > MAX_SAVED_ROUND_NUMBERS {
        return Err(AppError::BadRequest(
            "round_numbers must list 1 to 64 rounds".to_string(),
        ));
    }
    let mut rounds = values.to_vec();
    rounds.sort_unstable();
    rounds.dedup();
    if rounds.iter().any(|round| *round < 0) {
        return Err(AppError::BadRequest(
            "round_numbers must be zero or greater".to_string(),
        ));
    }
    Ok(rounds)
}

fn decode_payload(encoded: &str, max_bytes: usize) -> AppResult<Vec<u8>> {
    let bytes = BASE64
        .decode(encoded.trim())
        .map_err(|_| AppError::BadRequest("payload_gzip must be base64".to_string()))?;
    if bytes.is_empty() {
        return Err(AppError::BadRequest("payload_gzip is empty".to_string()));
    }
    if bytes.len() > max_bytes {
        return Err(AppError::PayloadTooLarge);
    }
    if bytes.len() < 2 || bytes[0] != GZIP_MAGIC[0] || bytes[1] != GZIP_MAGIC[1] {
        return Err(AppError::BadRequest(
            "payload_gzip must be gzip-compressed JSON".to_string(),
        ));
    }
    Ok(bytes)
}
