use axum_extra::extract::cookie::CookieJar;
use uuid::Uuid;

use crate::auth::routes::optional_user;
use crate::constants::{VISIBILITY_LINK, VISIBILITY_TEAM};
use crate::db::log_db;
use crate::error::{AppError, AppResult};
use crate::ids::random_code;
use crate::membership::is_member;
use crate::AppState;

/// Visibility stored on notes and playbooks.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Visibility {
    Private,
    Team,
    Link,
}

impl Visibility {
    pub fn parse(value: &str) -> AppResult<Self> {
        match value.trim() {
            "private" => Ok(Self::Private),
            "team" => Ok(Self::Team),
            "link" => Ok(Self::Link),
            _ => Err(AppError::BadRequest(
                "visibility must be private, team, or link".to_string(),
            )),
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Private => "private",
            Self::Team => "team",
            Self::Link => "link",
        }
    }
}

pub struct ResolvedShare {
    pub visibility: Visibility,
    pub team_id: Option<Uuid>,
    pub share_slug: Option<String>,
}

/// `link` and `team` keep or mint a share slug. `private` clears it.
/// Team visibility requires the caller to belong to `team_id`.
pub async fn resolve_share(
    state: &AppState,
    steam_id: &str,
    visibility: Visibility,
    team_id: Option<Uuid>,
    existing_slug: Option<String>,
) -> AppResult<ResolvedShare> {
    match visibility {
        Visibility::Private => Ok(ResolvedShare {
            visibility,
            team_id: None,
            share_slug: None,
        }),
        Visibility::Link => Ok(ResolvedShare {
            visibility,
            team_id: None,
            share_slug: Some(
                existing_slug.unwrap_or_else(|| random_code(crate::constants::SHARE_SLUG_LEN)),
            ),
        }),
        Visibility::Team => {
            let Some(team_id) = team_id else {
                return Err(AppError::BadRequest(
                    "team_id is required when visibility is team".to_string(),
                ));
            };
            let exists = log_db("read", "teams.exists", 0, async {
                Ok(
                    sqlx::query_scalar::<_, i32>("SELECT 1 FROM teams WHERE id = $1")
                        .bind(team_id)
                        .fetch_optional(&state.pool)
                        .await?,
                )
            })
            .await?;
            if exists.is_none() {
                return Err(AppError::BadRequest("unknown team".to_string()));
            }
            if !is_member(&state.pool, team_id, steam_id).await? {
                return Err(AppError::Forbidden);
            }
            Ok(ResolvedShare {
                visibility,
                team_id: Some(team_id),
                share_slug: Some(
                    existing_slug.unwrap_or_else(|| random_code(crate::constants::SHARE_SLUG_LEN)),
                ),
            })
        }
    }
}

/// Shared reads: link is public, team needs a member session, private is hidden.
pub async fn authorize_share(
    state: &AppState,
    jar: &CookieJar,
    visibility: &str,
    team_id: Option<Uuid>,
) -> AppResult<()> {
    if visibility == VISIBILITY_LINK {
        return Ok(());
    }
    if visibility == VISIBILITY_TEAM {
        let Some(team_id) = team_id else {
            return Err(AppError::NotFound);
        };
        let Some(user) = optional_user(state, jar).await? else {
            return Err(AppError::Unauthorized);
        };
        if is_member(&state.pool, team_id, &user.steam_id).await? {
            return Ok(());
        }
        return Err(AppError::Forbidden);
    }
    Err(AppError::NotFound)
}
