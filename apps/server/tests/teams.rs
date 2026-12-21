#![allow(clippy::expect_used, clippy::unwrap_used)]

#[path = "common/mod.rs"]
mod common;

use axum::http::StatusCode;
use common::{body_json, call, create_team, login, setup, FRONTEND_ORIGIN, USER_A, USER_B, USER_C};
use serde_json::json;

#[tokio::test]
async fn teams_crud_invite_join_and_permissions() {
    let Some((app, _lock)) = setup().await else {
        eprintln!("skipping teams_crud_invite_join_and_permissions: DATABASE_URL not set");
        return;
    };

    let anonymous = call(&app, "GET", "/api/v1/teams", None, None, None).await;
    assert_eq!(anonymous.status(), StatusCode::UNAUTHORIZED);

    let foreign = call(
        &app,
        "POST",
        "/api/v1/teams",
        None,
        Some("https://evil.example"),
        Some(json!({ "name": "Nope" })),
    )
    .await;
    assert_eq!(foreign.status(), StatusCode::FORBIDDEN);

    let cookie_a = login(&app, USER_A, "User A").await;
    let empty = call(
        &app,
        "POST",
        "/api/v1/teams",
        Some(&cookie_a),
        Some(FRONTEND_ORIGIN),
        Some(json!({ "name": "   " })),
    )
    .await;
    assert_eq!(empty.status(), StatusCode::BAD_REQUEST);

    let created = create_team(&app, &cookie_a, "Alpha").await;
    let team_id = created["id"].as_str().expect("id").to_string();
    let invite = created["invite_code"].as_str().expect("invite").to_string();
    assert_eq!(created["role"], "owner");
    assert_eq!(created["member_count"], 1);
    assert_eq!(created["owner_steam_id"], USER_A);
    assert_eq!(created["members"][0]["steam_id"], USER_A);
    assert_eq!(created["members"][0]["role"], "owner");

    let listed = call(&app, "GET", "/api/v1/teams", Some(&cookie_a), None, None).await;
    assert_eq!(listed.status(), StatusCode::OK);
    let listed = body_json(listed).await;
    assert_eq!(listed["teams"][0]["name"], "Alpha");
    assert_eq!(listed["teams"][0]["member_count"], 1);
    assert!(listed["teams"][0].get("members").is_none());

    let cookie_b = login(&app, USER_B, "User B").await;
    let denied = call(
        &app,
        "GET",
        &format!("/api/v1/teams/{team_id}"),
        Some(&cookie_b),
        None,
        None,
    )
    .await;
    assert_eq!(denied.status(), StatusCode::FORBIDDEN);

    let missing = call(
        &app,
        "POST",
        "/api/v1/teams/join",
        Some(&cookie_b),
        Some(FRONTEND_ORIGIN),
        Some(json!({ "invite_code": "not-a-code" })),
    )
    .await;
    assert_eq!(missing.status(), StatusCode::NOT_FOUND);

    let joined = call(
        &app,
        "POST",
        "/api/v1/teams/join",
        Some(&cookie_b),
        Some(FRONTEND_ORIGIN),
        Some(json!({ "invite_code": invite })),
    )
    .await;
    assert_eq!(joined.status(), StatusCode::OK);
    let joined = body_json(joined).await;
    assert_eq!(joined["role"], "member");
    assert_eq!(joined["member_count"], 2);

    let again = call(
        &app,
        "POST",
        "/api/v1/teams/join",
        Some(&cookie_b),
        Some(FRONTEND_ORIGIN),
        Some(json!({ "invite_code": invite })),
    )
    .await;
    assert_eq!(again.status(), StatusCode::OK);
    assert_eq!(body_json(again).await["member_count"], 2);

    let rotate_denied = call(
        &app,
        "POST",
        &format!("/api/v1/teams/{team_id}/invite/rotate"),
        Some(&cookie_b),
        Some(FRONTEND_ORIGIN),
        Some(json!({})),
    )
    .await;
    assert_eq!(rotate_denied.status(), StatusCode::FORBIDDEN);

    let delete_denied = call(
        &app,
        "DELETE",
        &format!("/api/v1/teams/{team_id}"),
        Some(&cookie_b),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(delete_denied.status(), StatusCode::FORBIDDEN);

    let kick_owner = call(
        &app,
        "DELETE",
        &format!("/api/v1/teams/{team_id}/members/{USER_A}"),
        Some(&cookie_b),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(kick_owner.status(), StatusCode::FORBIDDEN);

    let rotated = call(
        &app,
        "POST",
        &format!("/api/v1/teams/{team_id}/invite/rotate"),
        Some(&cookie_a),
        Some(FRONTEND_ORIGIN),
        Some(json!({})),
    )
    .await;
    assert_eq!(rotated.status(), StatusCode::OK);
    let rotated_code = body_json(rotated).await["invite_code"]
        .as_str()
        .expect("code")
        .to_string();
    assert_ne!(rotated_code, invite);

    let cookie_c = login(&app, USER_C, "User C").await;
    let stale = call(
        &app,
        "POST",
        "/api/v1/teams/join",
        Some(&cookie_c),
        Some(FRONTEND_ORIGIN),
        Some(json!({ "invite_code": invite })),
    )
    .await;
    assert_eq!(stale.status(), StatusCode::NOT_FOUND);

    let joined_c = call(
        &app,
        "POST",
        "/api/v1/teams/join",
        Some(&cookie_c),
        Some(FRONTEND_ORIGIN),
        Some(json!({ "invite_code": rotated_code })),
    )
    .await;
    assert_eq!(joined_c.status(), StatusCode::OK);

    let removed = call(
        &app,
        "DELETE",
        &format!("/api/v1/teams/{team_id}/members/{USER_B}"),
        Some(&cookie_a),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(removed.status(), StatusCode::NO_CONTENT);

    let b_after = call(
        &app,
        "GET",
        &format!("/api/v1/teams/{team_id}"),
        Some(&cookie_b),
        None,
        None,
    )
    .await;
    assert_eq!(b_after.status(), StatusCode::FORBIDDEN);

    let left = call(
        &app,
        "DELETE",
        &format!("/api/v1/teams/{team_id}/members/{USER_C}"),
        Some(&cookie_c),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(left.status(), StatusCode::NO_CONTENT);

    let owner_leave = call(
        &app,
        "DELETE",
        &format!("/api/v1/teams/{team_id}/members/{USER_A}"),
        Some(&cookie_a),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(owner_leave.status(), StatusCode::BAD_REQUEST);
    let owner_leave = body_json(owner_leave).await;
    assert_eq!(owner_leave["error"], "cannot remove the last owner");

    let deleted = call(
        &app,
        "DELETE",
        &format!("/api/v1/teams/{team_id}"),
        Some(&cookie_a),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(deleted.status(), StatusCode::NO_CONTENT);

    let gone = call(
        &app,
        "GET",
        &format!("/api/v1/teams/{team_id}"),
        Some(&cookie_a),
        None,
        None,
    )
    .await;
    assert_eq!(gone.status(), StatusCode::NOT_FOUND);
}
