#![allow(dead_code, clippy::expect_used, clippy::unwrap_used)]

use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use cs2analyzer_server::config::Config;
use cs2analyzer_server::{connect_and_migrate, router, AppState};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use sqlx::postgres::PgConnection;
use sqlx::Connection;
use tower::ServiceExt;

pub const DB_ADVISORY_LOCK: i64 = 7_654_321_098;
pub const SESSION_SECRET: &str = "0123456789abcdef0123456789abcdef";
pub const FRONTEND_ORIGIN: &str = "http://localhost:5173";
pub const PUBLIC_BASE_URL: &str = "http://localhost:8080";
pub const USER_A: &str = "76561198000000001";
pub const USER_B: &str = "76561198000000002";
pub const USER_C: &str = "76561198000000003";

pub struct DbLock {
    _conn: PgConnection,
}

impl DbLock {
    async fn acquire(database_url: &str) -> Self {
        let mut conn = PgConnection::connect(database_url)
            .await
            .expect("lock connection");
        sqlx::query("SELECT pg_advisory_lock($1)")
            .bind(DB_ADVISORY_LOCK)
            .execute(&mut conn)
            .await
            .expect("advisory lock");
        Self { _conn: conn }
    }
}

pub fn database_url() -> Option<String> {
    std::env::var("DATABASE_URL")
        .ok()
        .filter(|value| !value.is_empty())
}

pub async fn setup() -> Option<(axum::Router, DbLock)> {
    setup_with(&[]).await
}

pub async fn setup_with(extra: &[(&str, &str)]) -> Option<(axum::Router, DbLock)> {
    let database_url = database_url()?;
    let lock = DbLock::acquire(&database_url).await;
    let config = Config::from_map(|key| {
        if let Some((_, value)) = extra.iter().find(|(name, _)| *name == key) {
            return Some((*value).to_string());
        }
        match key {
            "DATABASE_URL" => Some(database_url.clone()),
            "SESSION_SECRET" => Some(SESSION_SECRET.to_string()),
            "PUBLIC_BASE_URL" => Some(PUBLIC_BASE_URL.to_string()),
            "FRONTEND_ORIGIN" => Some(FRONTEND_ORIGIN.to_string()),
            "DEV_AUTH_BYPASS" => Some("true".to_string()),
            "BIND_ADDR" => Some("127.0.0.1:0".to_string()),
            _ => None,
        }
    })
    .expect("test config");
    let pool = connect_and_migrate(&config).await.expect("database");
    sqlx::query("TRUNCATE sessions, users CASCADE")
        .execute(&pool)
        .await
        .expect("truncate");
    let app = router(AppState::new(config, pool));
    Some((app, lock))
}

pub async fn body_json(response: axum::response::Response) -> Value {
    let bytes = response
        .into_body()
        .collect()
        .await
        .expect("body")
        .to_bytes();
    serde_json::from_slice(&bytes).unwrap_or(Value::Null)
}

pub fn cookie_from(response: &axum::response::Response) -> String {
    response
        .headers()
        .get_all(header::SET_COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .find(|value| value.starts_with("cs2analyzer_session="))
        .and_then(|value| value.split(';').next())
        .expect("session cookie")
        .to_string()
}

pub async fn login(app: &axum::Router, steam_id: &str, name: &str) -> String {
    let response = call(
        app,
        "POST",
        "/api/v1/auth/dev/login",
        None,
        Some(FRONTEND_ORIGIN),
        Some(json!({ "steam_id": steam_id, "display_name": name })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    cookie_from(&response)
}

pub async fn call(
    app: &axum::Router,
    method: &str,
    uri: &str,
    cookie: Option<&str>,
    origin: Option<&str>,
    body: Option<Value>,
) -> axum::response::Response {
    let mut builder = Request::builder().method(method).uri(uri);
    if let Some(cookie) = cookie {
        builder = builder.header(header::COOKIE, cookie);
    }
    if let Some(origin) = origin {
        builder = builder.header(header::ORIGIN, origin);
    }
    let request = if let Some(body) = body {
        builder
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(body.to_string()))
            .expect("request")
    } else {
        builder.body(Body::empty()).expect("request")
    };
    app.clone().oneshot(request).await.expect("response")
}

pub async fn create_team(app: &axum::Router, cookie: &str, name: &str) -> Value {
    let response = call(
        app,
        "POST",
        "/api/v1/teams",
        Some(cookie),
        Some(FRONTEND_ORIGIN),
        Some(json!({ "name": name })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::CREATED);
    body_json(response).await
}
