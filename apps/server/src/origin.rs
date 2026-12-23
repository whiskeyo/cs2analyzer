use axum::extract::{Request, State};
use axum::http::{header, Method, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};

use crate::config::normalize_origin;
use crate::AppState;

/// True when `origin` is absent (non-browser client) or matches the allowlist.
///
/// Reused by mutating HTTP routes now and by WebSocket handshake checks in a
/// later change. Comparison is scheme + host + port, with a trailing slash
/// ignored.
pub fn origin_is_allowed(origin: Option<&str>, allowed: &str) -> bool {
    let Some(origin) = origin.map(str::trim).filter(|value| !value.is_empty()) else {
        return true;
    };
    match (normalize_origin(origin), normalize_origin(allowed)) {
        (Ok(got), Ok(want)) => got == want,
        _ => false,
    }
}

/// Reject browser requests whose `Origin` is present and not `FRONTEND_ORIGIN`.
pub async fn enforce_origin(
    State(state): State<AppState>,
    request: Request,
    next: Next,
) -> Response {
    if request.method() == Method::OPTIONS {
        return next.run(request).await;
    }

    let origin = request
        .headers()
        .get(header::ORIGIN)
        .and_then(|value| value.to_str().ok());

    if !origin_is_allowed(origin, &state.config.frontend_origin) {
        return StatusCode::FORBIDDEN.into_response();
    }

    next.run(request).await
}

pub fn is_mutating(method: &Method) -> bool {
    matches!(
        *method,
        Method::POST | Method::PUT | Method::PATCH | Method::DELETE
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_missing_origin() {
        assert!(origin_is_allowed(None, "http://localhost:5173"));
    }

    #[test]
    fn allows_exact_frontend_origin() {
        assert!(origin_is_allowed(
            Some("http://localhost:5173"),
            "http://localhost:5173"
        ));
        assert!(origin_is_allowed(
            Some("http://localhost:5173/"),
            "http://localhost:5173"
        ));
    }

    #[test]
    fn rejects_other_origin() {
        assert!(!origin_is_allowed(
            Some("https://evil.example"),
            "http://localhost:5173"
        ));
    }

    #[test]
    fn mutating_methods_are_flagged() {
        assert!(is_mutating(&Method::POST));
        assert!(is_mutating(&Method::DELETE));
        assert!(!is_mutating(&Method::GET));
    }
}
