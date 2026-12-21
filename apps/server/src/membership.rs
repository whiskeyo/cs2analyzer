use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppResult;

pub async fn member_role(
    pool: &PgPool,
    team_id: Uuid,
    steam_id: &str,
) -> AppResult<Option<String>> {
    let role = sqlx::query_scalar::<_, String>(
        "SELECT role FROM team_members WHERE team_id = $1 AND steam_id = $2",
    )
    .bind(team_id)
    .bind(steam_id)
    .fetch_optional(pool)
    .await?;
    Ok(role)
}

pub async fn is_member(pool: &PgPool, team_id: Uuid, steam_id: &str) -> AppResult<bool> {
    Ok(member_role(pool, team_id, steam_id).await?.is_some())
}

pub async fn owner_count(pool: &PgPool, team_id: Uuid) -> AppResult<i64> {
    let count = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM team_members WHERE team_id = $1 AND role = 'owner'",
    )
    .bind(team_id)
    .fetch_one(pool)
    .await?;
    Ok(count)
}
