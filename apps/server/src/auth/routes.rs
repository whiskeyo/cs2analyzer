use std::collections::HashMap;

use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Redirect, Response};
use axum::{Extension, Json};
use axum_extra::extract::cookie::CookieJar;
use serde::{Deserialize, Serialize};

use crate::auth::openid::{steam_login_redirect_url, validate_callback_params, verify_assertion};
use crate::auth::session::{
    clear_session_cookie, generate_session_token, hash_session_token, session_cookie,
    token_from_jar,
};
use crate::auth::steam::fetch_profile;
use crate::constants::{MAX_DISPLAY_NAME_CHARS, MIN_DISPLAY_NAME_CHARS};
use crate::db::User;
use crate::error::{AppError, AppResult};
use crate::request_id::RequestLog;
use crate::AppState;

#[derive(Serialize)]
pub struct MeResponse {
    pub steam_id: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
}

impl From<User> for MeResponse {
    fn from(user: User) -> Self {
        Self {
            steam_id: user.steam_id,
            display_name: user.display_name,
            avatar_url: user.avatar_url,
        }
    }
}

#[derive(Deserialize)]
pub struct DevLoginRequest {
    pub steam_id: String,
    pub display_name: String,
}

#[derive(Deserialize)]
pub struct PatchMeRequest {
    #[serde(rename = "displayName")]
    pub display_name: String,
}

pub async fn steam_login(State(state): State<AppState>) -> Redirect {
    let url = steam_login_redirect_url(
        &state.config.steam_openid_url,
        &state.config.steam_callback_url(),
        &state.config.steam_realm(),
    );
    Redirect::temporary(&url)
}

pub async fn steam_callback(
    State(state): State<AppState>,
    Extension(log): Extension<RequestLog>,
    Query(params): Query<HashMap<String, String>>,
    jar: CookieJar,
) -> AppResult<Response> {
    let steam_id = validate_callback_params(&params, &state.config.steam_callback_url())?;
    verify_assertion(&state.http, &state.config.steam_openid_url, &params).await?;
    let profile = fetch_profile(&state.http, &state.config, &steam_id).await?;
    let user = if profile.from_steam_api {
        state
            .store
            .upsert_user(
                &steam_id,
                &profile.display_name,
                profile.avatar_url.as_deref(),
            )
            .await?
    } else {
        state
            .store
            .upsert_user_preserving_profile(&steam_id, &profile.display_name)
            .await?
    };
    log.set_user_id(&user.steam_id);
    let (jar, _) = issue_session(&state, jar, &user.steam_id).await?;
    Ok((jar, Redirect::to(&state.config.frontend_origin)).into_response())
}

pub async fn me(
    State(state): State<AppState>,
    Extension(log): Extension<RequestLog>,
    jar: CookieJar,
) -> AppResult<Json<MeResponse>> {
    let user = current_user(&state, &jar).await?;
    log.set_user_id(&user.steam_id);
    Ok(Json(user.into()))
}

pub async fn patch_me(
    State(state): State<AppState>,
    Extension(log): Extension<RequestLog>,
    jar: CookieJar,
    Json(body): Json<PatchMeRequest>,
) -> AppResult<Json<MeResponse>> {
    let user = current_user(&state, &jar).await?;
    log.set_user_id(&user.steam_id);
    let display_name = normalize_display_name(&body.display_name)?;
    let updated = state
        .store
        .update_display_name(&user.steam_id, &display_name)
        .await?;
    Ok(Json(updated.into()))
}

pub async fn logout(
    State(state): State<AppState>,
    Extension(log): Extension<RequestLog>,
    jar: CookieJar,
) -> AppResult<impl IntoResponse> {
    if let Some(token) = token_from_jar(&jar) {
        let token_hash = hash_session_token(&state.config.session_secret, &token)?;
        if let Some(user) = state.store.user_for_session(&token_hash).await? {
            log.set_user_id(&user.steam_id);
        }
        state.store.delete_session(&token_hash).await?;
    }
    let jar = jar.add(clear_session_cookie(&state.config));
    Ok((jar, StatusCode::NO_CONTENT))
}

pub async fn dev_login(
    State(state): State<AppState>,
    Extension(log): Extension<RequestLog>,
    jar: CookieJar,
    Json(body): Json<DevLoginRequest>,
) -> AppResult<impl IntoResponse> {
    if !state.config.dev_auth_bypass {
        return Err(AppError::Internal(
            "dev auth bypass is disabled".to_string(),
        ));
    }
    let steam_id = body.steam_id.trim();
    let display_name = body.display_name.trim();
    if steam_id.is_empty() || display_name.is_empty() {
        return Err(AppError::BadRequest(
            "steam_id and display_name are required".to_string(),
        ));
    }
    let user = state
        .store
        .upsert_user(steam_id, display_name, None)
        .await?;
    log.set_user_id(&user.steam_id);
    let (jar, _) = issue_session(&state, jar, &user.steam_id).await?;
    Ok((jar, Json(MeResponse::from(user))))
}

async fn issue_session(
    state: &AppState,
    jar: CookieJar,
    steam_id: &str,
) -> AppResult<(CookieJar, String)> {
    let token = generate_session_token();
    let token_hash = hash_session_token(&state.config.session_secret, &token)?;
    state.store.insert_session(&token_hash, steam_id).await?;
    Ok((jar.add(session_cookie(&state.config, &token)), token))
}

pub async fn optional_user(state: &AppState, jar: &CookieJar) -> AppResult<Option<User>> {
    let Some(token) = token_from_jar(jar) else {
        return Ok(None);
    };
    let token_hash = hash_session_token(&state.config.session_secret, &token)?;
    state.store.user_for_session(&token_hash).await
}

pub async fn current_user(state: &AppState, jar: &CookieJar) -> AppResult<User> {
    optional_user(state, jar)
        .await?
        .ok_or(AppError::Unauthorized)
}

fn normalize_display_name(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if !(MIN_DISPLAY_NAME_CHARS..=MAX_DISPLAY_NAME_CHARS).contains(&len) {
        return Err(AppError::BadRequest(format!(
            "displayName must be {MIN_DISPLAY_NAME_CHARS} to {MAX_DISPLAY_NAME_CHARS} characters"
        )));
    }
    Ok(trimmed.to_string())
}
