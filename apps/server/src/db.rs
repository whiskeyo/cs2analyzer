use std::future::Future;
use std::time::Instant;

use sqlx::PgPool;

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

impl DbRows for u64 {
    fn row_count(&self, _hint: u64) -> u64 {
        1
    }
}

impl DbRows for bool {
    fn row_count(&self, hint: u64) -> u64 {
        hint
    }
}

impl DbRows for sqlx::postgres::PgQueryResult {
    fn row_count(&self, _hint: u64) -> u64 {
        self.rows_affected()
    }
}
