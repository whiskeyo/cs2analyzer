use axum_extra::extract::cookie::CookieJar;
use uuid::Uuid;

use crate::auth::routes::optional_user;
use crate::error::{AppError, AppResult};
use crate::membership::is_member;
use crate::rooms::store::{RoomInfo, RoomVisibility};
use crate::AppState;

/// Link rooms are public. Team rooms require a member session.
pub async fn ensure_room_access(
    state: &AppState,
    jar: &CookieJar,
    id: Uuid,
) -> AppResult<RoomInfo> {
    let Some(info) = state.rooms.info(id).await else {
        return Err(AppError::NotFound);
    };
    match info.visibility {
        RoomVisibility::Link => Ok(info),
        RoomVisibility::Team => {
            let Some(team_id) = info.team_id else {
                return Err(AppError::NotFound);
            };
            let Some(user) = optional_user(state, jar).await? else {
                return Err(AppError::Unauthorized);
            };
            if is_member(state.store.as_ref(), team_id, &user.steam_id).await? {
                Ok(info)
            } else {
                Err(AppError::Forbidden)
            }
        }
    }
}
