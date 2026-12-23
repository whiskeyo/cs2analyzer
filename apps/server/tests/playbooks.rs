#![allow(clippy::expect_used, clippy::unwrap_used)]

#[path = "common/mod.rs"]
mod common;

use axum::http::StatusCode;
use common::{body_json, call, create_team, login, setup, FRONTEND_ORIGIN, USER_A, USER_B, USER_C};
use serde_json::{json, Value};

use cs2analyzer_server::constants::MAX_PAYLOAD_BYTES;

fn playbook_payload(title: &str) -> Value {
    json!({
        "playbook": {
            "schema": 4,
            "key": title,
            "mapName": "de_inferno",
            "title": title,
            "savedAt": 5,
            "sort": 1,
            "activePageId": "page-1",
            "pages": [{
                "id": "page-1",
                "title": "B default",
                "body": "smoke ct, flash coffins",
                "floor": "auto",
                "images": [{
                    "id": "img-1",
                    "name": "window.png",
                    "mime": "image/png",
                    "x": 10,
                    "y": 20,
                    "title": "Window smoke",
                    "description": "Stand in T spawn and aim at the window."
                }]
            }]
        },
        "images": { "img-1": "data:image/png;base64,AAAA" }
    })
}

#[tokio::test]
async fn playbooks_crud_visibility_and_payload_limit() {
    let Some((app, _lock)) = setup().await else {
        eprintln!("skipping playbooks_crud_visibility_and_payload_limit: DATABASE_URL not set");
        return;
    };

    let cookie_a = login(&app, USER_A, "User A").await;
    let cookie_b = login(&app, USER_B, "User B").await;
    let cookie_c = login(&app, USER_C, "User C").await;
    let team = create_team(&app, &cookie_a, "Books").await;
    let team_id = team["id"].as_str().expect("team").to_string();
    let invite = team["invite_code"].as_str().expect("invite").to_string();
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

    let payload = playbook_payload("B exec");
    let created = call(
        &app,
        "POST",
        "/api/v1/playbooks",
        Some(&cookie_a),
        Some(FRONTEND_ORIGIN),
        Some(json!({
            "title": "B exec",
            "map_name": "de_inferno",
            "payload": payload,
            "visibility": "private",
            "client_id": "local-book-1"
        })),
    )
    .await;
    assert_eq!(created.status(), StatusCode::CREATED);
    let created = body_json(created).await;
    let book_id = created["id"].as_str().expect("id").to_string();
    assert_eq!(created["version"], 1);
    assert!(created["share_slug"].is_null());
    assert_eq!(
        created["payload"]["playbook"]["pages"][0]["images"][0]["title"],
        "Window smoke"
    );
    assert_eq!(
        created["payload"]["playbook"]["pages"][0]["images"][0]["description"],
        "Stand in T spawn and aim at the window."
    );
    assert_eq!(
        created["payload"]["images"]["img-1"],
        "data:image/png;base64,AAAA"
    );

    let again = call(
        &app,
        "POST",
        "/api/v1/playbooks",
        Some(&cookie_a),
        Some(FRONTEND_ORIGIN),
        Some(json!({
            "title": "B exec revised",
            "map_name": "de_inferno",
            "payload": payload,
            "visibility": "link",
            "client_id": "local-book-1"
        })),
    )
    .await;
    assert_eq!(again.status(), StatusCode::OK);
    let again = body_json(again).await;
    assert_eq!(again["id"], book_id);
    assert_eq!(again["title"], "B exec revised");
    assert_eq!(again["version"], 2);
    let link_slug = again["share_slug"].as_str().expect("slug").to_string();

    let guest = call(
        &app,
        "GET",
        &format!("/api/v1/shared/playbooks/{link_slug}"),
        None,
        None,
        None,
    )
    .await;
    assert_eq!(guest.status(), StatusCode::OK);
    assert_eq!(body_json(guest).await["title"], "B exec revised");

    let outsider_list = call(
        &app,
        "GET",
        "/api/v1/playbooks",
        Some(&cookie_c),
        None,
        None,
    )
    .await;
    assert_eq!(
        body_json(outsider_list).await["playbooks"]
            .as_array()
            .expect("books")
            .len(),
        0
    );

    let team_book = call(
        &app,
        "PUT",
        &format!("/api/v1/playbooks/{book_id}"),
        Some(&cookie_a),
        Some(FRONTEND_ORIGIN),
        Some(json!({
            "title": "B exec team",
            "map_name": "de_inferno",
            "payload": playbook_payload("B exec team"),
            "visibility": "team",
            "team_id": team_id,
            "client_id": "local-book-1"
        })),
    )
    .await;
    assert_eq!(team_book.status(), StatusCode::OK);
    let team_book = body_json(team_book).await;
    assert_eq!(team_book["share_slug"], link_slug);
    assert_eq!(team_book["visibility"], "team");

    let guest_team = call(
        &app,
        "GET",
        &format!("/api/v1/shared/playbooks/{link_slug}"),
        None,
        None,
        None,
    )
    .await;
    assert_eq!(guest_team.status(), StatusCode::UNAUTHORIZED);

    let outsider = call(
        &app,
        "GET",
        &format!("/api/v1/shared/playbooks/{link_slug}"),
        Some(&cookie_c),
        None,
        None,
    )
    .await;
    assert_eq!(outsider.status(), StatusCode::FORBIDDEN);

    let member = call(
        &app,
        "GET",
        &format!("/api/v1/shared/playbooks/{link_slug}"),
        Some(&cookie_b),
        None,
        None,
    )
    .await;
    assert_eq!(member.status(), StatusCode::OK);
    let member = body_json(member).await;
    assert_eq!(
        member["payload"]["playbook"]["pages"][0]["body"],
        "smoke ct, flash coffins"
    );

    let member_list = call(
        &app,
        "GET",
        "/api/v1/playbooks",
        Some(&cookie_b),
        None,
        None,
    )
    .await;
    assert_eq!(body_json(member_list).await["playbooks"][0]["id"], book_id);

    let update_denied = call(
        &app,
        "PUT",
        &format!("/api/v1/playbooks/{book_id}"),
        Some(&cookie_b),
        Some(FRONTEND_ORIGIN),
        Some(json!({
            "title": "stolen",
            "payload": playbook_payload("stolen"),
            "visibility": "private"
        })),
    )
    .await;
    assert_eq!(update_denied.status(), StatusCode::FORBIDDEN);

    let delete_denied = call(
        &app,
        "DELETE",
        &format!("/api/v1/playbooks/{book_id}"),
        Some(&cookie_c),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(delete_denied.status(), StatusCode::FORBIDDEN);

    let huge = json!({ "blob": "x".repeat(MAX_PAYLOAD_BYTES + 1) });
    let too_big = call(
        &app,
        "POST",
        "/api/v1/playbooks",
        Some(&cookie_a),
        Some(FRONTEND_ORIGIN),
        Some(json!({
            "title": "Too big",
            "payload": huge,
            "visibility": "private",
            "client_id": "too-big"
        })),
    )
    .await;
    assert_eq!(too_big.status(), StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(
        body_json(too_big).await["error"],
        "payload exceeds the size limit"
    );

    let bad_visibility = call(
        &app,
        "POST",
        "/api/v1/playbooks",
        Some(&cookie_a),
        Some(FRONTEND_ORIGIN),
        Some(json!({
            "title": "Bad",
            "payload": { "playbook": {} },
            "visibility": "public"
        })),
    )
    .await;
    assert_eq!(bad_visibility.status(), StatusCode::BAD_REQUEST);

    let removed_team = call(
        &app,
        "DELETE",
        &format!("/api/v1/teams/{team_id}"),
        Some(&cookie_a),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(removed_team.status(), StatusCode::NO_CONTENT);
    let after_team = call(
        &app,
        "GET",
        &format!("/api/v1/shared/playbooks/{link_slug}"),
        Some(&cookie_b),
        None,
        None,
    )
    .await;
    assert_eq!(after_team.status(), StatusCode::NOT_FOUND);

    let deleted = call(
        &app,
        "DELETE",
        &format!("/api/v1/playbooks/{book_id}"),
        Some(&cookie_a),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(deleted.status(), StatusCode::NO_CONTENT);
    let missing = call(
        &app,
        "DELETE",
        &format!("/api/v1/playbooks/{book_id}"),
        Some(&cookie_a),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(missing.status(), StatusCode::NOT_FOUND);
}
