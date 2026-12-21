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
    sqlx::migrate!("./migrations")
        .run(&pool)
        .await
        .map_err(|err| {
            crate::error::AppError::Internal(format!("failed to run migrations: {err}"))
        })?;
    Ok(pool)
}

pub async fn ping(pool: &PgPool) -> AppResult<()> {
    sqlx::query("SELECT 1").execute(pool).await?;
    Ok(())
}

pub async fn upsert_user(
    pool: &PgPool,
    steam_id: &str,
    display_name: &str,
    avatar_url: Option<&str>,
) -> AppResult<User> {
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
}

pub async fn insert_session(pool: &PgPool, token_hash: &str, steam_id: &str) -> AppResult<()> {
    let expires_at: DateTime<Utc> = Utc::now() + Duration::days(SESSION_TTL_DAYS);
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
}

pub async fn user_for_session(pool: &PgPool, token_hash: &str) -> AppResult<Option<User>> {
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
}

pub async fn delete_session(pool: &PgPool, token_hash: &str) -> AppResult<()> {
    sqlx::query("DELETE FROM sessions WHERE token_hash = $1")
        .bind(token_hash)
        .execute(pool)
        .await?;
    Ok(())
}
