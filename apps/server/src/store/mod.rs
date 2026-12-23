//! Persistence behind a storage trait so HTTP handlers stay backend-agnostic.
//!
//! Production uses [`PostgresStore`]. Tests default to [`InMemoryStore`].

mod memory;
mod postgres;

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use serde::Serialize;
use uuid::Uuid;

use crate::db::User;
use crate::error::{AppError, AppResult};

pub use memory::InMemoryStore;
pub use postgres::PostgresStore;

/// Unique constraint failed (invite code, share slug, note key, or client id).
#[derive(Debug)]
pub enum StoreWriteError {
    UniqueViolation,
    Other(AppError),
}

impl From<AppError> for StoreWriteError {
    fn from(err: AppError) -> Self {
        Self::Other(err)
    }
}

impl From<sqlx::Error> for StoreWriteError {
    fn from(err: sqlx::Error) -> Self {
        if crate::ids::is_unique_violation(&err) {
            Self::UniqueViolation
        } else {
            Self::Other(err.into())
        }
    }
}

impl From<StoreWriteError> for AppError {
    fn from(err: StoreWriteError) -> Self {
        match err {
            StoreWriteError::UniqueViolation => {
                AppError::Internal("unique constraint violated".to_string())
            }
            StoreWriteError::Other(err) => err,
        }
    }
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct TeamRecord {
    pub id: Uuid,
    pub name: String,
    pub owner_steam_id: String,
    pub invite_code: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct TeamListRecord {
    pub id: Uuid,
    pub name: String,
    pub owner_steam_id: String,
    pub invite_code: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub role: String,
    pub member_count: i64,
}

#[derive(Debug, Clone, sqlx::FromRow, Serialize)]
pub struct MemberRecord {
    pub steam_id: String,
    pub display_name: String,
    pub role: String,
    pub joined_at: DateTime<Utc>,
}

#[derive(Debug, Clone, sqlx::FromRow, Serialize)]
pub struct NoteRecord {
    pub id: Uuid,
    pub demo_hash: String,
    pub owner_steam_id: String,
    pub visibility: String,
    pub team_id: Option<Uuid>,
    pub share_slug: Option<String>,
    pub payload: serde_json::Value,
    pub version: i64,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone)]
pub struct NoteWrite {
    pub demo_hash: String,
    pub owner_steam_id: String,
    pub visibility: String,
    pub team_id: Option<Uuid>,
    pub share_slug: Option<String>,
    pub payload: serde_json::Value,
}

#[derive(Debug, Clone, sqlx::FromRow, Serialize)]
pub struct PlaybookRecord {
    pub id: Uuid,
    pub client_id: Option<String>,
    pub owner_steam_id: String,
    pub title: String,
    pub map_name: Option<String>,
    pub visibility: String,
    pub team_id: Option<Uuid>,
    pub share_slug: Option<String>,
    pub payload: serde_json::Value,
    pub version: i64,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone)]
pub struct PlaybookWrite {
    pub id: Uuid,
    pub client_id: Option<String>,
    pub owner_steam_id: String,
    pub title: String,
    pub map_name: Option<String>,
    pub visibility: String,
    pub team_id: Option<Uuid>,
    pub share_slug: Option<String>,
    pub payload: serde_json::Value,
}

#[derive(Debug, Clone, sqlx::FromRow, Serialize)]
pub struct SavedRoundSummary {
    pub id: Uuid,
    pub owner_id: String,
    pub team_id: Option<Uuid>,
    pub visibility: String,
    pub share_slug: Option<String>,
    pub title: String,
    pub map_name: String,
    pub round_numbers: Vec<i32>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct SavedRoundRecord {
    pub id: Uuid,
    pub owner_id: String,
    pub team_id: Option<Uuid>,
    pub visibility: String,
    pub share_slug: Option<String>,
    pub title: String,
    pub map_name: String,
    pub round_numbers: Vec<i32>,
    pub payload_gzip: Vec<u8>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone)]
pub struct SavedRoundWrite {
    pub id: Uuid,
    pub owner_id: String,
    pub team_id: Option<Uuid>,
    pub visibility: String,
    pub share_slug: Option<String>,
    pub title: String,
    pub map_name: String,
    pub round_numbers: Vec<i32>,
    pub payload_gzip: Vec<u8>,
}

/// Async persistence for users, sessions, teams, notes, playbooks, and saved rounds.
#[async_trait]
pub trait Store: Send + Sync {
    async fn ping(&self) -> AppResult<()>;

    async fn upsert_user(
        &self,
        steam_id: &str,
        display_name: &str,
        avatar_url: Option<&str>,
    ) -> AppResult<User>;
    async fn upsert_user_preserving_profile(
        &self,
        steam_id: &str,
        fallback_name: &str,
    ) -> AppResult<User>;
    async fn update_display_name(&self, steam_id: &str, display_name: &str) -> AppResult<User>;
    async fn insert_session(&self, token_hash: &str, steam_id: &str) -> AppResult<()>;
    async fn user_for_session(&self, token_hash: &str) -> AppResult<Option<User>>;
    async fn delete_session(&self, token_hash: &str) -> AppResult<()>;

    async fn team_exists(&self, team_id: Uuid) -> AppResult<bool>;
    async fn get_team(&self, id: Uuid) -> AppResult<Option<TeamRecord>>;
    async fn list_teams_for_user(&self, steam_id: &str) -> AppResult<Vec<TeamListRecord>>;
    async fn members_of(&self, team_id: Uuid) -> AppResult<Vec<MemberRecord>>;
    async fn member_role(&self, team_id: Uuid, steam_id: &str) -> AppResult<Option<String>>;
    async fn owner_count(&self, team_id: Uuid) -> AppResult<i64>;
    async fn insert_team_with_owner(
        &self,
        id: Uuid,
        name: &str,
        owner_steam_id: &str,
        invite_code: &str,
    ) -> Result<(), StoreWriteError>;
    async fn rotate_invite(
        &self,
        team_id: Uuid,
        owner_steam_id: &str,
        invite_code: &str,
    ) -> Result<u64, StoreWriteError>;
    async fn team_by_invite(&self, invite_code: &str) -> AppResult<Option<TeamRecord>>;
    async fn join_team(&self, team_id: Uuid, steam_id: &str) -> AppResult<()>;
    async fn remove_member(&self, team_id: Uuid, steam_id: &str) -> AppResult<u64>;
    async fn delete_team(&self, team_id: Uuid, owner_steam_id: &str) -> AppResult<u64>;

    async fn list_notes(
        &self,
        steam_id: &str,
        demo_hash: Option<&str>,
    ) -> AppResult<Vec<NoteRecord>>;
    async fn note_for_owner_demo(
        &self,
        steam_id: &str,
        demo_hash: &str,
        op: &'static str,
    ) -> AppResult<Option<NoteRecord>>;
    async fn upsert_note(&self, write: NoteWrite) -> Result<NoteRecord, StoreWriteError>;
    async fn note_owner(&self, id: Uuid) -> AppResult<Option<String>>;
    async fn delete_note(&self, id: Uuid, owner_steam_id: &str) -> AppResult<()>;
    async fn note_by_slug(&self, share_slug: &str) -> AppResult<Option<NoteRecord>>;

    async fn list_playbooks(&self, steam_id: &str) -> AppResult<Vec<PlaybookRecord>>;
    async fn playbook_by_client(
        &self,
        steam_id: &str,
        client_id: &str,
    ) -> AppResult<Option<PlaybookRecord>>;
    async fn playbook_by_id(&self, id: Uuid) -> AppResult<Option<PlaybookRecord>>;
    async fn insert_playbook(
        &self,
        write: PlaybookWrite,
    ) -> Result<PlaybookRecord, StoreWriteError>;
    async fn update_playbook(
        &self,
        write: PlaybookWrite,
    ) -> Result<PlaybookRecord, StoreWriteError>;
    async fn delete_playbook(&self, id: Uuid, owner_steam_id: &str) -> AppResult<()>;
    async fn playbook_by_slug(&self, share_slug: &str) -> AppResult<Option<PlaybookRecord>>;

    async fn insert_saved_round(
        &self,
        write: SavedRoundWrite,
    ) -> Result<SavedRoundRecord, StoreWriteError>;
    async fn list_saved_rounds(&self, steam_id: &str) -> AppResult<Vec<SavedRoundSummary>>;
    async fn saved_round_by_id(&self, id: Uuid) -> AppResult<Option<SavedRoundRecord>>;
    async fn saved_round_owner(&self, id: Uuid) -> AppResult<Option<String>>;
    async fn delete_saved_round(&self, id: Uuid, owner_id: &str) -> AppResult<()>;
    async fn saved_round_by_slug(&self, share_slug: &str) -> AppResult<Option<SavedRoundRecord>>;
}
