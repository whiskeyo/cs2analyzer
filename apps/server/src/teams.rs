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
use crate::constants::{INVITE_CODE_LEN, MAX_TEAM_NAME_LEN, ROLE_MEMBER, ROLE_OWNER};
use crate::db::{log_db, log_sql, DbRows};
use crate::error::{AppError, AppResult};
use crate::ids::{is_unique_violation, random_code};
use crate::membership::{member_role, owner_count};
use crate::AppState;

const TEAM_INSERT_ATTEMPTS: usize = 8;

#[derive(Debug, sqlx::FromRow)]
struct TeamRow {
    id: Uuid,
    name: String,
    owner_steam_id: String,
    invite_code: String,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

impl DbRows for TeamRow {
    fn row_count(&self, _hint: u64) -> u64 {
        1
    }
}

#[derive(Debug, sqlx::FromRow, Serialize)]
struct MemberBody {
    steam_id: String,
    display_name: String,
    role: String,
    joined_at: DateTime<Utc>,
}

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
    members: Option<Vec<MemberBody>>,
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

async fn load_team(state: &AppState, id: Uuid) -> AppResult<TeamRow> {
    let team = log_db("read", "teams.get", 0, async {
        Ok(sqlx::query_as::<_, TeamRow>(
            r#"
            SELECT id, name, owner_steam_id, invite_code, created_at, updated_at
            FROM teams
            WHERE id = $1
            "#,
        )
        .bind(id)
        .fetch_optional(&state.pool)
        .await?)
    })
    .await?;
    team.ok_or(AppError::NotFound)
}

async fn members_of(state: &AppState, team_id: Uuid) -> AppResult<Vec<MemberBody>> {
    let rows = log_db("read", "team_members.list", 0, async {
        Ok(sqlx::query_as::<_, MemberBody>(
            r#"
            SELECT team_members.steam_id, users.display_name, team_members.role, team_members.joined_at
            FROM team_members
            JOIN users ON users.steam_id = team_members.steam_id
            WHERE team_members.team_id = $1
            ORDER BY team_members.joined_at ASC, team_members.steam_id ASC
            "#,
        )
        .bind(team_id)
        .fetch_all(&state.pool)
        .await?)
    })
    .await?;
    Ok(rows)
}

fn summary(
    team: &TeamRow,
    role: &str,
    member_count: i64,
    members: Option<Vec<MemberBody>>,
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

async fn detail_for(state: &AppState, team: &TeamRow, steam_id: &str) -> AppResult<TeamBody> {
    let Some(role) = member_role(&state.pool, team.id, steam_id).await? else {
        return Err(AppError::Forbidden);
    };
    let members = members_of(state, team.id).await?;
    let count = i64::try_from(members.len()).unwrap_or(i64::MAX);
    Ok(summary(team, &role, count, Some(members)))
}

async fn list_teams(State(state): State<AppState>, jar: CookieJar) -> AppResult<Json<TeamList>> {
    let user = current_user(&state, &jar).await?;
    let rows = log_db("read", "teams.list", 0, async {
        Ok(sqlx::query_as::<_, TeamListRow>(
            r#"
            SELECT teams.id,
                   teams.name,
                   teams.owner_steam_id,
                   teams.invite_code,
                   teams.created_at,
                   teams.updated_at,
                   team_members.role,
                   (SELECT COUNT(*) FROM team_members counted WHERE counted.team_id = teams.id) AS member_count
            FROM teams
            JOIN team_members ON team_members.team_id = teams.id AND team_members.steam_id = $1
            ORDER BY teams.created_at ASC, teams.id ASC
            "#,
        )
        .bind(&user.steam_id)
        .fetch_all(&state.pool)
        .await?)
    })
    .await?;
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

#[derive(sqlx::FromRow)]
struct TeamListRow {
    id: Uuid,
    name: String,
    owner_steam_id: String,
    invite_code: String,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    role: String,
    member_count: i64,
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
        let mut tx = state.pool.begin().await?;
        let inserted = log_sql("write", "teams.insert", 1, async {
            sqlx::query(
                r#"
                INSERT INTO teams (id, name, owner_steam_id, invite_code, created_at, updated_at)
                VALUES ($1, $2, $3, $4, NOW(), NOW())
                "#,
            )
            .bind(id)
            .bind(&name)
            .bind(&user.steam_id)
            .bind(&invite_code)
            .execute(&mut *tx)
            .await
        })
        .await;
        let Err(err) = inserted else {
            log_db("write", "team_members.insert_owner", 1, async {
                sqlx::query(
                    r#"
                    INSERT INTO team_members (team_id, steam_id, role, joined_at)
                    VALUES ($1, $2, $3, NOW())
                    "#,
                )
                .bind(id)
                .bind(&user.steam_id)
                .bind(ROLE_OWNER)
                .execute(&mut *tx)
                .await?;
                Ok(())
            })
            .await?;
            tx.commit().await?;
            let team = load_team(&state, id).await?;
            let body = detail_for(&state, &team, &user.steam_id).await?;
            return Ok((StatusCode::CREATED, Json(body)));
        };
        if is_unique_violation(&err) {
            continue;
        }
        return Err(err.into());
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
        let updated = log_sql("write", "teams.rotate_invite", 1, async {
            sqlx::query(
                r#"
                UPDATE teams
                SET invite_code = $1, updated_at = NOW()
                WHERE id = $2 AND owner_steam_id = $3
                "#,
            )
            .bind(&invite_code)
            .bind(team.id)
            .bind(&user.steam_id)
            .execute(&state.pool)
            .await
        })
        .await;
        match updated {
            Ok(done) if done.rows_affected() == 1 => {
                return Ok(Json(InviteBody { invite_code }));
            }
            Ok(_) => return Err(AppError::NotFound),
            Err(err) if is_unique_violation(&err) => continue,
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
    let team = log_db("read", "teams.by_invite", 0, async {
        Ok(sqlx::query_as::<_, TeamRow>(
            r#"
            SELECT id, name, owner_steam_id, invite_code, created_at, updated_at
            FROM teams
            WHERE invite_code = $1
            "#,
        )
        .bind(invite_code)
        .fetch_optional(&state.pool)
        .await?)
    })
    .await?;
    let Some(team) = team else {
        return Err(AppError::NotFound);
    };
    log_db("write", "team_members.join", 1, async {
        sqlx::query(
            r#"
            INSERT INTO team_members (team_id, steam_id, role, joined_at)
            VALUES ($1, $2, $3, NOW())
            ON CONFLICT (team_id, steam_id) DO NOTHING
            "#,
        )
        .bind(team.id)
        .bind(&user.steam_id)
        .bind(ROLE_MEMBER)
        .execute(&state.pool)
        .await?;
        Ok(())
    })
    .await?;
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
    let Some(actor_role) = member_role(&state.pool, team.id, &user.steam_id).await? else {
        return Err(AppError::Forbidden);
    };
    let Some(target_role) = member_role(&state.pool, team.id, target).await? else {
        return Err(AppError::NotFound);
    };
    let leaving = user.steam_id == target;
    if !leaving && actor_role != ROLE_OWNER {
        return Err(AppError::Forbidden);
    }
    if target_role == ROLE_OWNER {
        let owners = owner_count(&state.pool, team.id).await?;
        if owners <= 1 {
            return Err(AppError::BadRequest(
                "cannot remove the last owner".to_string(),
            ));
        }
    }
    let removed = log_db("write", "team_members.remove", 1, async {
        Ok(
            sqlx::query("DELETE FROM team_members WHERE team_id = $1 AND steam_id = $2")
                .bind(team.id)
                .bind(target)
                .execute(&state.pool)
                .await?,
        )
    })
    .await?;
    if removed.rows_affected() == 0 {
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
    let mut tx = state.pool.begin().await?;
    log_db("write", "demo_notes.unshare_team", 0, async {
        sqlx::query(
            r#"
            UPDATE demo_notes
            SET visibility = 'private',
                team_id = NULL,
                share_slug = NULL,
                version = version + 1,
                updated_at = NOW()
            WHERE team_id = $1
            "#,
        )
        .bind(team.id)
        .execute(&mut *tx)
        .await?;
        Ok(())
    })
    .await?;
    log_db("write", "playbooks.unshare_team", 0, async {
        sqlx::query(
            r#"
            UPDATE playbooks
            SET visibility = 'private',
                team_id = NULL,
                share_slug = NULL,
                version = version + 1,
                updated_at = NOW()
            WHERE team_id = $1
            "#,
        )
        .bind(team.id)
        .execute(&mut *tx)
        .await?;
        Ok(())
    })
    .await?;
    let deleted = log_db("write", "teams.delete", 1, async {
        Ok(
            sqlx::query("DELETE FROM teams WHERE id = $1 AND owner_steam_id = $2")
                .bind(team.id)
                .bind(&user.steam_id)
                .execute(&mut *tx)
                .await?,
        )
    })
    .await?;
    if deleted.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
