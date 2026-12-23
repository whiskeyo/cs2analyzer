//! PostgreSQL implementation of [`Store`]. Queries, migrations, and constraints
//! stay identical to the previous handler-inline SQL.

use async_trait::async_trait;
use chrono::{Duration, Utc};
use sqlx::PgPool;
use uuid::Uuid;

use super::{
    MemberRecord, NoteRecord, NoteWrite, PlaybookRecord, PlaybookWrite, SavedRoundRecord,
    SavedRoundSummary, SavedRoundWrite, Store, StoreWriteError, TeamListRecord, TeamRecord,
};
use crate::constants::{ROLE_MEMBER, ROLE_OWNER, SESSION_TTL_DAYS};
use crate::db::{log_db, log_sql, DbRows, User};
use crate::error::{AppError, AppResult};

const NOTE_COLUMNS: &str = "id, demo_hash, owner_steam_id, visibility, team_id, share_slug, payload, version, created_at, updated_at";
const PLAYBOOK_COLUMNS: &str = "id, client_id, owner_steam_id, title, map_name, visibility, team_id, share_slug, payload, version, created_at, updated_at";
const LIST_COLUMNS: &str =
    "id, owner_id, team_id, visibility, share_slug, title, map_name, round_numbers, created_at, updated_at";
const FULL_COLUMNS: &str = "id, owner_id, team_id, visibility, share_slug, title, map_name, round_numbers, payload_gzip, created_at, updated_at";

/// Production store backed by a migrated PostgreSQL pool.
#[derive(Clone)]
pub struct PostgresStore {
    pool: PgPool,
}

impl PostgresStore {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub fn pool(&self) -> &PgPool {
        &self.pool
    }
}

impl DbRows for TeamRecord {
    fn row_count(&self, _hint: u64) -> u64 {
        1
    }
}

impl DbRows for NoteRecord {
    fn row_count(&self, _hint: u64) -> u64 {
        1
    }
}

impl DbRows for PlaybookRecord {
    fn row_count(&self, _hint: u64) -> u64 {
        1
    }
}

impl DbRows for SavedRoundSummary {
    fn row_count(&self, _hint: u64) -> u64 {
        1
    }
}

impl DbRows for SavedRoundRecord {
    fn row_count(&self, _hint: u64) -> u64 {
        1
    }
}

#[async_trait]
impl Store for PostgresStore {
    async fn ping(&self) -> AppResult<()> {
        log_db("read", "health.ping", 1, async {
            sqlx::query("SELECT 1").execute(&self.pool).await?;
            Ok(())
        })
        .await
    }

    async fn upsert_user(
        &self,
        steam_id: &str,
        display_name: &str,
        avatar_url: Option<&str>,
    ) -> AppResult<User> {
        log_db("write", "users.upsert", 1, async {
            let user = sqlx::query_as::<_, User>(
                r#"
                INSERT INTO users (steam_id, display_name, avatar_url, created_at, updated_at)
                VALUES ($1, $2, $3, NOW(), NOW())
                ON CONFLICT (steam_id) DO UPDATE
                SET display_name = EXCLUDED.display_name,
                    avatar_url = COALESCE(EXCLUDED.avatar_url, users.avatar_url),
                    updated_at = NOW()
                RETURNING steam_id, display_name, avatar_url
                "#,
            )
            .bind(steam_id)
            .bind(display_name)
            .bind(avatar_url)
            .fetch_one(&self.pool)
            .await?;
            Ok(user)
        })
        .await
    }

    async fn upsert_user_preserving_profile(
        &self,
        steam_id: &str,
        fallback_name: &str,
    ) -> AppResult<User> {
        log_db("write", "users.upsert_preserving_profile", 1, async {
            let user = sqlx::query_as::<_, User>(
                r#"
                INSERT INTO users (steam_id, display_name, avatar_url, created_at, updated_at)
                VALUES ($1, $2, NULL, NOW(), NOW())
                ON CONFLICT (steam_id) DO UPDATE
                SET updated_at = NOW()
                RETURNING steam_id, display_name, avatar_url
                "#,
            )
            .bind(steam_id)
            .bind(fallback_name)
            .fetch_one(&self.pool)
            .await?;
            Ok(user)
        })
        .await
    }

    async fn update_display_name(&self, steam_id: &str, display_name: &str) -> AppResult<User> {
        log_db("write", "users.update_display_name", 1, async {
            let user = sqlx::query_as::<_, User>(
                r#"
                UPDATE users
                SET display_name = $2, updated_at = NOW()
                WHERE steam_id = $1
                RETURNING steam_id, display_name, avatar_url
                "#,
            )
            .bind(steam_id)
            .bind(display_name)
            .fetch_one(&self.pool)
            .await?;
            Ok(user)
        })
        .await
    }

    async fn insert_session(&self, token_hash: &str, steam_id: &str) -> AppResult<()> {
        let expires_at = Utc::now() + Duration::days(SESSION_TTL_DAYS);
        log_db("write", "sessions.insert", 1, async {
            sqlx::query(
                r#"
                INSERT INTO sessions (token_hash, steam_id, expires_at, created_at)
                VALUES ($1, $2, $3, NOW())
                "#,
            )
            .bind(token_hash)
            .bind(steam_id)
            .bind(expires_at)
            .execute(&self.pool)
            .await?;
            Ok(())
        })
        .await
    }

    async fn user_for_session(&self, token_hash: &str) -> AppResult<Option<User>> {
        log_db("read", "sessions.user_for_session", 0, async {
            let user = sqlx::query_as::<_, User>(
                r#"
                SELECT users.steam_id, users.display_name, users.avatar_url
                FROM sessions
                JOIN users ON users.steam_id = sessions.steam_id
                WHERE sessions.token_hash = $1
                  AND sessions.expires_at > NOW()
                "#,
            )
            .bind(token_hash)
            .fetch_optional(&self.pool)
            .await?;
            Ok(user)
        })
        .await
    }

    async fn delete_session(&self, token_hash: &str) -> AppResult<()> {
        log_db("write", "sessions.delete", 0, async {
            sqlx::query("DELETE FROM sessions WHERE token_hash = $1")
                .bind(token_hash)
                .execute(&self.pool)
                .await?;
            Ok(())
        })
        .await
    }

    async fn team_exists(&self, team_id: Uuid) -> AppResult<bool> {
        let exists = log_db("read", "teams.exists", 0, async {
            Ok(
                sqlx::query_scalar::<_, i32>("SELECT 1 FROM teams WHERE id = $1")
                    .bind(team_id)
                    .fetch_optional(&self.pool)
                    .await?,
            )
        })
        .await?;
        Ok(exists.is_some())
    }

    async fn get_team(&self, id: Uuid) -> AppResult<Option<TeamRecord>> {
        log_db("read", "teams.get", 0, async {
            Ok(sqlx::query_as::<_, TeamRecord>(
                r#"
                SELECT id, name, owner_steam_id, invite_code, created_at, updated_at
                FROM teams
                WHERE id = $1
                "#,
            )
            .bind(id)
            .fetch_optional(&self.pool)
            .await?)
        })
        .await
    }

    async fn list_teams_for_user(&self, steam_id: &str) -> AppResult<Vec<TeamListRecord>> {
        log_db("read", "teams.list", 0, async {
            Ok(sqlx::query_as::<_, TeamListRecord>(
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
            .bind(steam_id)
            .fetch_all(&self.pool)
            .await?)
        })
        .await
    }

    async fn members_of(&self, team_id: Uuid) -> AppResult<Vec<MemberRecord>> {
        log_db("read", "team_members.list", 0, async {
            Ok(sqlx::query_as::<_, MemberRecord>(
                r#"
                SELECT team_members.steam_id, users.display_name, team_members.role, team_members.joined_at
                FROM team_members
                JOIN users ON users.steam_id = team_members.steam_id
                WHERE team_members.team_id = $1
                ORDER BY team_members.joined_at ASC, team_members.steam_id ASC
                "#,
            )
            .bind(team_id)
            .fetch_all(&self.pool)
            .await?)
        })
        .await
    }

    async fn member_role(&self, team_id: Uuid, steam_id: &str) -> AppResult<Option<String>> {
        log_db("read", "team_members.role", 0, async {
            Ok(sqlx::query_scalar::<_, String>(
                "SELECT role FROM team_members WHERE team_id = $1 AND steam_id = $2",
            )
            .bind(team_id)
            .bind(steam_id)
            .fetch_optional(&self.pool)
            .await?)
        })
        .await
    }

    async fn owner_count(&self, team_id: Uuid) -> AppResult<i64> {
        log_db("read", "team_members.owner_count", 0, async {
            Ok(sqlx::query_scalar::<_, i64>(
                "SELECT COUNT(*) FROM team_members WHERE team_id = $1 AND role = 'owner'",
            )
            .bind(team_id)
            .fetch_one(&self.pool)
            .await?)
        })
        .await
    }

    async fn insert_team_with_owner(
        &self,
        id: Uuid,
        name: &str,
        owner_steam_id: &str,
        invite_code: &str,
    ) -> Result<(), StoreWriteError> {
        let mut tx = self.pool.begin().await.map_err(AppError::from)?;
        let inserted = log_sql("write", "teams.insert", 1, async {
            sqlx::query(
                r#"
                INSERT INTO teams (id, name, owner_steam_id, invite_code, created_at, updated_at)
                VALUES ($1, $2, $3, $4, NOW(), NOW())
                "#,
            )
            .bind(id)
            .bind(name)
            .bind(owner_steam_id)
            .bind(invite_code)
            .execute(&mut *tx)
            .await
        })
        .await;
        if let Err(err) = inserted {
            return Err(err.into());
        }
        log_db("write", "team_members.insert_owner", 1, async {
            sqlx::query(
                r#"
                INSERT INTO team_members (team_id, steam_id, role, joined_at)
                VALUES ($1, $2, $3, NOW())
                "#,
            )
            .bind(id)
            .bind(owner_steam_id)
            .bind(ROLE_OWNER)
            .execute(&mut *tx)
            .await?;
            Ok(())
        })
        .await?;
        tx.commit().await.map_err(AppError::from)?;
        Ok(())
    }

    async fn rotate_invite(
        &self,
        team_id: Uuid,
        owner_steam_id: &str,
        invite_code: &str,
    ) -> Result<u64, StoreWriteError> {
        let updated = log_sql("write", "teams.rotate_invite", 1, async {
            sqlx::query(
                r#"
                UPDATE teams
                SET invite_code = $1, updated_at = NOW()
                WHERE id = $2 AND owner_steam_id = $3
                "#,
            )
            .bind(invite_code)
            .bind(team_id)
            .bind(owner_steam_id)
            .execute(&self.pool)
            .await
        })
        .await?;
        Ok(updated.rows_affected())
    }

    async fn team_by_invite(&self, invite_code: &str) -> AppResult<Option<TeamRecord>> {
        log_db("read", "teams.by_invite", 0, async {
            Ok(sqlx::query_as::<_, TeamRecord>(
                r#"
                SELECT id, name, owner_steam_id, invite_code, created_at, updated_at
                FROM teams
                WHERE invite_code = $1
                "#,
            )
            .bind(invite_code)
            .fetch_optional(&self.pool)
            .await?)
        })
        .await
    }

    async fn join_team(&self, team_id: Uuid, steam_id: &str) -> AppResult<()> {
        log_db("write", "team_members.join", 1, async {
            sqlx::query(
                r#"
                INSERT INTO team_members (team_id, steam_id, role, joined_at)
                VALUES ($1, $2, $3, NOW())
                ON CONFLICT (team_id, steam_id) DO NOTHING
                "#,
            )
            .bind(team_id)
            .bind(steam_id)
            .bind(ROLE_MEMBER)
            .execute(&self.pool)
            .await?;
            Ok(())
        })
        .await
    }

    async fn remove_member(&self, team_id: Uuid, steam_id: &str) -> AppResult<u64> {
        let removed = log_db("write", "team_members.remove", 1, async {
            Ok(
                sqlx::query("DELETE FROM team_members WHERE team_id = $1 AND steam_id = $2")
                    .bind(team_id)
                    .bind(steam_id)
                    .execute(&self.pool)
                    .await?,
            )
        })
        .await?;
        Ok(removed.rows_affected())
    }

    async fn delete_team(&self, team_id: Uuid, owner_steam_id: &str) -> AppResult<u64> {
        let mut tx = self.pool.begin().await?;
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
            .bind(team_id)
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
            .bind(team_id)
            .execute(&mut *tx)
            .await?;
            Ok(())
        })
        .await?;
        let deleted = log_db("write", "teams.delete", 1, async {
            Ok(
                sqlx::query("DELETE FROM teams WHERE id = $1 AND owner_steam_id = $2")
                    .bind(team_id)
                    .bind(owner_steam_id)
                    .execute(&mut *tx)
                    .await?,
            )
        })
        .await?;
        if deleted.rows_affected() == 0 {
            return Ok(0);
        }
        tx.commit().await?;
        Ok(deleted.rows_affected())
    }

    async fn list_notes(
        &self,
        steam_id: &str,
        demo_hash: Option<&str>,
    ) -> AppResult<Vec<NoteRecord>> {
        let sql = format!(
            r#"
            SELECT {NOTE_COLUMNS}
            FROM demo_notes
            WHERE (
                owner_steam_id = $1
                OR (
                    visibility = 'team'
                    AND team_id IN (SELECT team_id FROM team_members WHERE steam_id = $1)
                )
            )
            AND ($2::text IS NULL OR demo_hash = $2)
            ORDER BY updated_at DESC, id ASC
            "#
        );
        log_db("read", "demo_notes.list", 0, async {
            Ok(sqlx::query_as::<_, NoteRecord>(&sql)
                .bind(steam_id)
                .bind(demo_hash)
                .fetch_all(&self.pool)
                .await?)
        })
        .await
    }

    async fn note_for_owner_demo(
        &self,
        steam_id: &str,
        demo_hash: &str,
        op: &'static str,
    ) -> AppResult<Option<NoteRecord>> {
        let sql = format!(
            "SELECT {NOTE_COLUMNS} FROM demo_notes WHERE owner_steam_id = $1 AND demo_hash = $2"
        );
        log_db("read", op, 0, async {
            Ok(sqlx::query_as::<_, NoteRecord>(&sql)
                .bind(steam_id)
                .bind(demo_hash)
                .fetch_optional(&self.pool)
                .await?)
        })
        .await
    }

    async fn upsert_note(&self, write: NoteWrite) -> Result<NoteRecord, StoreWriteError> {
        let sql = format!(
            r#"
            INSERT INTO demo_notes (
                id, demo_hash, owner_steam_id, visibility, team_id, share_slug, payload, version, created_at, updated_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, 1, NOW(), NOW())
            ON CONFLICT (owner_steam_id, demo_hash) DO UPDATE
            SET visibility = EXCLUDED.visibility,
                team_id = EXCLUDED.team_id,
                share_slug = EXCLUDED.share_slug,
                payload = EXCLUDED.payload,
                version = demo_notes.version + 1,
                updated_at = NOW()
            RETURNING {NOTE_COLUMNS}
            "#
        );
        let inserted = log_sql("write", "demo_notes.upsert", 1, async {
            sqlx::query_as::<_, NoteRecord>(&sql)
                .bind(Uuid::new_v4())
                .bind(&write.demo_hash)
                .bind(&write.owner_steam_id)
                .bind(&write.visibility)
                .bind(write.team_id)
                .bind(&write.share_slug)
                .bind(&write.payload)
                .fetch_one(&self.pool)
                .await
        })
        .await?;
        Ok(inserted)
    }

    async fn note_owner(&self, id: Uuid) -> AppResult<Option<String>> {
        log_db("read", "demo_notes.owner", 0, async {
            Ok(sqlx::query_scalar::<_, String>(
                "SELECT owner_steam_id FROM demo_notes WHERE id = $1",
            )
            .bind(id)
            .fetch_optional(&self.pool)
            .await?)
        })
        .await
    }

    async fn delete_note(&self, id: Uuid, owner_steam_id: &str) -> AppResult<()> {
        log_db("write", "demo_notes.delete", 1, async {
            sqlx::query("DELETE FROM demo_notes WHERE id = $1 AND owner_steam_id = $2")
                .bind(id)
                .bind(owner_steam_id)
                .execute(&self.pool)
                .await?;
            Ok(())
        })
        .await
    }

    async fn note_by_slug(&self, share_slug: &str) -> AppResult<Option<NoteRecord>> {
        let sql = format!("SELECT {NOTE_COLUMNS} FROM demo_notes WHERE share_slug = $1");
        log_db("read", "demo_notes.shared", 0, async {
            Ok(sqlx::query_as::<_, NoteRecord>(&sql)
                .bind(share_slug)
                .fetch_optional(&self.pool)
                .await?)
        })
        .await
    }

    async fn list_playbooks(&self, steam_id: &str) -> AppResult<Vec<PlaybookRecord>> {
        let sql = format!(
            r#"
            SELECT {PLAYBOOK_COLUMNS}
            FROM playbooks
            WHERE owner_steam_id = $1
               OR (
                    visibility = 'team'
                    AND team_id IN (SELECT team_id FROM team_members WHERE steam_id = $1)
               )
            ORDER BY updated_at DESC, id ASC
            "#
        );
        log_db("read", "playbooks.list", 0, async {
            Ok(sqlx::query_as::<_, PlaybookRecord>(&sql)
                .bind(steam_id)
                .fetch_all(&self.pool)
                .await?)
        })
        .await
    }

    async fn playbook_by_client(
        &self,
        steam_id: &str,
        client_id: &str,
    ) -> AppResult<Option<PlaybookRecord>> {
        let sql = format!(
            "SELECT {PLAYBOOK_COLUMNS} FROM playbooks WHERE owner_steam_id = $1 AND client_id = $2"
        );
        log_db("read", "playbooks.by_client", 0, async {
            Ok(sqlx::query_as::<_, PlaybookRecord>(&sql)
                .bind(steam_id)
                .bind(client_id)
                .fetch_optional(&self.pool)
                .await?)
        })
        .await
    }

    async fn playbook_by_id(&self, id: Uuid) -> AppResult<Option<PlaybookRecord>> {
        let sql = format!("SELECT {PLAYBOOK_COLUMNS} FROM playbooks WHERE id = $1");
        log_db("read", "playbooks.by_id", 0, async {
            Ok(sqlx::query_as::<_, PlaybookRecord>(&sql)
                .bind(id)
                .fetch_optional(&self.pool)
                .await?)
        })
        .await
    }

    async fn insert_playbook(
        &self,
        write: PlaybookWrite,
    ) -> Result<PlaybookRecord, StoreWriteError> {
        let sql = format!(
            r#"
            INSERT INTO playbooks (
                id, client_id, owner_steam_id, title, map_name, visibility, team_id,
                share_slug, payload, version, created_at, updated_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, NOW(), NOW())
            RETURNING {PLAYBOOK_COLUMNS}
            "#
        );
        let row = log_sql("write", "playbooks.insert", 1, async {
            sqlx::query_as::<_, PlaybookRecord>(&sql)
                .bind(write.id)
                .bind(&write.client_id)
                .bind(&write.owner_steam_id)
                .bind(&write.title)
                .bind(&write.map_name)
                .bind(&write.visibility)
                .bind(write.team_id)
                .bind(&write.share_slug)
                .bind(&write.payload)
                .fetch_one(&self.pool)
                .await
        })
        .await?;
        Ok(row)
    }

    async fn update_playbook(
        &self,
        write: PlaybookWrite,
    ) -> Result<PlaybookRecord, StoreWriteError> {
        let sql = format!(
            r#"
            UPDATE playbooks
            SET client_id = $2,
                title = $3,
                map_name = $4,
                visibility = $5,
                team_id = $6,
                share_slug = $7,
                payload = $8,
                version = version + 1,
                updated_at = NOW()
            WHERE id = $1 AND owner_steam_id = $9
            RETURNING {PLAYBOOK_COLUMNS}
            "#
        );
        let row = log_sql("write", "playbooks.update", 1, async {
            sqlx::query_as::<_, PlaybookRecord>(&sql)
                .bind(write.id)
                .bind(&write.client_id)
                .bind(&write.title)
                .bind(&write.map_name)
                .bind(&write.visibility)
                .bind(write.team_id)
                .bind(&write.share_slug)
                .bind(&write.payload)
                .bind(&write.owner_steam_id)
                .fetch_one(&self.pool)
                .await
        })
        .await?;
        Ok(row)
    }

    async fn delete_playbook(&self, id: Uuid, owner_steam_id: &str) -> AppResult<()> {
        log_db("write", "playbooks.delete", 1, async {
            sqlx::query("DELETE FROM playbooks WHERE id = $1 AND owner_steam_id = $2")
                .bind(id)
                .bind(owner_steam_id)
                .execute(&self.pool)
                .await?;
            Ok(())
        })
        .await
    }

    async fn playbook_by_slug(&self, share_slug: &str) -> AppResult<Option<PlaybookRecord>> {
        let sql = format!("SELECT {PLAYBOOK_COLUMNS} FROM playbooks WHERE share_slug = $1");
        log_db("read", "playbooks.shared", 0, async {
            Ok(sqlx::query_as::<_, PlaybookRecord>(&sql)
                .bind(share_slug)
                .fetch_optional(&self.pool)
                .await?)
        })
        .await
    }

    async fn insert_saved_round(
        &self,
        write: SavedRoundWrite,
    ) -> Result<SavedRoundRecord, StoreWriteError> {
        let sql = format!(
            r#"
            INSERT INTO saved_rounds (
                id, owner_id, team_id, visibility, share_slug, title, map_name,
                round_numbers, payload_gzip, created_at, updated_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW())
            RETURNING {FULL_COLUMNS}
            "#
        );
        let row = log_sql("write", "saved_rounds.insert", 1, async {
            sqlx::query_as::<_, SavedRoundRecord>(&sql)
                .bind(write.id)
                .bind(&write.owner_id)
                .bind(write.team_id)
                .bind(&write.visibility)
                .bind(&write.share_slug)
                .bind(&write.title)
                .bind(&write.map_name)
                .bind(&write.round_numbers)
                .bind(&write.payload_gzip)
                .fetch_one(&self.pool)
                .await
        })
        .await?;
        Ok(row)
    }

    async fn list_saved_rounds(&self, steam_id: &str) -> AppResult<Vec<SavedRoundSummary>> {
        let sql = format!(
            r#"
            SELECT {LIST_COLUMNS}
            FROM saved_rounds
            WHERE owner_id = $1
               OR (
                    visibility = 'team'
                    AND team_id IN (SELECT team_id FROM team_members WHERE steam_id = $1)
               )
            ORDER BY updated_at DESC, id ASC
            "#
        );
        log_db("read", "saved_rounds.list", 0, async {
            Ok(sqlx::query_as::<_, SavedRoundSummary>(&sql)
                .bind(steam_id)
                .fetch_all(&self.pool)
                .await?)
        })
        .await
    }

    async fn saved_round_by_id(&self, id: Uuid) -> AppResult<Option<SavedRoundRecord>> {
        let sql = format!("SELECT {FULL_COLUMNS} FROM saved_rounds WHERE id = $1");
        log_db("read", "saved_rounds.by_id", 0, async {
            Ok(sqlx::query_as::<_, SavedRoundRecord>(&sql)
                .bind(id)
                .fetch_optional(&self.pool)
                .await?)
        })
        .await
    }

    async fn saved_round_owner(&self, id: Uuid) -> AppResult<Option<String>> {
        log_db("read", "saved_rounds.owner", 0, async {
            Ok(
                sqlx::query_scalar::<_, String>("SELECT owner_id FROM saved_rounds WHERE id = $1")
                    .bind(id)
                    .fetch_optional(&self.pool)
                    .await?,
            )
        })
        .await
    }

    async fn delete_saved_round(&self, id: Uuid, owner_id: &str) -> AppResult<()> {
        log_db("write", "saved_rounds.delete", 1, async {
            sqlx::query("DELETE FROM saved_rounds WHERE id = $1 AND owner_id = $2")
                .bind(id)
                .bind(owner_id)
                .execute(&self.pool)
                .await?;
            Ok(())
        })
        .await
    }

    async fn saved_round_by_slug(&self, share_slug: &str) -> AppResult<Option<SavedRoundRecord>> {
        let sql = format!("SELECT {FULL_COLUMNS} FROM saved_rounds WHERE share_slug = $1");
        log_db("read", "saved_rounds.shared", 0, async {
            Ok(sqlx::query_as::<_, SavedRoundRecord>(&sql)
                .bind(share_slug)
                .fetch_optional(&self.pool)
                .await?)
        })
        .await
    }
}
