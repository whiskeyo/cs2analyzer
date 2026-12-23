use uuid::Uuid;

use crate::error::AppResult;
use crate::store::Store;

pub async fn member_role(
    store: &dyn Store,
    team_id: Uuid,
    steam_id: &str,
) -> AppResult<Option<String>> {
    store.member_role(team_id, steam_id).await
}

pub async fn is_member(store: &dyn Store, team_id: Uuid, steam_id: &str) -> AppResult<bool> {
    Ok(member_role(store, team_id, steam_id).await?.is_some())
}

pub async fn owner_count(store: &dyn Store, team_id: Uuid) -> AppResult<i64> {
    store.owner_count(team_id).await
}
