//! Named values for the optional self-hosted API.

/// HMAC session cookie. HttpOnly; SameSite=Lax.
pub const SESSION_COOKIE_NAME: &str = "cs2analyzer_session";

/// Session lifetime stored in PostgreSQL and on the cookie.
pub const SESSION_TTL_DAYS: i64 = 30;

/// Entropy for the raw session token before HMAC.
pub const SESSION_TOKEN_BYTES: usize = 32;

/// `SESSION_SECRET` must be at least this many bytes.
pub const MIN_SESSION_SECRET_BYTES: usize = 32;

pub const DEFAULT_BIND_ADDR: &str = "0.0.0.0:8080";

pub const DEFAULT_STEAM_OPENID_URL: &str = "https://steamcommunity.com/openid/login";

pub const DEFAULT_STEAM_API_BASE_URL: &str = "https://api.steampowered.com";

pub const STEAM_OPENID_NS: &str = "http://specs.openid.net/auth/2.0";

pub const STEAM_OPENID_IDENTITY_SELECT: &str = "http://specs.openid.net/auth/2.0/identifier_select";

pub const STEAM_CLAIMED_ID_PREFIX_HTTPS: &str = "https://steamcommunity.com/openid/id/";

pub const STEAM_CLAIMED_ID_PREFIX_HTTP: &str = "http://steamcommunity.com/openid/id/";

/// SteamID64 values are 17 decimal digits.
pub const STEAM_ID64_LEN: usize = 17;

pub const STEAM_CALLBACK_PATH: &str = "/api/v1/auth/steam/callback";

/// Correlation header accepted from clients and echoed on every response.
pub const REQUEST_ID_HEADER: &str = "x-request-id";

/// Incoming request IDs longer than this are replaced with a generated UUID.
pub const MAX_REQUEST_ID_LEN: usize = 128;

/// Custom display names are trimmed and must stay within this character range.
pub const MIN_DISPLAY_NAME_CHARS: usize = 1;
pub const MAX_DISPLAY_NAME_CHARS: usize = 64;

/// Invite codes are short enough to read aloud and long enough to avoid guesses.
pub const INVITE_CODE_LEN: usize = 10;

/// Share slugs are unguessable URL tokens for link and team visibility.
pub const SHARE_SLUG_LEN: usize = 16;

/// JSONB note and playbook documents. Kept under the Caddy body cap.
pub const MAX_PAYLOAD_BYTES: usize = 2 * 1024 * 1024;

/// Request body cap, slightly above `MAX_PAYLOAD_BYTES` so the handler can
/// return a JSON 413 instead of an empty framework rejection.
pub const MAX_HTTP_BODY_BYTES: usize = MAX_PAYLOAD_BYTES + 64 * 1024;

pub const MAX_TEAM_NAME_LEN: usize = 80;

pub const MAX_PLAYBOOK_TITLE_LEN: usize = 120;

pub const MAX_MAP_NAME_LEN: usize = 64;

pub const MAX_DEMO_HASH_LEN: usize = 512;

pub const MAX_CLIENT_ID_LEN: usize = 128;

pub const VISIBILITY_PRIVATE: &str = "private";

pub const VISIBILITY_TEAM: &str = "team";

pub const VISIBILITY_LINK: &str = "link";

pub const ROLE_OWNER: &str = "owner";

pub const ROLE_MEMBER: &str = "member";
