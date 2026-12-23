//! In-memory [`Store`] for tests and local runs without PostgreSQL.

use std::collections::HashMap;

use async_trait::async_trait;
use chrono::{Duration, Utc};
use tokio::sync::RwLock;
use uuid::Uuid;

use super::{
    MemberRecord, NoteRecord, NoteWrite, PlaybookRecord, PlaybookWrite, SavedRoundRecord,
    SavedRoundSummary, SavedRoundWrite, Store, StoreWriteError, TeamListRecord, TeamRecord,
};
use crate::constants::{ROLE_MEMBER, ROLE_OWNER, SESSION_TTL_DAYS};
use crate::db::{log_db, User};
use crate::error::{AppError, AppResult};

#[derive(Clone)]
struct UserRow {
    user: User,
}

#[derive(Clone)]
struct SessionRow {
    steam_id: String,
    expires_at: chrono::DateTime<Utc>,
}

#[derive(Clone)]
struct MemberRow {
    role: String,
    joined_at: chrono::DateTime<Utc>,
}

#[derive(Default)]
struct Inner {
    users: HashMap<String, UserRow>,
    sessions: HashMap<String, SessionRow>,
    teams: HashMap<Uuid, TeamRecord>,
    members: HashMap<(Uuid, String), MemberRow>,
    notes: HashMap<Uuid, NoteRecord>,
    playbooks: HashMap<Uuid, PlaybookRecord>,
    saved_rounds: HashMap<Uuid, SavedRoundRecord>,
}

/// Thread-safe in-memory store with the same uniqueness and cascade rules as Postgres.
pub struct InMemoryStore {
    inner: RwLock<Inner>,
}

impl InMemoryStore {
    pub fn new() -> Self {
        Self {
            inner: RwLock::new(Inner::default()),
        }
    }
}

impl Default for InMemoryStore {
    fn default() -> Self {
        Self::new()
    }
}

fn invite_taken(inner: &Inner, invite_code: &str, except: Option<Uuid>) -> bool {
    inner
        .teams
        .values()
        .any(|team| team.invite_code == invite_code && except != Some(team.id))
}

fn slug_taken_notes(inner: &Inner, slug: &str, except: Option<Uuid>) -> bool {
    inner
        .notes
        .values()
        .any(|note| note.share_slug.as_deref() == Some(slug) && except != Some(note.id))
}

fn slug_taken_playbooks(inner: &Inner, slug: &str, except: Option<Uuid>) -> bool {
    inner
        .playbooks
        .values()
        .any(|book| book.share_slug.as_deref() == Some(slug) && except != Some(book.id))
}

fn slug_taken_rounds(inner: &Inner, slug: &str, except: Option<Uuid>) -> bool {
    inner
        .saved_rounds
        .values()
        .any(|row| row.share_slug.as_deref() == Some(slug) && except != Some(row.id))
}

fn member_team_ids(inner: &Inner, steam_id: &str) -> Vec<Uuid> {
    inner
        .members
        .keys()
        .filter(|(_, member)| member == steam_id)
        .map(|(team_id, _)| *team_id)
        .collect()
}

#[async_trait]
impl Store for InMemoryStore {
    async fn ping(&self) -> AppResult<()> {
        log_db("read", "health.ping", 1, async { Ok(()) }).await
    }

    async fn upsert_user(
        &self,
        steam_id: &str,
        display_name: &str,
        avatar_url: Option<&str>,
    ) -> AppResult<User> {
        log_db("write", "users.upsert", 1, async {
            let mut inner = self.inner.write().await;
            let user = if let Some(existing) = inner.users.get_mut(steam_id) {
                existing.user.display_name = display_name.to_string();
                if let Some(avatar_url) = avatar_url {
                    existing.user.avatar_url = Some(avatar_url.to_string());
                }
                existing.user.clone()
            } else {
                let user = User {
                    steam_id: steam_id.to_string(),
                    display_name: display_name.to_string(),
                    avatar_url: avatar_url.map(ToOwned::to_owned),
                };
                inner
                    .users
                    .insert(steam_id.to_string(), UserRow { user: user.clone() });
                user
            };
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
            let mut inner = self.inner.write().await;
            if let Some(existing) = inner.users.get(steam_id) {
                return Ok(existing.user.clone());
            }
            let user = User {
                steam_id: steam_id.to_string(),
                display_name: fallback_name.to_string(),
                avatar_url: None,
            };
            inner
                .users
                .insert(steam_id.to_string(), UserRow { user: user.clone() });
            Ok(user)
        })
        .await
    }

    async fn update_display_name(&self, steam_id: &str, display_name: &str) -> AppResult<User> {
        log_db("write", "users.update_display_name", 1, async {
            let mut inner = self.inner.write().await;
            let Some(existing) = inner.users.get_mut(steam_id) else {
                return Err(AppError::Internal(
                    "no rows returned by a query that expected to return at least one row"
                        .to_string(),
                ));
            };
            existing.user.display_name = display_name.to_string();
            Ok(existing.user.clone())
        })
        .await
    }

    async fn insert_session(&self, token_hash: &str, steam_id: &str) -> AppResult<()> {
        log_db("write", "sessions.insert", 1, async {
            let mut inner = self.inner.write().await;
            if !inner.users.contains_key(steam_id) {
                return Err(AppError::Internal(
                    "sessions.steam_id references a missing user".to_string(),
                ));
            }
            if inner.sessions.contains_key(token_hash) {
                return Err(AppError::Internal(
                    "duplicate session token hash".to_string(),
                ));
            }
            inner.sessions.insert(
                token_hash.to_string(),
                SessionRow {
                    steam_id: steam_id.to_string(),
                    expires_at: Utc::now() + Duration::days(SESSION_TTL_DAYS),
                },
            );
            Ok(())
        })
        .await
    }

    async fn user_for_session(&self, token_hash: &str) -> AppResult<Option<User>> {
        log_db("read", "sessions.user_for_session", 0, async {
            let inner = self.inner.read().await;
            let Some(session) = inner.sessions.get(token_hash) else {
                return Ok(None);
            };
            if session.expires_at <= Utc::now() {
                return Ok(None);
            }
            Ok(inner
                .users
                .get(&session.steam_id)
                .map(|row| row.user.clone()))
        })
        .await
    }

    async fn delete_session(&self, token_hash: &str) -> AppResult<()> {
        log_db("write", "sessions.delete", 0, async {
            self.inner.write().await.sessions.remove(token_hash);
            Ok(())
        })
        .await
    }

    async fn team_exists(&self, team_id: Uuid) -> AppResult<bool> {
        log_db("read", "teams.exists", 0, async {
            Ok(self.inner.read().await.teams.contains_key(&team_id))
        })
        .await
    }

    async fn get_team(&self, id: Uuid) -> AppResult<Option<TeamRecord>> {
        log_db("read", "teams.get", 0, async {
            Ok(self.inner.read().await.teams.get(&id).cloned())
        })
        .await
    }

    async fn list_teams_for_user(&self, steam_id: &str) -> AppResult<Vec<TeamListRecord>> {
        log_db("read", "teams.list", 0, async {
            let inner = self.inner.read().await;
            let mut rows: Vec<TeamListRecord> = inner
                .teams
                .values()
                .filter_map(|team| {
                    let member = inner.members.get(&(team.id, steam_id.to_string()))?;
                    let member_count = inner
                        .members
                        .keys()
                        .filter(|(team_id, _)| *team_id == team.id)
                        .count() as i64;
                    Some(TeamListRecord {
                        id: team.id,
                        name: team.name.clone(),
                        owner_steam_id: team.owner_steam_id.clone(),
                        invite_code: team.invite_code.clone(),
                        created_at: team.created_at,
                        updated_at: team.updated_at,
                        role: member.role.clone(),
                        member_count,
                    })
                })
                .collect();
            rows.sort_by(|a, b| a.created_at.cmp(&b.created_at).then(a.id.cmp(&b.id)));
            Ok(rows)
        })
        .await
    }

    async fn members_of(&self, team_id: Uuid) -> AppResult<Vec<MemberRecord>> {
        log_db("read", "team_members.list", 0, async {
            let inner = self.inner.read().await;
            let mut rows: Vec<MemberRecord> = inner
                .members
                .iter()
                .filter(|((id, _), _)| *id == team_id)
                .filter_map(|((_, steam_id), member)| {
                    let user = inner.users.get(steam_id)?;
                    Some(MemberRecord {
                        steam_id: steam_id.clone(),
                        display_name: user.user.display_name.clone(),
                        role: member.role.clone(),
                        joined_at: member.joined_at,
                    })
                })
                .collect();
            rows.sort_by(|a, b| {
                a.joined_at
                    .cmp(&b.joined_at)
                    .then(a.steam_id.cmp(&b.steam_id))
            });
            Ok(rows)
        })
        .await
    }

    async fn member_role(&self, team_id: Uuid, steam_id: &str) -> AppResult<Option<String>> {
        log_db("read", "team_members.role", 0, async {
            Ok(self
                .inner
                .read()
                .await
                .members
                .get(&(team_id, steam_id.to_string()))
                .map(|member| member.role.clone()))
        })
        .await
    }

    async fn owner_count(&self, team_id: Uuid) -> AppResult<i64> {
        log_db("read", "team_members.owner_count", 0, async {
            let inner = self.inner.read().await;
            let count = inner
                .members
                .iter()
                .filter(|((id, _), member)| *id == team_id && member.role == ROLE_OWNER)
                .count() as i64;
            Ok(count)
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
        let mut inner = self.inner.write().await;
        if inner.teams.contains_key(&id) || invite_taken(&inner, invite_code, None) {
            log_unique("write", "teams.insert");
            return Err(StoreWriteError::UniqueViolation);
        }
        if !inner.users.contains_key(owner_steam_id) {
            return Err(StoreWriteError::Other(AppError::Internal(
                "teams.owner_steam_id references a missing user".to_string(),
            )));
        }
        let now = Utc::now();
        inner.teams.insert(
            id,
            TeamRecord {
                id,
                name: name.to_string(),
                owner_steam_id: owner_steam_id.to_string(),
                invite_code: invite_code.to_string(),
                created_at: now,
                updated_at: now,
            },
        );
        inner.members.insert(
            (id, owner_steam_id.to_string()),
            MemberRow {
                role: ROLE_OWNER.to_string(),
                joined_at: now,
            },
        );
        log_ok("write", "teams.insert", 1);
        log_ok("write", "team_members.insert_owner", 1);
        Ok(())
    }

    async fn rotate_invite(
        &self,
        team_id: Uuid,
        owner_steam_id: &str,
        invite_code: &str,
    ) -> Result<u64, StoreWriteError> {
        let mut inner = self.inner.write().await;
        if invite_taken(&inner, invite_code, Some(team_id)) {
            log_unique("write", "teams.rotate_invite");
            return Err(StoreWriteError::UniqueViolation);
        }
        let Some(team) = inner.teams.get_mut(&team_id) else {
            log_ok("write", "teams.rotate_invite", 0);
            return Ok(0);
        };
        if team.owner_steam_id != owner_steam_id {
            log_ok("write", "teams.rotate_invite", 0);
            return Ok(0);
        }
        team.invite_code = invite_code.to_string();
        team.updated_at = Utc::now();
        log_ok("write", "teams.rotate_invite", 1);
        Ok(1)
    }

    async fn team_by_invite(&self, invite_code: &str) -> AppResult<Option<TeamRecord>> {
        log_db("read", "teams.by_invite", 0, async {
            Ok(self
                .inner
                .read()
                .await
                .teams
                .values()
                .find(|team| team.invite_code == invite_code)
                .cloned())
        })
        .await
    }

    async fn join_team(&self, team_id: Uuid, steam_id: &str) -> AppResult<()> {
        log_db("write", "team_members.join", 1, async {
            let mut inner = self.inner.write().await;
            if !inner.teams.contains_key(&team_id) {
                return Err(AppError::Internal(
                    "team_members.team_id references a missing team".to_string(),
                ));
            }
            if !inner.users.contains_key(steam_id) {
                return Err(AppError::Internal(
                    "team_members.steam_id references a missing user".to_string(),
                ));
            }
            inner
                .members
                .entry((team_id, steam_id.to_string()))
                .or_insert(MemberRow {
                    role: ROLE_MEMBER.to_string(),
                    joined_at: Utc::now(),
                });
            Ok(())
        })
        .await
    }

    async fn remove_member(&self, team_id: Uuid, steam_id: &str) -> AppResult<u64> {
        log_db("write", "team_members.remove", 1, async {
            let removed = self
                .inner
                .write()
                .await
                .members
                .remove(&(team_id, steam_id.to_string()))
                .is_some();
            Ok(u64::from(removed))
        })
        .await
    }

    async fn delete_team(&self, team_id: Uuid, owner_steam_id: &str) -> AppResult<u64> {
        let mut inner = self.inner.write().await;
        let Some(team) = inner.teams.get(&team_id) else {
            return Ok(0);
        };
        if team.owner_steam_id != owner_steam_id {
            return Ok(0);
        }
        let now = Utc::now();
        log_ok("write", "demo_notes.unshare_team", 0);
        for note in inner.notes.values_mut() {
            if note.team_id == Some(team_id) {
                note.visibility = "private".to_string();
                note.team_id = None;
                note.share_slug = None;
                note.version += 1;
                note.updated_at = now;
            }
        }
        log_ok("write", "playbooks.unshare_team", 0);
        for book in inner.playbooks.values_mut() {
            if book.team_id == Some(team_id) {
                book.visibility = "private".to_string();
                book.team_id = None;
                book.share_slug = None;
                book.version += 1;
                book.updated_at = now;
            }
        }
        for row in inner.saved_rounds.values_mut() {
            if row.team_id == Some(team_id) {
                row.team_id = None;
            }
        }
        inner.members.retain(|(id, _), _| *id != team_id);
        inner.teams.remove(&team_id);
        log_ok("write", "teams.delete", 1);
        Ok(1)
    }

    async fn list_notes(
        &self,
        steam_id: &str,
        demo_hash: Option<&str>,
    ) -> AppResult<Vec<NoteRecord>> {
        log_db("read", "demo_notes.list", 0, async {
            let inner = self.inner.read().await;
            let teams = member_team_ids(&inner, steam_id);
            let mut notes: Vec<NoteRecord> = inner
                .notes
                .values()
                .filter(|note| {
                    let visible = note.owner_steam_id == steam_id
                        || (note.visibility == "team"
                            && note.team_id.is_some_and(|team_id| teams.contains(&team_id)));
                    let hash_ok = demo_hash.is_none_or(|hash| note.demo_hash == hash);
                    visible && hash_ok
                })
                .cloned()
                .collect();
            notes.sort_by(|a, b| b.updated_at.cmp(&a.updated_at).then(a.id.cmp(&b.id)));
            Ok(notes)
        })
        .await
    }

    async fn note_for_owner_demo(
        &self,
        steam_id: &str,
        demo_hash: &str,
        op: &'static str,
    ) -> AppResult<Option<NoteRecord>> {
        log_db("read", op, 0, async {
            Ok(self
                .inner
                .read()
                .await
                .notes
                .values()
                .find(|note| note.owner_steam_id == steam_id && note.demo_hash == demo_hash)
                .cloned())
        })
        .await
    }

    async fn upsert_note(&self, write: NoteWrite) -> Result<NoteRecord, StoreWriteError> {
        let mut inner = self.inner.write().await;
        if !inner.users.contains_key(&write.owner_steam_id) {
            return Err(StoreWriteError::Other(AppError::Internal(
                "demo_notes.owner_steam_id references a missing user".to_string(),
            )));
        }
        if let Some(team_id) = write.team_id {
            if !inner.teams.contains_key(&team_id) {
                return Err(StoreWriteError::Other(AppError::Internal(
                    "demo_notes.team_id references a missing team".to_string(),
                )));
            }
        }
        let existing_id = inner
            .notes
            .values()
            .find(|note| {
                note.owner_steam_id == write.owner_steam_id && note.demo_hash == write.demo_hash
            })
            .map(|note| note.id);
        if let Some(slug) = write.share_slug.as_deref() {
            if slug_taken_notes(&inner, slug, existing_id) {
                log_unique("write", "demo_notes.upsert");
                return Err(StoreWriteError::UniqueViolation);
            }
        }
        let now = Utc::now();
        let record = if let Some(id) = existing_id {
            let Some(note) = inner.notes.get_mut(&id) else {
                return Err(StoreWriteError::Other(AppError::Internal(
                    "note disappeared during upsert".to_string(),
                )));
            };
            note.visibility = write.visibility;
            note.team_id = write.team_id;
            note.share_slug = write.share_slug;
            note.payload = write.payload;
            note.version += 1;
            note.updated_at = now;
            note.clone()
        } else {
            let record = NoteRecord {
                id: Uuid::new_v4(),
                demo_hash: write.demo_hash,
                owner_steam_id: write.owner_steam_id,
                visibility: write.visibility,
                team_id: write.team_id,
                share_slug: write.share_slug,
                payload: write.payload,
                version: 1,
                created_at: now,
                updated_at: now,
            };
            inner.notes.insert(record.id, record.clone());
            record
        };
        log_ok("write", "demo_notes.upsert", 1);
        Ok(record)
    }

    async fn note_owner(&self, id: Uuid) -> AppResult<Option<String>> {
        log_db("read", "demo_notes.owner", 0, async {
            Ok(self
                .inner
                .read()
                .await
                .notes
                .get(&id)
                .map(|note| note.owner_steam_id.clone()))
        })
        .await
    }

    async fn delete_note(&self, id: Uuid, owner_steam_id: &str) -> AppResult<()> {
        log_db("write", "demo_notes.delete", 1, async {
            let mut inner = self.inner.write().await;
            if inner
                .notes
                .get(&id)
                .is_some_and(|note| note.owner_steam_id == owner_steam_id)
            {
                inner.notes.remove(&id);
            }
            Ok(())
        })
        .await
    }

    async fn note_by_slug(&self, share_slug: &str) -> AppResult<Option<NoteRecord>> {
        log_db("read", "demo_notes.shared", 0, async {
            Ok(self
                .inner
                .read()
                .await
                .notes
                .values()
                .find(|note| note.share_slug.as_deref() == Some(share_slug))
                .cloned())
        })
        .await
    }

    async fn list_playbooks(&self, steam_id: &str) -> AppResult<Vec<PlaybookRecord>> {
        log_db("read", "playbooks.list", 0, async {
            let inner = self.inner.read().await;
            let teams = member_team_ids(&inner, steam_id);
            let mut books: Vec<PlaybookRecord> = inner
                .playbooks
                .values()
                .filter(|book| {
                    book.owner_steam_id == steam_id
                        || (book.visibility == "team"
                            && book.team_id.is_some_and(|team_id| teams.contains(&team_id)))
                })
                .cloned()
                .collect();
            books.sort_by(|a, b| b.updated_at.cmp(&a.updated_at).then(a.id.cmp(&b.id)));
            Ok(books)
        })
        .await
    }

    async fn playbook_by_client(
        &self,
        steam_id: &str,
        client_id: &str,
    ) -> AppResult<Option<PlaybookRecord>> {
        log_db("read", "playbooks.by_client", 0, async {
            Ok(self
                .inner
                .read()
                .await
                .playbooks
                .values()
                .find(|book| {
                    book.owner_steam_id == steam_id && book.client_id.as_deref() == Some(client_id)
                })
                .cloned())
        })
        .await
    }

    async fn playbook_by_id(&self, id: Uuid) -> AppResult<Option<PlaybookRecord>> {
        log_db("read", "playbooks.by_id", 0, async {
            Ok(self.inner.read().await.playbooks.get(&id).cloned())
        })
        .await
    }

    async fn insert_playbook(
        &self,
        write: PlaybookWrite,
    ) -> Result<PlaybookRecord, StoreWriteError> {
        let mut inner = self.inner.write().await;
        if inner.playbooks.contains_key(&write.id) {
            log_unique("write", "playbooks.insert");
            return Err(StoreWriteError::UniqueViolation);
        }
        if let Some(client_id) = write.client_id.as_deref() {
            let taken = inner.playbooks.values().any(|book| {
                book.owner_steam_id == write.owner_steam_id
                    && book.client_id.as_deref() == Some(client_id)
            });
            if taken {
                log_unique("write", "playbooks.insert");
                return Err(StoreWriteError::UniqueViolation);
            }
        }
        if let Some(slug) = write.share_slug.as_deref() {
            if slug_taken_playbooks(&inner, slug, None) {
                log_unique("write", "playbooks.insert");
                return Err(StoreWriteError::UniqueViolation);
            }
        }
        if !inner.users.contains_key(&write.owner_steam_id) {
            return Err(StoreWriteError::Other(AppError::Internal(
                "playbooks.owner_steam_id references a missing user".to_string(),
            )));
        }
        let now = Utc::now();
        let record = PlaybookRecord {
            id: write.id,
            client_id: write.client_id,
            owner_steam_id: write.owner_steam_id,
            title: write.title,
            map_name: write.map_name,
            visibility: write.visibility,
            team_id: write.team_id,
            share_slug: write.share_slug,
            payload: write.payload,
            version: 1,
            created_at: now,
            updated_at: now,
        };
        inner.playbooks.insert(record.id, record.clone());
        log_ok("write", "playbooks.insert", 1);
        Ok(record)
    }

    async fn update_playbook(
        &self,
        write: PlaybookWrite,
    ) -> Result<PlaybookRecord, StoreWriteError> {
        let mut inner = self.inner.write().await;
        if let Some(client_id) = write.client_id.as_deref() {
            let taken = inner.playbooks.values().any(|book| {
                book.id != write.id
                    && book.owner_steam_id == write.owner_steam_id
                    && book.client_id.as_deref() == Some(client_id)
            });
            if taken {
                log_unique("write", "playbooks.update");
                return Err(StoreWriteError::UniqueViolation);
            }
        }
        if let Some(slug) = write.share_slug.as_deref() {
            if slug_taken_playbooks(&inner, slug, Some(write.id)) {
                log_unique("write", "playbooks.update");
                return Err(StoreWriteError::UniqueViolation);
            }
        }
        let Some(book) = inner.playbooks.get_mut(&write.id) else {
            return Err(StoreWriteError::Other(AppError::Internal(
                "no rows returned by a query that expected to return at least one row".to_string(),
            )));
        };
        if book.owner_steam_id != write.owner_steam_id {
            return Err(StoreWriteError::Other(AppError::Internal(
                "no rows returned by a query that expected to return at least one row".to_string(),
            )));
        }
        book.client_id = write.client_id;
        book.title = write.title;
        book.map_name = write.map_name;
        book.visibility = write.visibility;
        book.team_id = write.team_id;
        book.share_slug = write.share_slug;
        book.payload = write.payload;
        book.version += 1;
        book.updated_at = Utc::now();
        let record = book.clone();
        log_ok("write", "playbooks.update", 1);
        Ok(record)
    }

    async fn delete_playbook(&self, id: Uuid, owner_steam_id: &str) -> AppResult<()> {
        log_db("write", "playbooks.delete", 1, async {
            let mut inner = self.inner.write().await;
            if inner
                .playbooks
                .get(&id)
                .is_some_and(|book| book.owner_steam_id == owner_steam_id)
            {
                inner.playbooks.remove(&id);
            }
            Ok(())
        })
        .await
    }

    async fn playbook_by_slug(&self, share_slug: &str) -> AppResult<Option<PlaybookRecord>> {
        log_db("read", "playbooks.shared", 0, async {
            Ok(self
                .inner
                .read()
                .await
                .playbooks
                .values()
                .find(|book| book.share_slug.as_deref() == Some(share_slug))
                .cloned())
        })
        .await
    }

    async fn insert_saved_round(
        &self,
        write: SavedRoundWrite,
    ) -> Result<SavedRoundRecord, StoreWriteError> {
        let mut inner = self.inner.write().await;
        if inner.saved_rounds.contains_key(&write.id) {
            log_unique("write", "saved_rounds.insert");
            return Err(StoreWriteError::UniqueViolation);
        }
        if let Some(slug) = write.share_slug.as_deref() {
            if slug_taken_rounds(&inner, slug, None) {
                log_unique("write", "saved_rounds.insert");
                return Err(StoreWriteError::UniqueViolation);
            }
        }
        if !inner.users.contains_key(&write.owner_id) {
            return Err(StoreWriteError::Other(AppError::Internal(
                "saved_rounds.owner_id references a missing user".to_string(),
            )));
        }
        let now = Utc::now();
        let record = SavedRoundRecord {
            id: write.id,
            owner_id: write.owner_id,
            team_id: write.team_id,
            visibility: write.visibility,
            share_slug: write.share_slug,
            title: write.title,
            map_name: write.map_name,
            round_numbers: write.round_numbers,
            payload_gzip: write.payload_gzip,
            created_at: now,
            updated_at: now,
        };
        inner.saved_rounds.insert(record.id, record.clone());
        log_ok("write", "saved_rounds.insert", 1);
        Ok(record)
    }

    async fn list_saved_rounds(&self, steam_id: &str) -> AppResult<Vec<SavedRoundSummary>> {
        log_db("read", "saved_rounds.list", 0, async {
            let inner = self.inner.read().await;
            let teams = member_team_ids(&inner, steam_id);
            let mut rows: Vec<SavedRoundSummary> = inner
                .saved_rounds
                .values()
                .filter(|row| {
                    row.owner_id == steam_id
                        || (row.visibility == "team"
                            && row.team_id.is_some_and(|team_id| teams.contains(&team_id)))
                })
                .map(|row| SavedRoundSummary {
                    id: row.id,
                    owner_id: row.owner_id.clone(),
                    team_id: row.team_id,
                    visibility: row.visibility.clone(),
                    share_slug: row.share_slug.clone(),
                    title: row.title.clone(),
                    map_name: row.map_name.clone(),
                    round_numbers: row.round_numbers.clone(),
                    created_at: row.created_at,
                    updated_at: row.updated_at,
                })
                .collect();
            rows.sort_by(|a, b| b.updated_at.cmp(&a.updated_at).then(a.id.cmp(&b.id)));
            Ok(rows)
        })
        .await
    }

    async fn saved_round_by_id(&self, id: Uuid) -> AppResult<Option<SavedRoundRecord>> {
        log_db("read", "saved_rounds.by_id", 0, async {
            Ok(self.inner.read().await.saved_rounds.get(&id).cloned())
        })
        .await
    }

    async fn saved_round_owner(&self, id: Uuid) -> AppResult<Option<String>> {
        log_db("read", "saved_rounds.owner", 0, async {
            Ok(self
                .inner
                .read()
                .await
                .saved_rounds
                .get(&id)
                .map(|row| row.owner_id.clone()))
        })
        .await
    }

    async fn delete_saved_round(&self, id: Uuid, owner_id: &str) -> AppResult<()> {
        log_db("write", "saved_rounds.delete", 1, async {
            let mut inner = self.inner.write().await;
            if inner
                .saved_rounds
                .get(&id)
                .is_some_and(|row| row.owner_id == owner_id)
            {
                inner.saved_rounds.remove(&id);
            }
            Ok(())
        })
        .await
    }

    async fn saved_round_by_slug(&self, share_slug: &str) -> AppResult<Option<SavedRoundRecord>> {
        log_db("read", "saved_rounds.shared", 0, async {
            Ok(self
                .inner
                .read()
                .await
                .saved_rounds
                .values()
                .find(|row| row.share_slug.as_deref() == Some(share_slug))
                .cloned())
        })
        .await
    }
}

fn log_ok(db_op: &'static str, table: &'static str, rows: u64) {
    tracing::info!(
        db_op,
        table,
        duration_ms = 0_u64,
        rows,
        status = "ok",
        "db query"
    );
}

fn log_unique(db_op: &'static str, table: &'static str) {
    tracing::info!(
        db_op,
        table,
        duration_ms = 0_u64,
        status = "error",
        "db query"
    );
}
