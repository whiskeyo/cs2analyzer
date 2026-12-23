-- App-level teams, demo notes, and playbooks.
-- Raw .dem bytes are never stored. Notes are keyed by the client's demo hash.

CREATE TABLE teams (
    id UUID PRIMARY KEY,
    name TEXT NOT NULL,
    owner_steam_id TEXT NOT NULL REFERENCES users (steam_id) ON DELETE CASCADE,
    invite_code TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE team_members (
    team_id UUID NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    steam_id TEXT NOT NULL REFERENCES users (steam_id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('owner', 'member')),
    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (team_id, steam_id)
);

CREATE INDEX team_members_steam_id_idx ON team_members (steam_id);

CREATE TABLE demo_notes (
    id UUID PRIMARY KEY,
    demo_hash TEXT NOT NULL,
    owner_steam_id TEXT NOT NULL REFERENCES users (steam_id) ON DELETE CASCADE,
    visibility TEXT NOT NULL CHECK (visibility IN ('private', 'team', 'link')),
    team_id UUID REFERENCES teams (id) ON DELETE SET NULL,
    share_slug TEXT UNIQUE,
    payload JSONB NOT NULL,
    version BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (owner_steam_id, demo_hash)
);

CREATE INDEX demo_notes_team_id_idx ON demo_notes (team_id);

CREATE TABLE playbooks (
    id UUID PRIMARY KEY,
    client_id TEXT,
    owner_steam_id TEXT NOT NULL REFERENCES users (steam_id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    map_name TEXT,
    visibility TEXT NOT NULL CHECK (visibility IN ('private', 'team', 'link')),
    team_id UUID REFERENCES teams (id) ON DELETE SET NULL,
    share_slug TEXT UNIQUE,
    payload JSONB NOT NULL,
    version BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX playbooks_owner_idx ON playbooks (owner_steam_id);
CREATE INDEX playbooks_team_id_idx ON playbooks (team_id);

-- One local playbook key maps to one cloud row per owner. NULL client ids stay unconstrained.
CREATE UNIQUE INDEX playbooks_owner_client_idx
    ON playbooks (owner_steam_id, client_id)
    WHERE client_id IS NOT NULL;
