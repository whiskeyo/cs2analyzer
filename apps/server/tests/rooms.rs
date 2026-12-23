#![allow(clippy::expect_used, clippy::unwrap_used)]

#[path = "common/mod.rs"]
mod common;

use std::time::Duration;

use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use common::{
    body_json, call, create_team, login, setup, setup_with, FRONTEND_ORIGIN, USER_A, USER_B, USER_C,
};
use futures_util::{SinkExt, StreamExt};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tokio::net::TcpListener;
use tokio_tungstenite::connect_async;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::Message;
use tower::ServiceExt;

fn meta() -> Value {
    json!({
        "map_name": "de_mirage",
        "match_label": "Spirit vs Vitality"
    })
}

async fn call_bytes(
    app: &axum::Router,
    method: &str,
    uri: &str,
    cookie: Option<&str>,
    origin: Option<&str>,
    body: Vec<u8>,
) -> axum::response::Response {
    let mut builder = Request::builder().method(method).uri(uri);
    if let Some(cookie) = cookie {
        builder = builder.header(header::COOKIE, cookie);
    }
    if let Some(origin) = origin {
        builder = builder.header(header::ORIGIN, origin);
    }
    let request = builder
        .header(header::CONTENT_TYPE, "application/octet-stream")
        .body(Body::from(body))
        .expect("request");
    app.clone().oneshot(request).await.expect("response")
}

async fn body_bytes(response: axum::response::Response) -> Vec<u8> {
    response
        .into_body()
        .collect()
        .await
        .expect("body")
        .to_bytes()
        .to_vec()
}

async fn create_room(
    app: &axum::Router,
    cookie: &str,
    visibility: &str,
    team_id: Option<&str>,
) -> Value {
    let response = call(
        app,
        "POST",
        "/api/v1/rooms",
        Some(cookie),
        Some(FRONTEND_ORIGIN),
        Some(json!({
            "visibility": visibility,
            "team_id": team_id,
            "demo_meta": meta(),
        })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::CREATED, "create room");
    body_json(response).await
}

async fn listen(app: axum::Router) -> std::net::SocketAddr {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
    let addr = listener.local_addr().expect("addr");
    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    addr
}

fn ws_request(
    addr: std::net::SocketAddr,
    room_id: &str,
    origin: &str,
    cookie: Option<&str>,
) -> tokio_tungstenite::tungstenite::http::Request<()> {
    let mut request = format!("ws://{addr}/ws/rooms/{room_id}")
        .into_client_request()
        .expect("request");
    request
        .headers_mut()
        .insert(header::ORIGIN, origin.parse().expect("origin"));
    if let Some(cookie) = cookie {
        request
            .headers_mut()
            .insert(header::COOKIE, cookie.parse().expect("cookie"));
    }
    request
}

async fn next_text(
    socket: &mut tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
    >,
) -> Value {
    let deadline = tokio::time::Instant::now() + Duration::from_secs(2);
    loop {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        let message = tokio::time::timeout(remaining, socket.next())
            .await
            .expect("timed out waiting for a room event")
            .expect("socket closed")
            .expect("ws message");
        if let Message::Text(text) = message {
            return serde_json::from_str(text.as_str()).expect("json");
        }
    }
}

async fn until_kind(
    socket: &mut tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
    >,
    kind: &str,
) -> Value {
    for _ in 0..8 {
        let value = next_text(socket).await;
        if value.get("kind").and_then(Value::as_str) == Some(kind) {
            return value;
        }
    }
    panic!("did not receive {kind}");
}

#[tokio::test]
async fn room_lifecycle_round_trips_ram_and_frees_it_on_close() {
    let Some((app, _lock)) = setup().await else {
        eprintln!(
            "skipping room_lifecycle_round_trips_ram_and_frees_it_on_close: DATABASE_URL not set"
        );
        return;
    };
    let host = login(&app, USER_A, "Host").await;
    let other = login(&app, USER_B, "Other").await;

    let anonymous = call(
        &app,
        "POST",
        "/api/v1/rooms",
        None,
        Some(FRONTEND_ORIGIN),
        Some(json!({"visibility": "link", "demo_meta": meta()})),
    )
    .await;
    assert_eq!(anonymous.status(), StatusCode::UNAUTHORIZED);

    let evil = call(
        &app,
        "POST",
        "/api/v1/rooms",
        Some(&host),
        Some("https://evil.example"),
        Some(json!({"visibility": "link", "demo_meta": meta()})),
    )
    .await;
    assert_eq!(evil.status(), StatusCode::FORBIDDEN);

    let created = create_room(&app, &host, "link", None).await;
    let id = created["id"].as_str().expect("id");
    assert_eq!(created["visibility"], "link");
    assert!(created["team_id"].is_null());
    assert_eq!(created["payload_ready"], false);
    assert_eq!(created["participant_count"], 0);

    let missing = call_bytes(
        &app,
        "PUT",
        &format!("/api/v1/rooms/{id}/payload"),
        Some(&other),
        Some(FRONTEND_ORIGIN),
        b"nope".to_vec(),
    )
    .await;
    assert_eq!(missing.status(), StatusCode::FORBIDDEN);

    let payload = b"compressed-demo".to_vec();
    let uploaded = call_bytes(
        &app,
        "PUT",
        &format!("/api/v1/rooms/{id}/payload"),
        Some(&host),
        Some(FRONTEND_ORIGIN),
        payload.clone(),
    )
    .await;
    assert_eq!(uploaded.status(), StatusCode::OK);
    assert_eq!(body_json(uploaded).await["payload_bytes"], payload.len());

    let guest = call(
        &app,
        "GET",
        &format!("/api/v1/rooms/{id}"),
        None,
        None,
        None,
    )
    .await;
    assert_eq!(guest.status(), StatusCode::OK);
    let guest_body = body_json(guest).await;
    assert_eq!(guest_body["payload_ready"], true);
    assert_eq!(guest_body["demo_meta"]["map_name"], "de_mirage");
    assert_eq!(guest_body["host_display_name"], "Host");

    let downloaded = call(
        &app,
        "GET",
        &format!("/api/v1/rooms/{id}/payload"),
        None,
        None,
        None,
    )
    .await;
    assert_eq!(downloaded.status(), StatusCode::OK);
    assert_eq!(body_bytes(downloaded).await, payload);

    let denied = call(
        &app,
        "DELETE",
        &format!("/api/v1/rooms/{id}"),
        Some(&other),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(denied.status(), StatusCode::FORBIDDEN);

    let closed = call(
        &app,
        "DELETE",
        &format!("/api/v1/rooms/{id}"),
        Some(&host),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(closed.status(), StatusCode::NO_CONTENT);
    let gone = call(
        &app,
        "GET",
        &format!("/api/v1/rooms/{id}"),
        None,
        None,
        None,
    )
    .await;
    assert_eq!(gone.status(), StatusCode::NOT_FOUND);
    let gone_payload = call(
        &app,
        "GET",
        &format!("/api/v1/rooms/{id}/payload"),
        None,
        None,
        None,
    )
    .await;
    assert_eq!(gone_payload.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn payload_and_total_ram_limits() {
    let Some((app, _lock)) =
        setup_with(&[("MAX_ROOM_PAYLOAD_MB", "1"), ("MAX_TOTAL_RAM_MB", "1")]).await
    else {
        eprintln!("skipping payload_and_total_ram_limits: DATABASE_URL not set");
        return;
    };
    let host = login(&app, USER_A, "Host").await;
    let first = create_room(&app, &host, "link", None).await;
    let first_id = first["id"].as_str().expect("id");
    let too_big = vec![9_u8; 1024 * 1024 + 8];
    let rejected = call_bytes(
        &app,
        "PUT",
        &format!("/api/v1/rooms/{first_id}/payload"),
        Some(&host),
        Some(FRONTEND_ORIGIN),
        too_big,
    )
    .await;
    assert_eq!(rejected.status(), StatusCode::PAYLOAD_TOO_LARGE);

    let chunk = vec![3_u8; 700 * 1024];
    let ok = call_bytes(
        &app,
        "PUT",
        &format!("/api/v1/rooms/{first_id}/payload"),
        Some(&host),
        Some(FRONTEND_ORIGIN),
        chunk.clone(),
    )
    .await;
    assert_eq!(ok.status(), StatusCode::OK);

    let second = create_room(&app, &host, "link", None).await;
    let second_id = second["id"].as_str().expect("id");
    let full = call_bytes(
        &app,
        "PUT",
        &format!("/api/v1/rooms/{second_id}/payload"),
        Some(&host),
        Some(FRONTEND_ORIGIN),
        chunk.clone(),
    )
    .await;
    assert_eq!(full.status(), StatusCode::INSUFFICIENT_STORAGE);

    let closed = call(
        &app,
        "DELETE",
        &format!("/api/v1/rooms/{first_id}"),
        Some(&host),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(closed.status(), StatusCode::NO_CONTENT);
    let freed = call_bytes(
        &app,
        "PUT",
        &format!("/api/v1/rooms/{second_id}/payload"),
        Some(&host),
        Some(FRONTEND_ORIGIN),
        chunk,
    )
    .await;
    assert_eq!(freed.status(), StatusCode::OK);
}

#[tokio::test]
async fn payload_route_accepts_a_body_past_the_default_two_megabyte_limit() {
    let Some((app, _lock)) =
        setup_with(&[("MAX_ROOM_PAYLOAD_MB", "4"), ("MAX_TOTAL_RAM_MB", "4")]).await
    else {
        eprintln!("skipping payload_route_accepts_a_body_past_the_default_two_megabyte_limit: DATABASE_URL not set");
        return;
    };
    let host = login(&app, USER_A, "Host").await;
    let room = create_room(&app, &host, "link", None).await;
    let id = room["id"].as_str().expect("id");
    let payload = vec![5_u8; 3 * 1024 * 1024];
    let uploaded = call_bytes(
        &app,
        "PUT",
        &format!("/api/v1/rooms/{id}/payload"),
        Some(&host),
        Some(FRONTEND_ORIGIN),
        payload.clone(),
    )
    .await;
    assert_eq!(uploaded.status(), StatusCode::OK);
    let downloaded = call(
        &app,
        "GET",
        &format!("/api/v1/rooms/{id}/payload"),
        None,
        None,
        None,
    )
    .await;
    assert_eq!(downloaded.status(), StatusCode::OK);
    assert_eq!(body_bytes(downloaded).await, payload);
}

#[tokio::test]
async fn link_room_is_public_and_team_room_requires_a_member() {
    let Some((app, _lock)) = setup().await else {
        eprintln!(
            "skipping link_room_is_public_and_team_room_requires_a_member: DATABASE_URL not set"
        );
        return;
    };
    let host = login(&app, USER_A, "Host").await;
    let member = login(&app, USER_B, "Member").await;
    let outsider = login(&app, USER_C, "Outsider").await;
    let team = create_team(&app, &host, "Live Team").await;
    let team_id = team["id"].as_str().expect("team");
    let invite = team["invite_code"].as_str().expect("invite");
    let joined = call(
        &app,
        "POST",
        "/api/v1/teams/join",
        Some(&member),
        Some(FRONTEND_ORIGIN),
        Some(json!({ "invite_code": invite })),
    )
    .await;
    assert_eq!(joined.status(), StatusCode::OK);

    let missing_team = call(
        &app,
        "POST",
        "/api/v1/rooms",
        Some(&host),
        Some(FRONTEND_ORIGIN),
        Some(json!({"visibility": "team", "demo_meta": meta()})),
    )
    .await;
    assert_eq!(missing_team.status(), StatusCode::BAD_REQUEST);

    let forbidden = call(
        &app,
        "POST",
        "/api/v1/rooms",
        Some(&outsider),
        Some(FRONTEND_ORIGIN),
        Some(json!({"visibility": "team", "team_id": team_id, "demo_meta": meta()})),
    )
    .await;
    assert_eq!(forbidden.status(), StatusCode::FORBIDDEN);

    let room = create_room(&app, &host, "team", Some(team_id)).await;
    let id = room["id"].as_str().expect("id");
    let payload = b"team-demo".to_vec();
    let uploaded = call_bytes(
        &app,
        "PUT",
        &format!("/api/v1/rooms/{id}/payload"),
        Some(&host),
        Some(FRONTEND_ORIGIN),
        payload.clone(),
    )
    .await;
    assert_eq!(uploaded.status(), StatusCode::OK);

    let guest = call(
        &app,
        "GET",
        &format!("/api/v1/rooms/{id}"),
        None,
        None,
        None,
    )
    .await;
    assert_eq!(guest.status(), StatusCode::UNAUTHORIZED);
    let guest_payload = call(
        &app,
        "GET",
        &format!("/api/v1/rooms/{id}/payload"),
        None,
        None,
        None,
    )
    .await;
    assert_eq!(guest_payload.status(), StatusCode::UNAUTHORIZED);

    let stranger = call(
        &app,
        "GET",
        &format!("/api/v1/rooms/{id}"),
        Some(&outsider),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(stranger.status(), StatusCode::FORBIDDEN);

    let allowed = call(
        &app,
        "GET",
        &format!("/api/v1/rooms/{id}/payload"),
        Some(&member),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(allowed.status(), StatusCode::OK);
    assert_eq!(body_bytes(allowed).await, payload);
}

#[tokio::test]
async fn websocket_rejects_a_foreign_origin_and_syncs_host_events() {
    let Some((app, _lock)) = setup().await else {
        eprintln!("skipping websocket_rejects_a_foreign_origin_and_syncs_host_events: DATABASE_URL not set");
        return;
    };
    let host_cookie = login(&app, USER_A, "Host").await;
    let room = create_room(&app, &host_cookie, "link", None).await;
    let id = room["id"].as_str().expect("id").to_string();
    let addr = listen(app.clone()).await;

    let rejected = connect_async(ws_request(
        addr,
        &id,
        "https://evil.example",
        Some(&host_cookie),
    ))
    .await;
    let err = rejected.expect_err("foreign origin");
    assert!(err.to_string().contains("403"), "{err}");

    let (mut host, _) = connect_async(ws_request(addr, &id, FRONTEND_ORIGIN, Some(&host_cookie)))
        .await
        .expect("host socket");
    let (mut guest, _) = connect_async(ws_request(addr, &id, FRONTEND_ORIGIN, None))
        .await
        .expect("guest socket");

    let host_snapshot = until_kind(&mut host, "room_snapshot").await;
    assert!(host_snapshot["participants"]
        .as_array()
        .expect("participants")
        .iter()
        .any(|participant| {
            participant["isHost"] == true && participant["displayName"] == "Host"
        }));
    let _guest_snapshot = until_kind(&mut guest, "room_snapshot").await;

    host.send(Message::Text(
        r#"{"kind":"playback","round":2,"tick":3876,"playing":false,"speed":1}"#.into(),
    ))
    .await
    .expect("send playback");
    let playback = until_kind(&mut guest, "playback").await;
    assert_eq!(playback["round"], 2);
    assert_eq!(playback["tick"], 3876);
    assert_eq!(playback["playing"], false);
    assert_eq!(playback["speed"], 1.0);

    host.send(Message::Text(
        r##"{"kind":"drawings","round":2,"drawings":[{"type":"text","color":"#fff","x":0.2,"y":0.3,"text":"hold"}]}"##.into(),
    ))
    .await
    .expect("send drawings");
    let drawings = until_kind(&mut guest, "drawings").await;
    assert_eq!(drawings["round"], 2);
    assert_eq!(drawings["drawings"][0]["text"], "hold");

    host.send(Message::Text(
        r#"{"kind":"ping","ping":{"id":"p1","x":0.5,"y":0.25}}"#.into(),
    ))
    .await
    .expect("send ping");
    let ping = until_kind(&mut guest, "ping").await;
    assert_eq!(ping["ping"]["id"], "p1");

    host.send(Message::Text(
        r#"{"kind":"clear_drawings","round":2}"#.into(),
    ))
    .await
    .expect("clear");
    let cleared = until_kind(&mut guest, "drawings_cleared").await;
    assert_eq!(cleared["round"], 2);

    guest
        .send(Message::Text(
            r#"{"kind":"playback","round":9,"tick":99999,"playing":true,"speed":1}"#.into(),
        ))
        .await
        .expect("guest playback");
    guest
        .send(Message::Text(
            r#"{"kind":"chat_message","text":"rotate B","round":2,"tick":3876}"#.into(),
        ))
        .await
        .expect("guest chat");
    let chat = until_kind(&mut host, "chat_message").await;
    assert_eq!(chat["message"]["text"], "rotate B");
    assert_eq!(chat["message"]["round"], 2);
    assert_eq!(chat["message"]["tick"], 3876);
    assert_eq!(chat["message"]["displayName"], "Guest");
    tokio::time::sleep(Duration::from_millis(50)).await;
    let (mut late, _) = connect_async(ws_request(addr, &id, FRONTEND_ORIGIN, None))
        .await
        .expect("late guest");
    let late_snapshot = until_kind(&mut late, "room_snapshot").await;
    assert_eq!(late_snapshot["playback"]["tick"], 3876);
    assert_ne!(late_snapshot["playback"]["tick"], 99999);
    assert_eq!(late_snapshot["chat"][0]["text"], "rotate B");
}

#[tokio::test]
async fn idle_ttl_evicts_the_room_frees_ram_and_notifies_sockets() {
    let Some((app, _lock)) = setup_with(&[
        ("MAX_ROOM_PAYLOAD_MB", "1"),
        ("MAX_TOTAL_RAM_MB", "1"),
        ("ROOM_IDLE_TTL_MS", "200"),
    ])
    .await
    else {
        eprintln!("skipping idle_ttl_evicts_the_room_frees_ram_and_notifies_sockets: DATABASE_URL not set");
        return;
    };
    let host = login(&app, USER_A, "Host").await;
    let room = create_room(&app, &host, "link", None).await;
    let id = room["id"].as_str().expect("id").to_string();
    let chunk = vec![4_u8; 800 * 1024];
    let uploaded = call_bytes(
        &app,
        "PUT",
        &format!("/api/v1/rooms/{id}/payload"),
        Some(&host),
        Some(FRONTEND_ORIGIN),
        chunk.clone(),
    )
    .await;
    assert_eq!(uploaded.status(), StatusCode::OK);

    let blocked = create_room(&app, &host, "link", None).await;
    let blocked_id = blocked["id"].as_str().expect("id");
    let full = call_bytes(
        &app,
        "PUT",
        &format!("/api/v1/rooms/{blocked_id}/payload"),
        Some(&host),
        Some(FRONTEND_ORIGIN),
        chunk.clone(),
    )
    .await;
    assert_eq!(full.status(), StatusCode::INSUFFICIENT_STORAGE);

    let addr = listen(app.clone()).await;
    let (mut socket, _) = connect_async(ws_request(addr, &id, FRONTEND_ORIGIN, Some(&host)))
        .await
        .expect("socket");
    let _snapshot = until_kind(&mut socket, "room_snapshot").await;

    tokio::time::sleep(Duration::from_millis(700)).await;
    let closed = until_kind(&mut socket, "room_closed").await;
    assert_eq!(closed["reason"], "idle");

    let gone = call(
        &app,
        "GET",
        &format!("/api/v1/rooms/{id}"),
        None,
        None,
        None,
    )
    .await;
    assert_eq!(gone.status(), StatusCode::NOT_FOUND);

    let again = create_room(&app, &host, "link", None).await;
    let again_id = again["id"].as_str().expect("id");
    let freed = call_bytes(
        &app,
        "PUT",
        &format!("/api/v1/rooms/{again_id}/payload"),
        Some(&host),
        Some(FRONTEND_ORIGIN),
        chunk,
    )
    .await;
    assert_eq!(freed.status(), StatusCode::OK);
}
