//! Optional self-hosted API. The static WASM analyzer stays offline when this
//! process is not configured.

pub mod access;
pub mod auth;
pub mod config;
pub mod constants;
pub mod cors;
pub mod db;
pub mod error;
pub mod health;
pub mod ids;
pub mod membership;
pub mod notes;
pub mod origin;
pub mod payload;
pub mod playbooks;
pub mod request_id;
pub mod rooms;
pub mod saved_rounds;
pub mod store;
pub mod teams;

use std::sync::Arc;

use axum::extract::DefaultBodyLimit;
use axum::middleware;
use axum::routing::{get, post};
use axum::Router;
use sqlx::PgPool;

use crate::config::Config;
use crate::constants::MAX_HTTP_BODY_BYTES;
pub use store::{InMemoryStore, PostgresStore, Store};

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<Config>,
    pub store: Arc<dyn Store>,
    pub http: reqwest::Client,
    pub rooms: Arc<rooms::RoomStore>,
}

impl AppState {
    pub fn new(config: Config, store: Arc<dyn Store>) -> Self {
        let config = Arc::new(config);
        let rooms = rooms::start(&config);
        Self {
            config,
            store,
            http: reqwest::Client::new(),
            rooms,
        }
    }

    pub fn from_pool(config: Config, pool: PgPool) -> Self {
        Self::new(config, Arc::new(PostgresStore::new(pool)))
    }
}

pub fn router(state: AppState) -> Router {
    let mut api = Router::new()
        .route("/api/v1/health", get(health::api_health))
        .route("/api/v1/auth/steam/login", get(auth::routes::steam_login))
        .route(
            "/api/v1/auth/steam/callback",
            get(auth::routes::steam_callback),
        )
        .route(
            "/api/v1/auth/me",
            get(auth::routes::me).patch(auth::routes::patch_me),
        )
        .route("/api/v1/auth/logout", post(auth::routes::logout));

    if state.config.dev_auth_bypass {
        api = api.route("/api/v1/auth/dev/login", post(auth::routes::dev_login));
    }

    api = api
        .merge(teams::routes())
        .merge(notes::routes())
        .merge(playbooks::routes())
        .layer(DefaultBodyLimit::max(MAX_HTTP_BODY_BYTES));

    let room_routes = rooms::routes(state.config.max_room_payload_bytes);
    let saved_round_routes = saved_rounds::routes(state.config.max_saved_round_bytes);

    Router::new()
        .route("/healthz", get(health::healthz))
        .merge(api)
        .merge(room_routes)
        .merge(saved_round_routes)
        .layer(middleware::from_fn_with_state(
            state.clone(),
            origin::enforce_origin,
        ))
        .layer(cors::cors_layer(&state.config))
        .layer(middleware::from_fn(request_id::correlate_request))
        .with_state(state)
}

pub async fn connect_and_migrate(config: &Config) -> error::AppResult<PgPool> {
    db::connect(&config.database_url).await
}
