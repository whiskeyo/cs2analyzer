use axum::http::{header, HeaderName, HeaderValue, Method};
use tower_http::cors::{AllowOrigin, CorsLayer};

use crate::config::Config;
use crate::constants::REQUEST_ID_HEADER;

/// Strict CORS allowlist for `FRONTEND_ORIGIN`. Never uses a wildcard.
pub fn cors_layer(config: &Config) -> CorsLayer {
    let origin = HeaderValue::from_str(&config.frontend_origin)
        .unwrap_or_else(|_| HeaderValue::from_static("http://localhost:5173"));
    let request_id = HeaderName::from_static(REQUEST_ID_HEADER);

    CorsLayer::new()
        .allow_origin(AllowOrigin::exact(origin))
        .allow_credentials(true)
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([
            header::ACCEPT,
            header::AUTHORIZATION,
            header::CONTENT_TYPE,
            header::COOKIE,
            request_id.clone(),
        ])
        .expose_headers([request_id])
}
