use std::sync::{Arc, Mutex};
use std::time::Instant;

use axum::extract::Request;
use axum::http::HeaderValue;
use axum::middleware::Next;
use axum::response::Response;
use tracing::Instrument;
use uuid::Uuid;

use crate::constants::{MAX_REQUEST_ID_LEN, REQUEST_ID_HEADER};

/// Per-request correlation state. Handlers record `user_id` after auth.
#[derive(Clone, Debug)]
pub struct RequestLog {
    pub request_id: String,
    user_id: Arc<Mutex<Option<String>>>,
}

impl RequestLog {
    pub fn new(request_id: String) -> Self {
        Self {
            request_id,
            user_id: Arc::new(Mutex::new(None)),
        }
    }

    pub fn set_user_id(&self, steam_id: &str) {
        if let Ok(mut slot) = self.user_id.lock() {
            *slot = Some(steam_id.to_string());
        }
    }

    pub fn user_id(&self) -> Option<String> {
        self.user_id.lock().ok().and_then(|slot| slot.clone())
    }
}

/// Accept a short printable ASCII request ID, otherwise generate a UUIDv4.
pub fn resolve_request_id(incoming: Option<&str>) -> String {
    match incoming
        .map(str::trim)
        .filter(|value| is_valid_request_id(value))
    {
        Some(value) => value.to_string(),
        None => Uuid::new_v4().to_string(),
    }
}

pub fn is_valid_request_id(value: &str) -> bool {
    let len = value.len();
    (1..=MAX_REQUEST_ID_LEN).contains(&len)
        && value.bytes().all(|byte| (0x21..=0x7e).contains(&byte))
}

/// Attach `x-request-id`, open a request span, and log completion.
///
/// The span records method and path only. Query strings, cookies, authorization
/// headers, and bodies are never logged.
pub async fn correlate_request(mut request: Request, next: Next) -> Response {
    let incoming = request
        .headers()
        .get(REQUEST_ID_HEADER)
        .and_then(|value| value.to_str().ok());
    let request_id = resolve_request_id(incoming);
    let method = request.method().clone();
    let path = request.uri().path().to_string();
    let log = RequestLog::new(request_id.clone());
    request.extensions_mut().insert(log.clone());

    let span = tracing::info_span!(
        "request",
        request_id = %request_id,
        method = %method,
        path = %path,
    );

    let started = Instant::now();
    let mut response = next.run(request).instrument(span.clone()).await;
    let latency_ms = started.elapsed().as_millis() as u64;
    let status = response.status().as_u16();
    let user_id = log.user_id();

    span.in_scope(|| match user_id {
        Some(user_id) => tracing::info!(
            request_id = %request_id,
            method = %method,
            path = %path,
            status,
            latency_ms,
            user_id = %user_id,
            "request completed"
        ),
        None => tracing::info!(
            request_id = %request_id,
            method = %method,
            path = %path,
            status,
            latency_ms,
            "request completed"
        ),
    });

    if let Ok(value) = HeaderValue::from_str(&request_id) {
        response.headers_mut().insert(REQUEST_ID_HEADER, value);
    }
    response
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_short_printable_ascii() {
        assert!(is_valid_request_id("client-req-123"));
        assert_eq!(resolve_request_id(Some("client-req-123")), "client-req-123");
    }

    #[test]
    fn rejects_spaces_and_overlong_values() {
        assert!(!is_valid_request_id("bad id"));
        assert!(!is_valid_request_id(&"a".repeat(MAX_REQUEST_ID_LEN + 1)));
        let generated = resolve_request_id(Some("bad id with spaces"));
        assert_ne!(generated, "bad id with spaces");
        assert_eq!(generated.len(), 36);
    }
}
