use std::future::Future;
use std::time::Instant;

use chrono::{DateTime, Duration, Utc};
use sqlx::PgPool;

use crate::constants::SESSION_TTL_DAYS;
use crate::error::AppResult;

#[derive(Debug, Clone, sqlx::FromRow, serde::Serialize)]
pub struct User {
    pub steam_id: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
}

pub async fn connect(database_url: &str) -> AppResult<PgPool> {
    let pool = PgPool::connect(database_url).await?;
    log_db("write", "schema.migrate", 0, async {
        sqlx::migrate!("./migrations")
            .run(&pool)
            .await
            .map_err(|err| {
                crate::error::AppError::Internal(format!("failed to run migrations: {err}"))
            })?;
        Ok(())
    })
    .await?;
    Ok(pool)
}

pub async fn ping(pool: &PgPool) -> AppResult<()> {
    log_db("read", "health.ping", 1, async {
        sqlx::query("SELECT 1").execute(pool).await?;
        Ok(())
    })
    .await
}

pub async fn upsert_user(
    pool: &PgPool,
    steam_id: &str,
    display_name: &str,
    avatar_url: Option<&str>,
) -> AppResult<User> {
    log_db("write", "users.upsert", 1, async {
        let user = sqlx::query_as::<_, User>(
            r#"
            INSERT INTO users (steam_id, display_name, avatar_url, created_at, updated_at)
            VALUES ($1, $2, $3, NOW(), NOW())
            ON CONFLICT (steam_id) DO UPDATE
            SET display_name = EXCLUDED.display_name,
                avatar_url = COALESCE(EXCLUDED.avatar_url, users.avatar_url),
                updated_at = NOW()
            RETURNING steam_id, display_name, avatar_url
            "#,
        )
        .bind(steam_id)
        .bind(display_name)
        .bind(avatar_url)
        .fetch_one(pool)
        .await?;
        Ok(user)
    })
    .await
}

/// Insert a fallback profile for a new user, but keep an existing name/avatar
/// when Steam persona data is unavailable.
pub async fn upsert_user_preserving_profile(
    pool: &PgPool,
    steam_id: &str,
    fallback_name: &str,
) -> AppResult<User> {
    log_db("write", "users.upsert_preserving_profile", 1, async {
        let user = sqlx::query_as::<_, User>(
            r#"
            INSERT INTO users (steam_id, display_name, avatar_url, created_at, updated_at)
            VALUES ($1, $2, NULL, NOW(), NOW())
            ON CONFLICT (steam_id) DO UPDATE
            SET updated_at = NOW()
            RETURNING steam_id, display_name, avatar_url
            "#,
        )
        .bind(steam_id)
        .bind(fallback_name)
        .fetch_one(pool)
        .await?;
        Ok(user)
    })
    .await
}

pub async fn update_display_name(
    pool: &PgPool,
    steam_id: &str,
    display_name: &str,
) -> AppResult<User> {
    log_db("write", "users.update_display_name", 1, async {
        let user = sqlx::query_as::<_, User>(
            r#"
            UPDATE users
            SET display_name = $2, updated_at = NOW()
            WHERE steam_id = $1
            RETURNING steam_id, display_name, avatar_url
            "#,
        )
        .bind(steam_id)
        .bind(display_name)
        .fetch_one(pool)
        .await?;
        Ok(user)
    })
    .await
}

pub async fn insert_session(pool: &PgPool, token_hash: &str, steam_id: &str) -> AppResult<()> {
    let expires_at: DateTime<Utc> = Utc::now() + Duration::days(SESSION_TTL_DAYS);
    log_db("write", "sessions.insert", 1, async {
        sqlx::query(
            r#"
            INSERT INTO sessions (token_hash, steam_id, expires_at, created_at)
            VALUES ($1, $2, $3, NOW())
            "#,
        )
        .bind(token_hash)
        .bind(steam_id)
        .bind(expires_at)
        .execute(pool)
        .await?;
        Ok(())
    })
    .await
}

pub async fn user_for_session(pool: &PgPool, token_hash: &str) -> AppResult<Option<User>> {
    log_db("read", "sessions.user_for_session", 0, async {
        let user = sqlx::query_as::<_, User>(
            r#"
            SELECT users.steam_id, users.display_name, users.avatar_url
            FROM sessions
            JOIN users ON users.steam_id = sessions.steam_id
            WHERE sessions.token_hash = $1
              AND sessions.expires_at > NOW()
            "#,
        )
        .bind(token_hash)
        .fetch_optional(pool)
        .await?;
        Ok(user)
    })
    .await
}

pub async fn delete_session(pool: &PgPool, token_hash: &str) -> AppResult<()> {
    log_db("write", "sessions.delete", 0, async {
        sqlx::query("DELETE FROM sessions WHERE token_hash = $1")
            .bind(token_hash)
            .execute(pool)
            .await?;
        Ok(())
    })
    .await
}

pub(crate) async fn log_db<T, F>(
    db_op: &'static str,
    table: &'static str,
    rows_hint: u64,
    fut: F,
) -> AppResult<T>
where
    F: Future<Output = AppResult<T>>,
    T: DbRows,
{
    let started = Instant::now();
    let result = fut.await;
    let duration_ms = started.elapsed().as_millis() as u64;
    match &result {
        Ok(value) => tracing::info!(
            db_op,
            table,
            duration_ms,
            rows = value.row_count(rows_hint),
            status = "ok",
            "db query"
        ),
        Err(_) => tracing::info!(db_op, table, duration_ms, status = "error", "db query"),
    }
    result
}

pub(crate) trait DbRows {
    fn row_count(&self, hint: u64) -> u64;
}

/// Log a query whose caller still needs the raw `sqlx::Error` (unique-violation retries).
pub(crate) async fn log_sql<T, F>(
    db_op: &'static str,
    table: &'static str,
    rows_hint: u64,
    fut: F,
) -> Result<T, sqlx::Error>
where
    F: Future<Output = Result<T, sqlx::Error>>,
    T: DbRows,
{
    let started = Instant::now();
    let result = fut.await;
    let duration_ms = started.elapsed().as_millis() as u64;
    match &result {
        Ok(value) => tracing::info!(
            db_op,
            table,
            duration_ms,
            rows = value.row_count(rows_hint),
            status = "ok",
            "db query"
        ),
        Err(_) => tracing::info!(db_op, table, duration_ms, status = "error", "db query"),
    }
    result
}

impl DbRows for () {
    fn row_count(&self, hint: u64) -> u64 {
        hint
    }
}

impl DbRows for User {
    fn row_count(&self, _hint: u64) -> u64 {
        1
    }
}

impl<T> DbRows for Option<T> {
    fn row_count(&self, _hint: u64) -> u64 {
        u64::from(self.is_some())
    }
}

impl<T> DbRows for Vec<T> {
    fn row_count(&self, _hint: u64) -> u64 {
        self.len() as u64
    }
}

impl DbRows for String {
    fn row_count(&self, _hint: u64) -> u64 {
        1
    }
}

impl DbRows for i32 {
    fn row_count(&self, _hint: u64) -> u64 {
        1
    }
}

impl DbRows for i64 {
    fn row_count(&self, _hint: u64) -> u64 {
        1
    }
}

impl DbRows for sqlx::postgres::PgQueryResult {
    fn row_count(&self, _hint: u64) -> u64 {
        self.rows_affected()
    }
}
