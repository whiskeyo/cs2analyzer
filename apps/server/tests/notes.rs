#![allow(clippy::expect_used, clippy::unwrap_used)]

#[path = "common/mod.rs"]
mod common;

use axum::http::StatusCode;
use common::{body_json, call, create_team, login, setup, FRONTEND_ORIGIN, USER_A, USER_B, USER_C};
use serde_json::{json, Value};

fn path_escape(value: &str) -> String {
    let mut out = String::new();
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char);
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

fn note_payload(hash: &str) -> Value {
    json!({
        "schema": 4,
        "key": hash,
        "savedAt": 10,
        "fileName": "match.dem",
        "mapName": "de_mirage",
        "tick": 64,
        "notes": [{
            "round": 1,
            "note": {
                "groups": [],
                "drawings": [{
                    "type": "text",
                    "color": "#fff",
                    "x": 1.5,
                    "y": 2.5,
                    "text": "hold apps"
                }],
                "pieces": [],
                "bookmarks": [{ "color": "#fff", "text": "exec", "tick": 128 }]
            }
        }],
        "summaryFilter": { "kinds": { "smoke": true }, "t": true, "ct": false },
        "floorMode": "lower",
        "paletteId": "default",
        "color": "#ffffff",
        "scorecard": {
            "teamA": "Alpha",
            "teamB": "Beta",
            "scoreA": 13,
            "scoreB": 11,
            "firstHalf": null,
            "secondHalf": null,
            "overtime": null
        }
    })
}

#[tokio::test]
async fn notes_crud_and_visibility_matrix() {
    let Some((app, _lock)) = setup().await else {
        eprintln!("skipping notes_crud_and_visibility_matrix: DATABASE_URL not set");
        return;
    };

    let cookie_a = login(&app, USER_A, "User A").await;
    let cookie_b = login(&app, USER_B, "User B").await;
    let cookie_c = login(&app, USER_C, "User C").await;
    let team = create_team(&app, &cookie_a, "Notes").await;
    let team_id = team["id"].as_str().expect("team");
    let invite = team["invite_code"].as_str().expect("invite");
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

    let demo_hash = "de_mirage|24|1,2|match.dem";
    let uri = format!("/api/v1/notes/by-demo/{}", path_escape(demo_hash));
    let payload = note_payload(demo_hash);

    let saved = call(
        &app,
        "PUT",
        &uri,
        Some(&cookie_a),
        Some(FRONTEND_ORIGIN),
        Some(json!({
            "payload": payload,
            "visibility": "private",
            "team_id": null
        })),
    )
    .await;
    assert_eq!(saved.status(), StatusCode::OK);
    let saved = body_json(saved).await;
    let note_id = saved["id"].as_str().expect("note id").to_string();
    assert_eq!(saved["demo_hash"], demo_hash);
    assert_eq!(saved["visibility"], "private");
    assert!(saved["share_slug"].is_null());
    assert_eq!(saved["version"], 1);
    assert_eq!(
        saved["payload"]["notes"][0]["note"]["drawings"][0]["text"],
        "hold apps"
    );
    assert_eq!(saved["payload"]["scorecard"]["scoreA"], 13);
    assert_eq!(saved["payload"]["floorMode"], "lower");

    let own = call(&app, "GET", &uri, Some(&cookie_a), None, None).await;
    assert_eq!(own.status(), StatusCode::OK);
    assert_eq!(
        body_json(own).await["payload"]["notes"][0]["note"]["bookmarks"][0]["text"],
        "exec"
    );

    let listed = call(
        &app,
        "GET",
        &format!("/api/v1/notes?demo_hash={}", path_escape(demo_hash)),
        Some(&cookie_a),
        None,
        None,
    )
    .await;
    let listed = body_json(listed).await;
    assert_eq!(listed["notes"].as_array().expect("notes").len(), 1);

    let hidden_from_b = call(
        &app,
        "GET",
        &format!("/api/v1/notes?demo_hash={}", path_escape(demo_hash)),
        Some(&cookie_b),
        None,
        None,
    )
    .await;
    assert_eq!(
        body_json(hidden_from_b).await["notes"]
            .as_array()
            .expect("notes")
            .len(),
        0
    );

    let missing_share = call(
        &app,
        "GET",
        "/api/v1/shared/notes/not-a-real-slug",
        None,
        None,
        None,
    )
    .await;
    assert_eq!(missing_share.status(), StatusCode::NOT_FOUND);

    let linked = call(
        &app,
        "PUT",
        &uri,
        Some(&cookie_a),
        Some(FRONTEND_ORIGIN),
        Some(json!({
            "payload": payload,
            "visibility": "link"
        })),
    )
    .await;
    assert_eq!(linked.status(), StatusCode::OK);
    let linked = body_json(linked).await;
    let link_slug = linked["share_slug"].as_str().expect("slug").to_string();
    assert_eq!(linked["version"], 2);
    assert!(linked["team_id"].is_null());

    let guest = call(
        &app,
        "GET",
        &format!("/api/v1/shared/notes/{link_slug}"),
        None,
        None,
        None,
    )
    .await;
    assert_eq!(guest.status(), StatusCode::OK);
    let guest = body_json(guest).await;
    assert_eq!(guest["payload"]["fileName"], "match.dem");
    assert_eq!(guest["payload"]["summaryFilter"]["ct"], false);

    let teamed = call(
        &app,
        "PUT",
        &uri,
        Some(&cookie_a),
        Some(FRONTEND_ORIGIN),
        Some(json!({
            "payload": payload,
            "visibility": "team",
            "team_id": team_id
        })),
    )
    .await;
    assert_eq!(teamed.status(), StatusCode::OK);
    let teamed = body_json(teamed).await;
    assert_eq!(teamed["share_slug"], link_slug);
    assert_eq!(teamed["visibility"], "team");
    assert_eq!(teamed["version"], 3);

    let guest_team = call(
        &app,
        "GET",
        &format!("/api/v1/shared/notes/{link_slug}"),
        None,
        None,
        None,
    )
    .await;
    assert_eq!(guest_team.status(), StatusCode::UNAUTHORIZED);

    let outsider = call(
        &app,
        "GET",
        &format!("/api/v1/shared/notes/{link_slug}"),
        Some(&cookie_c),
        None,
        None,
    )
    .await;
    assert_eq!(outsider.status(), StatusCode::FORBIDDEN);

    let member = call(
        &app,
        "GET",
        &format!("/api/v1/shared/notes/{link_slug}"),
        Some(&cookie_b),
        None,
        None,
    )
    .await;
    assert_eq!(member.status(), StatusCode::OK);
    assert_eq!(body_json(member).await["payload"]["mapName"], "de_mirage");

    let member_list = call(&app, "GET", "/api/v1/notes", Some(&cookie_b), None, None).await;
    let member_list = body_json(member_list).await;
    assert_eq!(member_list["notes"][0]["owner_steam_id"], USER_A);

    let not_my_team = call(
        &app,
        "PUT",
        &uri,
        Some(&cookie_a),
        Some(FRONTEND_ORIGIN),
        Some(json!({
            "payload": payload,
            "visibility": "team",
            "team_id": "11111111-1111-1111-1111-111111111111"
        })),
    )
    .await;
    assert_eq!(not_my_team.status(), StatusCode::BAD_REQUEST);

    let delete_denied = call(
        &app,
        "DELETE",
        &format!("/api/v1/notes/{note_id}"),
        Some(&cookie_b),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(delete_denied.status(), StatusCode::FORBIDDEN);

    let deleted = call(
        &app,
        "DELETE",
        &format!("/api/v1/notes/{note_id}"),
        Some(&cookie_a),
        Some(FRONTEND_ORIGIN),
        None,
    )
    .await;
    assert_eq!(deleted.status(), StatusCode::NO_CONTENT);
    let after = call(&app, "GET", &uri, Some(&cookie_a), None, None).await;
    assert_eq!(after.status(), StatusCode::NOT_FOUND);
    let share_after = call(
        &app,
        "GET",
        &format!("/api/v1/shared/notes/{link_slug}"),
        None,
        None,
        None,
    )
    .await;
    assert_eq!(share_after.status(), StatusCode::NOT_FOUND);
}
