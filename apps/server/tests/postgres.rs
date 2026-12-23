#![allow(clippy::expect_used, clippy::unwrap_used)]

use std::sync::Arc;

use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use cs2analyzer_server::config::Config;
use cs2analyzer_server::store::{
    NoteWrite, PlaybookWrite, SavedRoundWrite, Store, StoreWriteError,
};
use cs2analyzer_server::{connect_and_migrate, router, AppState, PostgresStore};
use http_body_util::BodyExt;
use serde_json::json;
use sqlx::postgres::PgConnection;
use sqlx::Connection;
use tower::ServiceExt;
use uuid::Uuid;

const DB_ADVISORY_LOCK: i64 = 7_654_321_098;
const SESSION_SECRET: &str = "0123456789abcdef0123456789abcdef";
const FRONTEND_ORIGIN: &str = "http://localhost:5173";
const PUBLIC_BASE_URL: &str = "http://localhost:8080";
const USER_A: &str = "76561198000000001";
const USER_B: &str = "76561198000000002";

struct DbLock {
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

fn database_url() -> Option<String> {
    std::env::var("DATABASE_URL")
        .ok()
        .filter(|value| !value.is_empty())
}

async fn setup() -> Option<(PostgresStore, sqlx::PgPool, DbLock)> {
    let database_url = database_url()?;
    let lock = DbLock::acquire(&database_url).await;
    let config = Config::from_map(|key| match key {
        "DATABASE_URL" => Some(database_url.clone()),
        "SESSION_SECRET" => Some(SESSION_SECRET.to_string()),
        "PUBLIC_BASE_URL" => Some(PUBLIC_BASE_URL.to_string()),
        "FRONTEND_ORIGIN" => Some(FRONTEND_ORIGIN.to_string()),
        "DEV_AUTH_BYPASS" => Some("true".to_string()),
        "BIND_ADDR" => Some("127.0.0.1:0".to_string()),
        _ => None,
    })
    .expect("test config");
    let pool = connect_and_migrate(&config).await.expect("database");
    sqlx::query("TRUNCATE sessions, users CASCADE")
        .execute(&pool)
        .await
        .expect("truncate");
    Some((PostgresStore::new(pool.clone()), pool, lock))
}

fn skip(name: &str) {
    eprintln!("skipping {name}: DATABASE_URL not set");
}

#[tokio::test]
async fn postgres_migrations_create_expected_tables() {
    let Some((_store, pool, _lock)) = setup().await else {
        skip("postgres_migrations_create_expected_tables");
        return;
    };
    for table in [
        "users",
        "sessions",
        "teams",
        "team_members",
        "demo_notes",
        "playbooks",
        "saved_rounds",
    ] {
        let exists: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = $1)",
        )
        .bind(table)
        .fetch_one(&pool)
        .await
        .expect("table lookup");
        assert!(exists, "missing table {table}");
    }
}

#[tokio::test]
async fn postgres_users_sessions_round_trip_and_cascade() {
    let Some((store, pool, _lock)) = setup().await else {
        skip("postgres_users_sessions_round_trip_and_cascade");
        return;
    };
    store.ping().await.expect("ping");
    let user = store
        .upsert_user(USER_A, "Alpha", Some("https://avatars.example/a.png"))
        .await
        .expect("upsert");
    assert_eq!(user.display_name, "Alpha");
    let preserved = store
        .upsert_user_preserving_profile(USER_A, "Fallback")
        .await
        .expect("preserve");
    assert_eq!(preserved.display_name, "Alpha");
    assert_eq!(
        preserved.avatar_url.as_deref(),
        Some("https://avatars.example/a.png")
    );
    let renamed = store
        .update_display_name(USER_A, "Renamed")
        .await
        .expect("rename");
    assert_eq!(renamed.display_name, "Renamed");

    store
        .insert_session("hash-a", USER_A)
        .await
        .expect("session");
    let loaded = store
        .user_for_session("hash-a")
        .await
        .expect("lookup")
        .expect("user");
    assert_eq!(loaded.steam_id, USER_A);
    store
        .delete_session("hash-a")
        .await
        .expect("delete session");
    assert!(store
        .user_for_session("hash-a")
        .await
        .expect("lookup")
        .is_none());

    store
        .insert_session("hash-b", USER_A)
        .await
        .expect("session");
    sqlx::query("DELETE FROM users WHERE steam_id = $1")
        .bind(USER_A)
        .execute(&pool)
        .await
        .expect("delete user");
    assert!(store
        .user_for_session("hash-b")
        .await
        .expect("lookup")
        .is_none());
}

#[tokio::test]
async fn postgres_teams_enforce_unique_invites_and_membership() {
    let Some((store, _pool, _lock)) = setup().await else {
        skip("postgres_teams_enforce_unique_invites_and_membership");
        return;
    };
    store
        .upsert_user(USER_A, "Alpha", None)
        .await
        .expect("user a");
    store
        .upsert_user(USER_B, "Bravo", None)
        .await
        .expect("user b");
    let team_a = Uuid::new_v4();
    store
        .insert_team_with_owner(team_a, "Alpha Team", USER_A, "inviteaaaa")
        .await
        .expect("team a");
    let duplicate = store
        .insert_team_with_owner(Uuid::new_v4(), "Other", USER_B, "inviteaaaa")
        .await;
    assert!(matches!(duplicate, Err(StoreWriteError::UniqueViolation)));

    store.join_team(team_a, USER_B).await.expect("join");
    store.join_team(team_a, USER_B).await.expect("join again");
    assert_eq!(
        store.member_role(team_a, USER_B).await.expect("role"),
        Some("member".to_string())
    );
    let members = store.members_of(team_a).await.expect("members");
    assert_eq!(members.len(), 2);
    let listed = store.list_teams_for_user(USER_B).await.expect("list");
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].member_count, 2);

    store
        .rotate_invite(team_a, USER_A, "invitebbbb")
        .await
        .expect("rotate");
    assert!(store
        .team_by_invite("inviteaaaa")
        .await
        .expect("old invite")
        .is_none());
    assert!(store
        .team_by_invite("invitebbbb")
        .await
        .expect("new invite")
        .is_some());
}

#[tokio::test]
async fn postgres_notes_playbooks_and_saved_rounds_round_trip() {
    let Some((store, pool, _lock)) = setup().await else {
        skip("postgres_notes_playbooks_and_saved_rounds_round_trip");
        return;
    };
    store
        .upsert_user(USER_A, "Alpha", None)
        .await
        .expect("user a");
    store
        .upsert_user(USER_B, "Bravo", None)
        .await
        .expect("user b");
    let team_id = Uuid::new_v4();
    store
        .insert_team_with_owner(team_id, "Share Team", USER_A, "invitecccc")
        .await
        .expect("team");
    store.join_team(team_id, USER_B).await.expect("join");

    let note = store
        .upsert_note(NoteWrite {
            demo_hash: "mirage|1".to_string(),
            owner_steam_id: USER_A.to_string(),
            visibility: "team".to_string(),
            team_id: Some(team_id),
            share_slug: Some("noteslug00000001".to_string()),
            payload: json!({ "schema": 4 }),
        })
        .await
        .expect("note");
    assert_eq!(note.version, 1);
    let updated = store
        .upsert_note(NoteWrite {
            demo_hash: "mirage|1".to_string(),
            owner_steam_id: USER_A.to_string(),
            visibility: "team".to_string(),
            team_id: Some(team_id),
            share_slug: Some("noteslug00000001".to_string()),
            payload: json!({ "schema": 4, "tick": 2 }),
        })
        .await
        .expect("note update");
    assert_eq!(updated.version, 2);
    let slug_clash = store
        .upsert_note(NoteWrite {
            demo_hash: "inferno|1".to_string(),
            owner_steam_id: USER_B.to_string(),
            visibility: "link".to_string(),
            team_id: None,
            share_slug: Some("noteslug00000001".to_string()),
            payload: json!({ "schema": 4 }),
        })
        .await;
    assert!(matches!(slug_clash, Err(StoreWriteError::UniqueViolation)));
    let listed = store
        .list_notes(USER_A, Some("mirage|1"))
        .await
        .expect("list notes");
    assert_eq!(listed.len(), 1);

    let book_id = Uuid::new_v4();
    store
        .insert_playbook(PlaybookWrite {
            id: book_id,
            client_id: Some("local-book".to_string()),
            owner_steam_id: USER_A.to_string(),
            title: "A site".to_string(),
            map_name: Some("de_mirage".to_string()),
            visibility: "team".to_string(),
            team_id: Some(team_id),
            share_slug: Some("bookslug00000001".to_string()),
            payload: json!({ "playbook": {} }),
        })
        .await
        .expect("playbook");
    let client_clash = store
        .insert_playbook(PlaybookWrite {
            id: Uuid::new_v4(),
            client_id: Some("local-book".to_string()),
            owner_steam_id: USER_A.to_string(),
            title: "Copy".to_string(),
            map_name: None,
            visibility: "private".to_string(),
            team_id: None,
            share_slug: None,
            payload: json!({ "playbook": {} }),
        })
        .await;
    assert!(matches!(
        client_clash,
        Err(StoreWriteError::UniqueViolation)
    ));
    let member_books = store.list_playbooks(USER_B).await.expect("member books");
    assert_eq!(member_books.len(), 1);

    let round_id = Uuid::new_v4();
    store
        .insert_saved_round(SavedRoundWrite {
            id: round_id,
            owner_id: USER_A.to_string(),
            team_id: Some(team_id),
            visibility: "team".to_string(),
            share_slug: Some("roundslug0000001".to_string()),
            title: "Executes".to_string(),
            map_name: "de_mirage".to_string(),
            round_numbers: vec![2, 4],
            payload_gzip: vec![0x1f, 0x8b, 0x00],
        })
        .await
        .expect("saved round");
    let loaded = store
        .saved_round_by_id(round_id)
        .await
        .expect("load")
        .expect("row");
    assert_eq!(loaded.round_numbers, vec![2, 4]);
    let member_rounds = store
        .list_saved_rounds(USER_B)
        .await
        .expect("member rounds");
    assert_eq!(member_rounds.len(), 1);

    store
        .delete_team(team_id, USER_A)
        .await
        .expect("delete team");
    let note_after = store
        .note_for_owner_demo(USER_A, "mirage|1", "demo_notes.load_own")
        .await
        .expect("note after")
        .expect("note");
    assert_eq!(note_after.visibility, "private");
    assert!(note_after.team_id.is_none());
    assert!(note_after.share_slug.is_none());
    let book_after = store
        .playbook_by_id(book_id)
        .await
        .expect("book after")
        .expect("book");
    assert_eq!(book_after.visibility, "private");
    assert!(book_after.team_id.is_none());
    let round_after = store
        .saved_round_by_id(round_id)
        .await
        .expect("round after")
        .expect("round");
    assert!(round_after.team_id.is_none());
    assert_eq!(round_after.visibility, "team");

    sqlx::query("DELETE FROM users WHERE steam_id = $1")
        .bind(USER_A)
        .execute(&pool)
        .await
        .expect("cascade user");
    assert!(store
        .note_for_owner_demo(USER_A, "mirage|1", "demo_notes.load_own")
        .await
        .expect("note gone")
        .is_none());
    assert!(store
        .playbook_by_id(book_id)
        .await
        .expect("book gone")
        .is_none());
    assert!(store
        .saved_round_by_id(round_id)
        .await
        .expect("round gone")
        .is_none());
}

#[tokio::test]
async fn postgres_http_login_uses_real_sessions() {
    let Some((_store, pool, _lock)) = setup().await else {
        skip("postgres_http_login_uses_real_sessions");
        return;
    };
    let config = Config::from_map(|key| match key {
        "DATABASE_URL" => database_url(),
        "SESSION_SECRET" => Some(SESSION_SECRET.to_string()),
        "PUBLIC_BASE_URL" => Some(PUBLIC_BASE_URL.to_string()),
        "FRONTEND_ORIGIN" => Some(FRONTEND_ORIGIN.to_string()),
        "DEV_AUTH_BYPASS" => Some("true".to_string()),
        "BIND_ADDR" => Some("127.0.0.1:0".to_string()),
        _ => None,
    })
    .expect("test config");
    let app = router(AppState::new(
        config,
        Arc::new(PostgresStore::new(pool.clone())),
    ));
    let health = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/healthz")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("health");
    assert_eq!(health.status(), StatusCode::OK);

    let login = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v1/auth/dev/login")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::ORIGIN, FRONTEND_ORIGIN)
                .body(Body::from(
                    json!({ "steam_id": USER_A, "display_name": "Alpha" }).to_string(),
                ))
                .expect("request"),
        )
        .await
        .expect("login");
    assert_eq!(login.status(), StatusCode::OK);
    let cookie = login
        .headers()
        .get_all(header::SET_COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .find(|value| value.starts_with("cs2analyzer_session="))
        .and_then(|value| value.split(';').next())
        .expect("cookie")
        .to_string();
    let me = app
        .oneshot(
            Request::builder()
                .uri("/api/v1/auth/me")
                .header(header::COOKIE, cookie)
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("me");
    assert_eq!(me.status(), StatusCode::OK);
    let bytes = me.into_body().collect().await.expect("body").to_bytes();
    let body: serde_json::Value = serde_json::from_slice(&bytes).expect("json");
    assert_eq!(body["steam_id"], USER_A);

    let sessions: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM sessions")
        .fetch_one(&pool)
        .await
        .expect("session count");
    assert_eq!(sessions, 1);
}
