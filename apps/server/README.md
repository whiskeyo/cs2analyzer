# CS2 Analyzer backend

Optional self-hosted API for Steam login and later shared features. The static
web app and WASM demo parser still run entirely in the browser when no backend
URL is configured. Demo files are not uploaded by this service.

This crate is a separate Cargo workspace (`apps/server`) so the parser
lockfile and WASM artifacts stay unchanged. WASM builds stay on
`-p cs2analyzer-wasm` and do not compile the API.

## Local development

Requirements: Rust 1.87+, PostgreSQL 16, and a copy of `.env.example`.

```bash
# from the repository root
cp apps/server/.env.example apps/server/.env
# edit SESSION_SECRET and DATABASE_URL

# start only Postgres (or use the root docker-compose.dev.yml)
docker compose -f docker-compose.dev.yml up -d postgres

export DATABASE_URL=postgres://cs2analyzer:cs2analyzer@localhost:5432/cs2analyzer
export SESSION_SECRET=dev-session-secret-min-32-bytes!!
export PUBLIC_BASE_URL=http://localhost:8080
export FRONTEND_ORIGIN=http://localhost:5173
export DEV_AUTH_BYPASS=true

cargo run --manifest-path apps/server/Cargo.toml
```

The API listens on `BIND_ADDR` (default `0.0.0.0:8080`). With
`DEV_AUTH_BYPASS=true`, `POST /api/v1/auth/dev/login` creates a real session
without talking to Steam. That flag defaults to `false` and must stay off in
production.

Frictionless Compose stack (Postgres + backend + Vite, ports on localhost, dev
login enabled):

```bash
docker compose -f docker-compose.dev.yml up --build
```

The `web` service runs the Vite dev server on `http://localhost:5173` with
`VITE_API_URL=http://localhost:8080` and `VITE_DEV_AUTH=true` by default. A
named volume keeps container `node_modules` separate from the host.

## Tests

```bash
cargo fmt --manifest-path apps/server/Cargo.toml --all -- --check
cargo clippy --manifest-path apps/server/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path apps/server/Cargo.toml
```

`cargo test --manifest-path apps/server/Cargo.toml` runs the full handler,
domain, and WebSocket suite against an in-memory store. PostgreSQL is not
required.

Set `DATABASE_URL` to also run the real Postgres integration tests (migrations,
constraints, and SQL round-trips). GitHub Actions `Backend` keeps
`DATABASE_URL` set so CI still verifies PostgreSQL:

```bash
export DATABASE_URL=postgres://cs2analyzer:cs2analyzer@localhost:5432/cs2analyzer
cargo test --manifest-path apps/server/Cargo.toml
```

When `DATABASE_URL` is unset, those Postgres tests skip cleanly.

Steam OpenID callback tests use a local mock of
`openid.mode=check_authentication`.

## Self-hosting (Docker Compose + Cloudflare Tunnel)

The production Compose file is meant for a Linux host with no public IP (for
example a ThinkPad T480):

1. Copy `apps/server/.env.example` to `apps/server/.env` and set strong
   `POSTGRES_PASSWORD` and `SESSION_SECRET` values.
2. Set `PUBLIC_BASE_URL=https://api.cs2analyzer.whiskeyo.pl` and
   `FRONTEND_ORIGIN=https://cs2analyzer.whiskeyo.pl`.
3. Leave `DEV_AUTH_BYPASS=false`.
4. Create a Cloudflare Tunnel and put the token in `CLOUDFLARE_TUNNEL_TOKEN`.
5. Point DNS `api.cs2analyzer.whiskeyo.pl` at that tunnel (CNAME to
   `<tunnel-id>.cfargotunnel.com`).
6. In the tunnel public hostname config, send traffic to `http://caddy:80`.

```bash
cd apps/server
docker compose --env-file .env up -d --build
docker compose --env-file .env --profile tunnel up -d
```

Caddy reverse-proxies `/api/*`, `/ws/*`, and `/healthz` to the backend, sets
security headers, limits request bodies, and forwards WebSocket upgrades.
Postgres data lives in the `postgres_data` volume.

## Auth endpoints

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/healthz` | Readiness; checks PostgreSQL |
| `GET` | `/api/v1/health` | Liveness |
| `GET` | `/api/v1/auth/steam/login` | Redirect to Steam OpenID 2.0 |
| `GET` | `/api/v1/auth/steam/callback` | Verify assertion, set session cookie |
| `GET` | `/api/v1/auth/me` | Current user or `401` |
| `PATCH` | `/api/v1/auth/me` | Set `displayName` (1–64 chars) for the signed-in user |
| `POST` | `/api/v1/auth/logout` | Delete session and clear cookie |
| `POST` | `/api/v1/auth/dev/login` | Dev/E2E only; omitted unless bypass is on |

Session cookies are `HttpOnly; SameSite=Lax`, and `Secure` when
`PUBLIC_BASE_URL` is `https://`. CORS allows only `FRONTEND_ORIGIN` and sends
`Access-Control-Allow-Credentials: true`. Every response includes
`x-request-id`; browsers can read that header because CORS exposes it.

When `STEAM_API_KEY` is set, login stores the Steam persona name and avatar.
If the Steam Web API request fails, the server logs a warning without the key
and keeps any existing profile.

## Live demo rooms

A live room shares one already-parsed demo with other browsers. The host
uploads the gzip-compressed parsed JSON. The server keeps those bytes in RAM
for the life of the room and drops them when the host closes the room or the
idle reaper evicts it. Raw `.dem` files and parsed payloads are never written
to PostgreSQL or disk.

| Variable | Default | Meaning |
|---|---|---|
| `MAX_ROOM_PAYLOAD_MB` | `32` | Max compressed payload for one room |
| `MAX_TOTAL_RAM_MB` | `1024` | Max RAM for every room payload combined |
| `ROOM_IDLE_TTL_MIN` | `30` | Evict a room with no activity and free its payload |
| `ROOM_IDLE_TTL_MS` | unset | Optional test override. Leave unset in production |

A payload over `MAX_ROOM_PAYLOAD_MB` returns `413`. A payload that would push
the process over `MAX_TOTAL_RAM_MB` returns `507`. Caddy allows 32MB on
`/api/v1/rooms/*/payload` and 3MB on other API routes. If you raise
`MAX_ROOM_PAYLOAD_MB`, raise that Caddy limit to the same value.

| Method | Path | Who |
|---|---|---|
| `POST` | `/api/v1/rooms` | Signed-in host. `visibility` is `link` or `team` |
| `PUT` | `/api/v1/rooms/{id}/payload` | Host. Opaque compressed bytes, stored only in RAM |
| `GET` | `/api/v1/rooms/{id}` | Anyone for `link`; a team member for `team` |
| `GET` | `/api/v1/rooms/{id}/payload` | Same access as the room |
| `DELETE` | `/api/v1/rooms/{id}` | Host. Broadcasts `room_closed` and frees RAM |
| `GET` | `/ws/rooms/{id}` | Same access, plus the browser `Origin` check |

The socket sends `room_snapshot` on connect, then host playback, drawings,
pings, chat, and join/leave events. Participant records include `displayName`,
`avatarUrl`, and `isHost`. A guest's playback message does not move the
room. HTTP mutations and the WebSocket upgrade both reject a foreign `Origin`.
Room HTTP and WebSocket logs include `request_id` and `room_id`. Payload bytes
are never logged.

## Saved rounds

Signed-in users can store selected rounds as gzip-compressed JSON slices.
The slice keeps match metadata and only the chosen rounds. Raw `.dem` files
are never stored.

| Variable | Default | Meaning |
|---|---|---|
| `MAX_SAVED_ROUND_MB` | `8` | Max compressed slice for one saved-round row |

| Method | Path | Who |
|---|---|---|
| `POST` | `/api/v1/saved-rounds` | Signed-in owner |
| `GET` | `/api/v1/saved-rounds` | Signed-in owner, plus team rows they can read |
| `GET` | `/api/v1/saved-rounds/{id}` | Owner, or a caller allowed by visibility |
| `DELETE` | `/api/v1/saved-rounds/{id}` | Owner |
| `GET` | `/api/v1/shared/rounds/{slug}` | `link` is public; `team` needs a member; `private` is hidden |
