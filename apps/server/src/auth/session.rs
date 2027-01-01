use axum_extra::extract::cookie::{Cookie, CookieJar, SameSite};
use hmac::{Hmac, Mac};
use rand::RngCore;
use sha2::Sha256;

use crate::config::Config;
use crate::constants::{SESSION_COOKIE_NAME, SESSION_TOKEN_BYTES, SESSION_TTL_DAYS};
use crate::error::{AppError, AppResult};

type HmacSha256 = Hmac<Sha256>;

pub fn generate_session_token() -> String {
    let mut bytes = [0_u8; SESSION_TOKEN_BYTES];
    rand::thread_rng().fill_bytes(&mut bytes);
    hex::encode(bytes)
}

pub fn hash_session_token(secret: &[u8], token: &str) -> AppResult<String> {
    let mut mac = HmacSha256::new_from_slice(secret)
        .map_err(|_| AppError::Internal("SESSION_SECRET is not a valid HMAC key".to_string()))?;
    mac.update(token.as_bytes());
    Ok(hex::encode(mac.finalize().into_bytes()))
}

pub fn session_cookie(config: &Config, token: &str) -> Cookie<'static> {
    let mut cookie = Cookie::new(SESSION_COOKIE_NAME, token.to_string());
    cookie.set_http_only(true);
    cookie.set_same_site(SameSite::Lax);
    cookie.set_secure(config.cookie_secure());
    cookie.set_path("/");
    cookie.set_max_age(cookie::time::Duration::days(SESSION_TTL_DAYS));
    cookie
}

pub fn clear_session_cookie(config: &Config) -> Cookie<'static> {
    let mut cookie = Cookie::new(SESSION_COOKIE_NAME, "");
    cookie.set_http_only(true);
    cookie.set_same_site(SameSite::Lax);
    cookie.set_secure(config.cookie_secure());
    cookie.set_path("/");
    cookie.set_max_age(cookie::time::Duration::seconds(0));
    cookie
}

pub fn token_from_jar(jar: &CookieJar) -> Option<String> {
    jar.get(SESSION_COOKIE_NAME)
        .map(|cookie| cookie.value().to_string())
        .filter(|value| !value.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hmac_is_stable_and_secret_dependent() {
        let token = "abc123";
        let a = hash_session_token(b"0123456789abcdef0123456789abcdef", token).expect("hash");
        let b = hash_session_token(b"0123456789abcdef0123456789abcdef", token).expect("hash");
        let c = hash_session_token(b"ffffffffffffffffffffffffffffffff", token).expect("hash");
        assert_eq!(a, b);
        assert_ne!(a, c);
        assert_eq!(a.len(), 64);
    }
}
