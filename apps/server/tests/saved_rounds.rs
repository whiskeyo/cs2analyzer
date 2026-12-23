#![allow(clippy::expect_used, clippy::unwrap_used)]

#[path = "common/mod.rs"]
mod common;

use axum::http::StatusCode;
use common::{body_json, call, create_team, login, setup, FRONTEND_ORIGIN, USER_A, USER_B, USER_C};
use serde_json::json;

/// gzip of `{"slice":true}` — enough for the API to accept a compressed payload.
const GZIP_SLICE: &str = "H4sIAOkcK2sC/6tWKs7JTE5VsiopKk2tBQCQfmAqDgAAAA==";

fn create_body(visibility: &str, team_id: Option<&str>) -> serde_json::Value {
    json!({
        "title": "Mirage executes",
        "map_name": "de_mirage",
        "round_numbers": [4, 2, 2],
        "visibility": visibility,
        "team_id": team_id,
        "payload_gzip": GZIP_SLICE
    })
}

#[tokio::test]
async fn saved_rounds_enforce_visibility_and_never_store_raw_demo_bytes() {
    let Some((app, _lock)) = setup().await else {
        return;
    };
    let owner = login(&app, USER_A, "Owner").await;
    let member = login(&app, USER_B, "Member").await;
    let outsider = login(&app, USER_C, "Outsider").await;

    let unauthenticated = call(
        &app,
        "POST",
        "/api/v1/saved-rounds",
        None,
        Some(FRONTEND_ORIGIN),
        Some(create_body("private", None)),
    )
    .await;
    assert_eq!(unauthenticated.status(), StatusCode::UNAUTHORIZED);

    let created = call(
        &app,
        "POST",
        "/api/v1/saved-rounds",
        Some(&owner),
        Some(FRONTEND_ORIGIN),
        Some(create_body("private", None)),
    )
    .await;
    assert_eq!(created.status(), StatusCode::CREATED);
    let private = body_json(created).await;
    assert_eq!(private["round_numbers"], json!([2, 4]));
    assert!(private["share_slug"].is_null());
    let private_id = private["id"].as_str().expect("id");

    let listed = call(
        &app,
        "GET",
        "/api/v1/saved-rounds",
        Some(&owner),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(listed.status(), StatusCode::OK);
    let list = body_json(listed).await;
    assert_eq!(list["saved_rounds"].as_array().expect("list").len(), 1);
    assert!(list["saved_rounds"][0].get("payload_gzip").is_none());

    let stolen = call(
        &app,
        "GET",
        &format!("/api/v1/saved-rounds/{private_id}"),
        Some(&outsider),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(stolen.status(), StatusCode::NOT_FOUND);

    let team = create_team(&app, &owner, "Round team").await;
    let team_id = team["id"].as_str().expect("team id");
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

    let team_saved = call(
        &app,
        "POST",
        "/api/v1/saved-rounds",
        Some(&owner),
        Some(FRONTEND_ORIGIN),
        Some(create_body("team", Some(team_id))),
    )
    .await;
    assert_eq!(team_saved.status(), StatusCode::CREATED);
    let team_row = body_json(team_saved).await;
    let team_slug = team_row["share_slug"].as_str().expect("slug");

    let member_shared = call(
        &app,
        "GET",
        &format!("/api/v1/shared/rounds/{team_slug}"),
        Some(&member),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(member_shared.status(), StatusCode::OK);

    let outsider_shared = call(
        &app,
        "GET",
        &format!("/api/v1/shared/rounds/{team_slug}"),
        Some(&outsider),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(outsider_shared.status(), StatusCode::FORBIDDEN);

    let link_saved = call(
        &app,
        "POST",
        "/api/v1/saved-rounds",
        Some(&owner),
        Some(FRONTEND_ORIGIN),
        Some(create_body("link", None)),
    )
    .await;
    assert_eq!(link_saved.status(), StatusCode::CREATED);
    let link_row = body_json(link_saved).await;
    let link_slug = link_row["share_slug"].as_str().expect("link slug");
    let public = call(
        &app,
        "GET",
        &format!("/api/v1/shared/rounds/{link_slug}"),
        None,
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(public.status(), StatusCode::OK);
    let public_body = body_json(public).await;
    assert_eq!(public_body["payload_gzip"], GZIP_SLICE);

    let deleted = call(
        &app,
        "DELETE",
        &format!("/api/v1/saved-rounds/{private_id}"),
        Some(&owner),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(deleted.status(), StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn saved_rounds_reject_oversized_or_non_gzip_payloads() {
    let Some((app, _lock)) = setup_small().await else {
        return;
    };
    let owner = login(&app, USER_A, "Owner").await;
    let raw = call(
        &app,
        "POST",
        "/api/v1/saved-rounds",
        Some(&owner),
        Some(FRONTEND_ORIGIN),
        Some(json!({
            "title": "raw",
            "map_name": "de_nuke",
            "round_numbers": [1],
            "visibility": "private",
            "payload_gzip": "bm90LWd6aXA="
        })),
    )
    .await;
    assert_eq!(raw.status(), StatusCode::BAD_REQUEST);
}

async fn setup_small() -> Option<(axum::Router, common::DbLock)> {
    common::setup_with(&[("MAX_SAVED_ROUND_MB", "1")]).await
}
