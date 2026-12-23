use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::routing::{delete, get, post};
use axum::Json;
use axum::Router;
use axum_extra::extract::cookie::CookieJar;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::routes::current_user;
use crate::constants::{INVITE_CODE_LEN, MAX_TEAM_NAME_LEN, ROLE_OWNER};
use crate::error::{AppError, AppResult};
use crate::ids::random_code;
use crate::membership::{member_role, owner_count};
use crate::store::{MemberRecord, StoreWriteError, TeamRecord};
use crate::AppState;

const TEAM_INSERT_ATTEMPTS: usize = 8;

#[derive(Serialize)]
struct TeamBody {
    id: Uuid,
    name: String,
    owner_steam_id: String,
    role: String,
    member_count: i64,
    invite_code: String,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    #[serde(skip_serializing_if = "Option::is_none")]
    members: Option<Vec<MemberRecord>>,
}

#[derive(Serialize)]
struct TeamList {
    teams: Vec<TeamBody>,
}

#[derive(Serialize)]
struct InviteBody {
    invite_code: String,
}

#[derive(Deserialize)]
struct CreateTeam {
    name: String,
}

#[derive(Deserialize)]
struct JoinTeam {
    invite_code: String,
}

#[derive(Deserialize)]
struct TeamPath {
    id: Uuid,
}

#[derive(Deserialize)]
struct MemberPath {
    id: Uuid,
    steam_id: String,
}

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/v1/teams", get(list_teams).post(create_team))
        .route("/api/v1/teams/join", post(join_team))
        .route("/api/v1/teams/{id}", get(team_detail).delete(delete_team))
        .route("/api/v1/teams/{id}/invite/rotate", post(rotate_invite))
        .route(
            "/api/v1/teams/{id}/members/{steam_id}",
            delete(remove_member),
        )
}

fn clean_name(name: &str) -> AppResult<String> {
    let name = name.trim();
    if name.is_empty() || name.len() > MAX_TEAM_NAME_LEN {
        return Err(AppError::BadRequest(
            "team name must be 1 to 80 characters".to_string(),
        ));
    }
    Ok(name.to_string())
}

async fn load_team(state: &AppState, id: Uuid) -> AppResult<TeamRecord> {
    state.store.get_team(id).await?.ok_or(AppError::NotFound)
}

fn summary(
    team: &TeamRecord,
    role: &str,
    member_count: i64,
    members: Option<Vec<MemberRecord>>,
) -> TeamBody {
    TeamBody {
        id: team.id,
        name: team.name.clone(),
        owner_steam_id: team.owner_steam_id.clone(),
        role: role.to_string(),
        member_count,
        invite_code: team.invite_code.clone(),
        created_at: team.created_at,
        updated_at: team.updated_at,
        members,
    }
}

async fn detail_for(state: &AppState, team: &TeamRecord, steam_id: &str) -> AppResult<TeamBody> {
    let Some(role) = member_role(state.store.as_ref(), team.id, steam_id).await? else {
        return Err(AppError::Forbidden);
    };
    let members = state.store.members_of(team.id).await?;
    let count = i64::try_from(members.len()).unwrap_or(i64::MAX);
    Ok(summary(team, &role, count, Some(members)))
}

async fn list_teams(State(state): State<AppState>, jar: CookieJar) -> AppResult<Json<TeamList>> {
    let user = current_user(&state, &jar).await?;
    let rows = state.store.list_teams_for_user(&user.steam_id).await?;
    let teams = rows
        .into_iter()
        .map(|row| TeamBody {
            id: row.id,
            name: row.name,
            owner_steam_id: row.owner_steam_id,
            role: row.role,
            member_count: row.member_count,
            invite_code: row.invite_code,
            created_at: row.created_at,
            updated_at: row.updated_at,
            members: None,
        })
        .collect();
    Ok(Json(TeamList { teams }))
}

async fn create_team(
    State(state): State<AppState>,
    jar: CookieJar,
    Json(body): Json<CreateTeam>,
) -> AppResult<(StatusCode, Json<TeamBody>)> {
    let user = current_user(&state, &jar).await?;
    let name = clean_name(&body.name)?;
    for _ in 0..TEAM_INSERT_ATTEMPTS {
        let id = Uuid::new_v4();
        let invite_code = random_code(INVITE_CODE_LEN);
        match state
            .store
            .insert_team_with_owner(id, &name, &user.steam_id, &invite_code)
            .await
        {
            Ok(()) => {
                let team = load_team(&state, id).await?;
                let body = detail_for(&state, &team, &user.steam_id).await?;
                return Ok((StatusCode::CREATED, Json(body)));
            }
            Err(StoreWriteError::UniqueViolation) => continue,
            Err(err) => return Err(err.into()),
        }
    }
    Err(AppError::Internal(
        "could not allocate an invite code".to_string(),
    ))
}

async fn team_detail(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(path): Path<TeamPath>,
) -> AppResult<Json<TeamBody>> {
    let user = current_user(&state, &jar).await?;
    let team = load_team(&state, path.id).await?;
    Ok(Json(detail_for(&state, &team, &user.steam_id).await?))
}

async fn rotate_invite(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(path): Path<TeamPath>,
) -> AppResult<Json<InviteBody>> {
    let user = current_user(&state, &jar).await?;
    let team = load_team(&state, path.id).await?;
    if team.owner_steam_id != user.steam_id {
        return Err(AppError::Forbidden);
    }
    for _ in 0..TEAM_INSERT_ATTEMPTS {
        let invite_code = random_code(INVITE_CODE_LEN);
        match state
            .store
            .rotate_invite(team.id, &user.steam_id, &invite_code)
            .await
        {
            Ok(1) => return Ok(Json(InviteBody { invite_code })),
            Ok(_) => return Err(AppError::NotFound),
            Err(StoreWriteError::UniqueViolation) => continue,
            Err(err) => return Err(err.into()),
        }
    }
    Err(AppError::Internal(
        "could not allocate an invite code".to_string(),
    ))
}

async fn join_team(
    State(state): State<AppState>,
    jar: CookieJar,
    Json(body): Json<JoinTeam>,
) -> AppResult<Json<TeamBody>> {
    let user = current_user(&state, &jar).await?;
    let invite_code = body.invite_code.trim();
    if invite_code.is_empty() {
        return Err(AppError::BadRequest("invite_code is required".to_string()));
    }
    let Some(team) = state.store.team_by_invite(invite_code).await? else {
        return Err(AppError::NotFound);
    };
    state.store.join_team(team.id, &user.steam_id).await?;
    Ok(Json(detail_for(&state, &team, &user.steam_id).await?))
}

async fn remove_member(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(path): Path<MemberPath>,
) -> AppResult<StatusCode> {
    let user = current_user(&state, &jar).await?;
    let team = load_team(&state, path.id).await?;
    let target = path.steam_id.trim();
    if target.is_empty() {
        return Err(AppError::BadRequest("steam_id is required".to_string()));
    }
    let Some(actor_role) = member_role(state.store.as_ref(), team.id, &user.steam_id).await? else {
        return Err(AppError::Forbidden);
    };
    let Some(target_role) = member_role(state.store.as_ref(), team.id, target).await? else {
        return Err(AppError::NotFound);
    };
    let leaving = user.steam_id == target;
    if !leaving && actor_role != ROLE_OWNER {
        return Err(AppError::Forbidden);
    }
    if target_role == ROLE_OWNER {
        let owners = owner_count(state.store.as_ref(), team.id).await?;
        if owners <= 1 {
            return Err(AppError::BadRequest(
                "cannot remove the last owner".to_string(),
            ));
        }
    }
    let removed = state.store.remove_member(team.id, target).await?;
    if removed == 0 {
        return Err(AppError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn delete_team(
    State(state): State<AppState>,
    jar: CookieJar,
    Path(path): Path<TeamPath>,
) -> AppResult<StatusCode> {
    let user = current_user(&state, &jar).await?;
    let team = load_team(&state, path.id).await?;
    if team.owner_steam_id != user.steam_id {
        return Err(AppError::Forbidden);
    }
    let deleted = state.store.delete_team(team.id, &user.steam_id).await?;
    if deleted == 0 {
        return Err(AppError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}
