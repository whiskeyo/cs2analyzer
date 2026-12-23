#![allow(clippy::expect_used, clippy::unwrap_used)]

use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use cs2analyzer_server::config::Config;
use cs2analyzer_server::{connect_and_migrate, router, AppState};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tokio::sync::Mutex;
use tower::ServiceExt;
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

static DB_LOCK: Mutex<()> = Mutex::const_new(());

const SESSION_SECRET: &str = "0123456789abcdef0123456789abcdef";
const FRONTEND_ORIGIN: &str = "http://localhost:5173";
const PUBLIC_BASE_URL: &str = "http://localhost:8080";
const STEAM_ID: &str = "76561198000000000";

fn database_url() -> Option<String> {
    std::env::var("DATABASE_URL")
        .ok()
        .filter(|value| !value.is_empty())
}

async fn setup(openid_url: &str, bypass: bool) -> Option<(axum::Router, sqlx::PgPool)> {
    setup_with(openid_url, bypass, None, None).await
}

async fn setup_with(
    openid_url: &str,
    bypass: bool,
    steam_api_key: Option<&str>,
    steam_api_base_url: Option<&str>,
) -> Option<(axum::Router, sqlx::PgPool)> {
    let database_url = database_url()?;
    let config = Config::from_map(|key| match key {
        "DATABASE_URL" => Some(database_url.clone()),
        "SESSION_SECRET" => Some(SESSION_SECRET.to_string()),
        "PUBLIC_BASE_URL" => Some(PUBLIC_BASE_URL.to_string()),
        "FRONTEND_ORIGIN" => Some(FRONTEND_ORIGIN.to_string()),
        "STEAM_OPENID_URL" => Some(openid_url.to_string()),
        "STEAM_API_KEY" => steam_api_key.map(ToOwned::to_owned),
        "STEAM_API_BASE_URL" => steam_api_base_url.map(ToOwned::to_owned),
        "DEV_AUTH_BYPASS" => Some(if bypass { "true" } else { "false" }.to_string()),
        "BIND_ADDR" => Some("127.0.0.1:0".to_string()),
        _ => None,
    })
    .expect("test config");
    let pool = connect_and_migrate(&config).await.expect("database");
    sqlx::query("TRUNCATE sessions, users CASCADE")
        .execute(&pool)
        .await
        .expect("truncate");
    let app = router(AppState::new(config, pool.clone()));
    Some((app, pool))
}

async fn body_json(response: axum::response::Response) -> Value {
    let bytes = response
        .into_body()
        .collect()
        .await
        .expect("body")
        .to_bytes();
    serde_json::from_slice(&bytes).unwrap_or(Value::Null)
}

fn cookie_from(response: &axum::response::Response) -> Option<String> {
    response
        .headers()
        .get_all(header::SET_COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .find(|value| value.starts_with("cs2analyzer_session="))
        .and_then(|value| value.split(';').next())
        .map(ToOwned::to_owned)
}

fn signed_callback_query() -> String {
    let params = [
        ("openid.ns", "http://specs.openid.net/auth/2.0"),
        ("openid.mode", "id_res"),
        (
            "openid.op_endpoint",
            "https://steamcommunity.com/openid/login",
        ),
        (
            "openid.claimed_id",
            "https://steamcommunity.com/openid/id/76561198000000000",
        ),
        (
            "openid.identity",
            "https://steamcommunity.com/openid/id/76561198000000000",
        ),
        (
            "openid.return_to",
            "http://localhost:8080/api/v1/auth/steam/callback",
        ),
        ("openid.response_nonce", "2026-12-21T00:00:00Znonce"),
        ("openid.assoc_handle", "1234567890"),
        (
            "openid.signed",
            "op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle",
        ),
        ("openid.sig", "dGVzdHNpZw=="),
    ];
    params
        .iter()
        .map(|(key, value)| format!("{key}={}", urlencoding_lite(value)))
        .collect::<Vec<_>>()
        .join("&")
}

fn urlencoding_lite(value: &str) -> String {
    url::form_urlencoded::byte_serialize(value.as_bytes()).collect()
}

#[tokio::test]
async fn healthz_checks_postgres() {
    let _guard = DB_LOCK.lock().await;
    let Some((app, _)) = setup("http://127.0.0.1:9/openid/login", false).await else {
        eprintln!("skipping healthz_checks_postgres: DATABASE_URL not set");
        return;
    };

    let response = app
        .oneshot(
            Request::builder()
                .uri("/healthz")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);
    let body = body_json(response).await;
    assert_eq!(body["status"], "ok");
}

#[tokio::test]
async fn api_health_is_ok() {
    let _guard = DB_LOCK.lock().await;
    let Some((app, _)) = setup("http://127.0.0.1:9/openid/login", false).await else {
        eprintln!("skipping api_health_is_ok: DATABASE_URL not set");
        return;
    };

    let response = app
        .oneshot(
            Request::builder()
                .uri("/api/v1/health")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);
}

#[tokio::test]
async fn steam_login_redirects_to_openid_provider() {
    let _guard = DB_LOCK.lock().await;
    let mock = MockServer::start().await;
    let openid = format!("{}/openid/login", mock.uri());
    let Some((app, _)) = setup(&openid, false).await else {
        eprintln!("skipping steam_login_redirects_to_openid_provider: DATABASE_URL not set");
        return;
    };

    let response = app
        .oneshot(
            Request::builder()
                .uri("/api/v1/auth/steam/login")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::TEMPORARY_REDIRECT);
    let location = response
        .headers()
        .get(header::LOCATION)
        .and_then(|value| value.to_str().ok())
        .expect("location");
    assert!(location.starts_with(&openid));
    assert!(location.contains("openid.mode=checkid_setup"));
    assert!(location.contains("openid.return_to="));
    assert!(location.contains("openid.realm="));
}

#[tokio::test]
async fn steam_callback_accepts_valid_assertion() {
    let _guard = DB_LOCK.lock().await;
    let mock = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/openid/login"))
        .respond_with(ResponseTemplate::new(200).set_body_string("is_valid:true\n"))
        .mount(&mock)
        .await;
    let openid = format!("{}/openid/login", mock.uri());
    let Some((app, _)) = setup(&openid, false).await else {
        eprintln!("skipping steam_callback_accepts_valid_assertion: DATABASE_URL not set");
        return;
    };

    let response = app
        .oneshot(
            Request::builder()
                .uri(format!(
                    "/api/v1/auth/steam/callback?{}",
                    signed_callback_query()
                ))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::SEE_OTHER);
    let location = response
        .headers()
        .get(header::LOCATION)
        .and_then(|value| value.to_str().ok())
        .expect("location");
    assert_eq!(location, FRONTEND_ORIGIN);
    let cookie = cookie_from(&response).expect("session cookie");
    assert!(cookie.starts_with("cs2analyzer_session="));
    let set_cookie = response
        .headers()
        .get(header::SET_COOKIE)
        .and_then(|value| value.to_str().ok())
        .expect("set-cookie");
    assert!(set_cookie.contains("HttpOnly"));
    assert!(set_cookie.to_ascii_lowercase().contains("samesite=lax"));
    assert!(!set_cookie.to_ascii_lowercase().contains("secure"));
}

#[tokio::test]
async fn steam_callback_rejects_forged_assertion() {
    let _guard = DB_LOCK.lock().await;
    let mock = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/openid/login"))
        .respond_with(ResponseTemplate::new(200).set_body_string("is_valid:false\n"))
        .mount(&mock)
        .await;
    let openid = format!("{}/openid/login", mock.uri());
    let Some((app, _)) = setup(&openid, false).await else {
        eprintln!("skipping steam_callback_rejects_forged_assertion: DATABASE_URL not set");
        return;
    };

    let response = app
        .oneshot(
            Request::builder()
                .uri(format!(
                    "/api/v1/auth/steam/callback?{}",
                    signed_callback_query()
                ))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    assert!(cookie_from(&response).is_none());
}

#[tokio::test]
async fn steam_callback_rejects_missing_fields() {
    let _guard = DB_LOCK.lock().await;
    let Some((app, _)) = setup("http://127.0.0.1:9/openid/login", false).await else {
        eprintln!("skipping steam_callback_rejects_missing_fields: DATABASE_URL not set");
        return;
    };

    let response = app
        .oneshot(
            Request::builder()
                .uri("/api/v1/auth/steam/callback?openid.mode=id_res")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn session_lifecycle_dev_login_me_logout() {
    let _guard = DB_LOCK.lock().await;
    let Some((app, _)) = setup("http://127.0.0.1:9/openid/login", true).await else {
        eprintln!("skipping session_lifecycle_dev_login_me_logout: DATABASE_URL not set");
        return;
    };

    let login = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v1/auth/dev/login")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::ORIGIN, FRONTEND_ORIGIN)
                .body(Body::from(
                    json!({
                        "steam_id": STEAM_ID,
                        "display_name": "Dev Player"
                    })
                    .to_string(),
                ))
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(login.status(), StatusCode::OK);
    let cookie = cookie_from(&login).expect("session cookie");

    let me = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/v1/auth/me")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(me.status(), StatusCode::OK);
    let profile = body_json(me).await;
    assert_eq!(profile["steam_id"], STEAM_ID);
    assert_eq!(profile["display_name"], "Dev Player");
    assert!(profile.get("avatar_url").is_some());
    assert!(profile["avatar_url"].is_null());

    let logout = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v1/auth/logout")
                .header(header::COOKIE, &cookie)
                .header(header::ORIGIN, FRONTEND_ORIGIN)
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(logout.status(), StatusCode::NO_CONTENT);

    let me_after = app
        .oneshot(
            Request::builder()
                .uri("/api/v1/auth/me")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(me_after.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn me_without_session_is_unauthorized() {
    let _guard = DB_LOCK.lock().await;
    let Some((app, _)) = setup("http://127.0.0.1:9/openid/login", false).await else {
        eprintln!("skipping me_without_session_is_unauthorized: DATABASE_URL not set");
        return;
    };

    let response = app
        .oneshot(
            Request::builder()
                .uri("/api/v1/auth/me")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn dev_login_is_absent_when_bypass_disabled() {
    let _guard = DB_LOCK.lock().await;
    let Some((app, _)) = setup("http://127.0.0.1:9/openid/login", false).await else {
        eprintln!("skipping dev_login_is_absent_when_bypass_disabled: DATABASE_URL not set");
        return;
    };

    let response = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v1/auth/dev/login")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    json!({
                        "steam_id": STEAM_ID,
                        "display_name": "Dev Player"
                    })
                    .to_string(),
                ))
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn cors_allows_frontend_origin_with_credentials() {
    let _guard = DB_LOCK.lock().await;
    let Some((app, _)) = setup("http://127.0.0.1:9/openid/login", false).await else {
        eprintln!("skipping cors_allows_frontend_origin_with_credentials: DATABASE_URL not set");
        return;
    };

    let response = app
        .oneshot(
            Request::builder()
                .uri("/api/v1/health")
                .header(header::ORIGIN, FRONTEND_ORIGIN)
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(
        response
            .headers()
            .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
            .and_then(|value| value.to_str().ok()),
        Some(FRONTEND_ORIGIN)
    );
    assert_eq!(
        response
            .headers()
            .get(header::ACCESS_CONTROL_ALLOW_CREDENTIALS)
            .and_then(|value| value.to_str().ok()),
        Some("true")
    );
}

#[tokio::test]
async fn cors_rejects_disallowed_origin() {
    let _guard = DB_LOCK.lock().await;
    let Some((app, _)) = setup("http://127.0.0.1:9/openid/login", false).await else {
        eprintln!("skipping cors_rejects_disallowed_origin: DATABASE_URL not set");
        return;
    };

    let response = app
        .oneshot(
            Request::builder()
                .uri("/api/v1/health")
                .header(header::ORIGIN, "https://evil.example")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
    let allow_origin = response
        .headers()
        .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
        .and_then(|value| value.to_str().ok());
    assert_ne!(allow_origin, Some("https://evil.example"));
    assert_ne!(allow_origin, Some("*"));
}

#[tokio::test]
async fn mutating_route_rejects_foreign_origin() {
    let _guard = DB_LOCK.lock().await;
    let Some((app, _)) = setup("http://127.0.0.1:9/openid/login", true).await else {
        eprintln!("skipping mutating_route_rejects_foreign_origin: DATABASE_URL not set");
        return;
    };

    let response = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v1/auth/logout")
                .header(header::ORIGIN, "https://evil.example")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
}

fn request_id_from(response: &axum::response::Response) -> String {
    response
        .headers()
        .get("x-request-id")
        .and_then(|value| value.to_str().ok())
        .expect("x-request-id")
        .to_string()
}

fn looks_like_uuid(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 36
        && bytes[8] == b'-'
        && bytes[13] == b'-'
        && bytes[18] == b'-'
        && bytes[23] == b'-'
        && value.chars().all(|ch| ch.is_ascii_hexdigit() || ch == '-')
}

#[tokio::test]
async fn generates_request_id_when_header_missing() {
    let _guard = DB_LOCK.lock().await;
    let Some((app, _)) = setup("http://127.0.0.1:9/openid/login", false).await else {
        eprintln!("skipping generates_request_id_when_header_missing: DATABASE_URL not set");
        return;
    };

    let response = app
        .oneshot(
            Request::builder()
                .uri("/api/v1/health")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);
    let request_id = request_id_from(&response);
    assert!(looks_like_uuid(&request_id), "{request_id}");
}

#[tokio::test]
async fn propagates_valid_incoming_request_id() {
    let _guard = DB_LOCK.lock().await;
    let Some((app, _)) = setup("http://127.0.0.1:9/openid/login", false).await else {
        eprintln!("skipping propagates_valid_incoming_request_id: DATABASE_URL not set");
        return;
    };

    let response = app
        .oneshot(
            Request::builder()
                .uri("/api/v1/health")
                .header("x-request-id", "client-req-123")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(request_id_from(&response), "client-req-123");
}

#[tokio::test]
async fn replaces_invalid_incoming_request_id() {
    let _guard = DB_LOCK.lock().await;
    let Some((app, _)) = setup("http://127.0.0.1:9/openid/login", false).await else {
        eprintln!("skipping replaces_invalid_incoming_request_id: DATABASE_URL not set");
        return;
    };

    let response = app
        .oneshot(
            Request::builder()
                .uri("/api/v1/health")
                .header("x-request-id", "bad id with spaces")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);
    let request_id = request_id_from(&response);
    assert_ne!(request_id, "bad id with spaces");
    assert!(looks_like_uuid(&request_id), "{request_id}");
}

#[tokio::test]
async fn cors_exposes_request_id_header() {
    let _guard = DB_LOCK.lock().await;
    let Some((app, _)) = setup("http://127.0.0.1:9/openid/login", false).await else {
        eprintln!("skipping cors_exposes_request_id_header: DATABASE_URL not set");
        return;
    };

    let response = app
        .oneshot(
            Request::builder()
                .uri("/api/v1/health")
                .header(header::ORIGIN, FRONTEND_ORIGIN)
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);
    let exposed = response
        .headers()
        .get(header::ACCESS_CONTROL_EXPOSE_HEADERS)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("");
    assert!(
        exposed
            .to_ascii_lowercase()
            .split(',')
            .any(|part| part.trim() == "x-request-id"),
        "{exposed}"
    );
    assert!(looks_like_uuid(&request_id_from(&response)) || !request_id_from(&response).is_empty());
}

#[tokio::test]
async fn steam_callback_stores_persona_and_avatar() {
    let _guard = DB_LOCK.lock().await;
    let mock = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/openid/login"))
        .respond_with(ResponseTemplate::new(200).set_body_string("is_valid:true\n"))
        .mount(&mock)
        .await;
    Mock::given(method("GET"))
        .and(path("/ISteamUser/GetPlayerSummaries/v2/"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "response": {
                "players": [{
                    "personaname": "Steam Nick",
                    "avatarfull": "https://avatars.example/full.jpg"
                }]
            }
        })))
        .mount(&mock)
        .await;
    let openid = format!("{}/openid/login", mock.uri());
    let Some((app, _)) =
        setup_with(&openid, false, Some("test-steam-key"), Some(&mock.uri())).await
    else {
        eprintln!("skipping steam_callback_stores_persona_and_avatar: DATABASE_URL not set");
        return;
    };

    let callback = app
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!(
                    "/api/v1/auth/steam/callback?{}",
                    signed_callback_query()
                ))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(callback.status(), StatusCode::SEE_OTHER);
    let cookie = cookie_from(&callback).expect("session cookie");

    let me = app
        .oneshot(
            Request::builder()
                .uri("/api/v1/auth/me")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(me.status(), StatusCode::OK);
    let profile = body_json(me).await;
    assert_eq!(profile["steam_id"], STEAM_ID);
    assert_eq!(profile["display_name"], "Steam Nick");
    assert_eq!(profile["avatar_url"], "https://avatars.example/full.jpg");
}

#[tokio::test]
async fn steam_callback_falls_back_when_web_api_fails() {
    let _guard = DB_LOCK.lock().await;
    let mock = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/openid/login"))
        .respond_with(ResponseTemplate::new(200).set_body_string("is_valid:true\n"))
        .mount(&mock)
        .await;
    Mock::given(method("GET"))
        .and(path("/ISteamUser/GetPlayerSummaries/v2/"))
        .respond_with(ResponseTemplate::new(500))
        .mount(&mock)
        .await;
    let openid = format!("{}/openid/login", mock.uri());
    let Some((app, _)) =
        setup_with(&openid, false, Some("test-steam-key"), Some(&mock.uri())).await
    else {
        eprintln!("skipping steam_callback_falls_back_when_web_api_fails: DATABASE_URL not set");
        return;
    };

    let callback = app
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!(
                    "/api/v1/auth/steam/callback?{}",
                    signed_callback_query()
                ))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(callback.status(), StatusCode::SEE_OTHER);
    let cookie = cookie_from(&callback).expect("session cookie");

    let me = app
        .oneshot(
            Request::builder()
                .uri("/api/v1/auth/me")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(me.status(), StatusCode::OK);
    let profile = body_json(me).await;
    assert_eq!(profile["display_name"], STEAM_ID);
    assert!(profile["avatar_url"].is_null());
}

#[tokio::test]
async fn patch_me_updates_display_name() {
    let _guard = DB_LOCK.lock().await;
    let Some((app, _)) = setup("http://127.0.0.1:9/openid/login", true).await else {
        eprintln!("skipping patch_me_updates_display_name: DATABASE_URL not set");
        return;
    };

    let login = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v1/auth/dev/login")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::ORIGIN, FRONTEND_ORIGIN)
                .body(Body::from(
                    json!({
                        "steam_id": STEAM_ID,
                        "display_name": "Dev Player"
                    })
                    .to_string(),
                ))
                .expect("request"),
        )
        .await
        .expect("response");
    let cookie = cookie_from(&login).expect("session cookie");

    let patched = app
        .clone()
        .oneshot(
            Request::builder()
                .method("PATCH")
                .uri("/api/v1/auth/me")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, &cookie)
                .header(header::ORIGIN, FRONTEND_ORIGIN)
                .body(Body::from(
                    json!({ "displayName": "  Custom Nick  " }).to_string(),
                ))
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(patched.status(), StatusCode::OK);
    let updated = body_json(patched).await;
    assert_eq!(updated["steam_id"], STEAM_ID);
    assert_eq!(updated["display_name"], "Custom Nick");
    assert!(updated.get("avatar_url").is_some());

    let me = app
        .oneshot(
            Request::builder()
                .uri("/api/v1/auth/me")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(me.status(), StatusCode::OK);
    let profile = body_json(me).await;
    assert_eq!(profile["display_name"], "Custom Nick");
}

#[tokio::test]
async fn patch_me_requires_session_and_valid_name() {
    let _guard = DB_LOCK.lock().await;
    let Some((app, _)) = setup("http://127.0.0.1:9/openid/login", true).await else {
        eprintln!("skipping patch_me_requires_session_and_valid_name: DATABASE_URL not set");
        return;
    };

    let unauthorized = app
        .clone()
        .oneshot(
            Request::builder()
                .method("PATCH")
                .uri("/api/v1/auth/me")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::ORIGIN, FRONTEND_ORIGIN)
                .body(Body::from(
                    json!({ "displayName": "Custom Nick" }).to_string(),
                ))
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(unauthorized.status(), StatusCode::UNAUTHORIZED);

    let login = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v1/auth/dev/login")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::ORIGIN, FRONTEND_ORIGIN)
                .body(Body::from(
                    json!({
                        "steam_id": STEAM_ID,
                        "display_name": "Dev Player"
                    })
                    .to_string(),
                ))
                .expect("request"),
        )
        .await
        .expect("response");
    let cookie = cookie_from(&login).expect("session cookie");

    let empty = app
        .clone()
        .oneshot(
            Request::builder()
                .method("PATCH")
                .uri("/api/v1/auth/me")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, &cookie)
                .header(header::ORIGIN, FRONTEND_ORIGIN)
                .body(Body::from(json!({ "displayName": "   " }).to_string()))
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(empty.status(), StatusCode::BAD_REQUEST);

    let too_long = "a".repeat(65);
    let long = app
        .clone()
        .oneshot(
            Request::builder()
                .method("PATCH")
                .uri("/api/v1/auth/me")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, &cookie)
                .header(header::ORIGIN, FRONTEND_ORIGIN)
                .body(Body::from(json!({ "displayName": too_long }).to_string()))
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(long.status(), StatusCode::BAD_REQUEST);

    let foreign = app
        .oneshot(
            Request::builder()
                .method("PATCH")
                .uri("/api/v1/auth/me")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, &cookie)
                .header(header::ORIGIN, "https://evil.example")
                .body(Body::from(
                    json!({ "displayName": "Custom Nick" }).to_string(),
                ))
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(foreign.status(), StatusCode::FORBIDDEN);
}
