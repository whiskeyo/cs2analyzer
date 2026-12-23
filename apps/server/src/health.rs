use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use serde::Serialize;

use crate::AppState;

#[derive(Serialize)]
pub struct HealthBody {
    pub status: &'static str,
}

pub async fn api_health() -> Json<HealthBody> {
    Json(HealthBody { status: "ok" })
}

pub async fn healthz(State(state): State<AppState>) -> Result<Json<HealthBody>, StatusCode> {
    state
        .store
        .ping()
        .await
        .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
    Ok(Json(HealthBody { status: "ok" }))
}
