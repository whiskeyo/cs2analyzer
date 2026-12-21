use crate::constants::MAX_PAYLOAD_BYTES;
use crate::error::{AppError, AppResult};

/// Notes and playbooks store one JSON object. Size is the encoded document,
/// not the surrounding HTTP envelope.
pub fn require_object_payload(value: &serde_json::Value) -> AppResult<()> {
    if !value.is_object() {
        return Err(AppError::BadRequest(
            "payload must be a JSON object".to_string(),
        ));
    }
    let size = serde_json::to_vec(value)
        .map_err(|_| AppError::BadRequest("payload is not valid JSON".to_string()))?
        .len();
    if size > MAX_PAYLOAD_BYTES {
        return Err(AppError::PayloadTooLarge);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn accepts_a_json_object() {
        assert!(require_object_payload(&json!({"schema": 4})).is_ok());
    }

    #[test]
    fn rejects_arrays_and_scalars() {
        assert!(require_object_payload(&json!([])).is_err());
        assert!(require_object_payload(&json!("notes")).is_err());
    }
}
