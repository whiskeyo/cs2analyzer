-- Selected-round slices for later replay. Raw .dem bytes are never stored.
-- payload_gzip is gzip-compressed JSON of match metadata plus the chosen rounds.

CREATE TABLE saved_rounds (
    id UUID PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users (steam_id) ON DELETE CASCADE,
    team_id UUID REFERENCES teams (id) ON DELETE SET NULL,
    visibility TEXT NOT NULL CHECK (visibility IN ('private', 'team', 'link')),
    share_slug TEXT UNIQUE,
    title TEXT NOT NULL,
    map_name TEXT NOT NULL,
    round_numbers INT[] NOT NULL,
    payload_gzip BYTEA NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX saved_rounds_owner_id_idx ON saved_rounds (owner_id);
CREATE INDEX saved_rounds_team_id_idx ON saved_rounds (team_id);
