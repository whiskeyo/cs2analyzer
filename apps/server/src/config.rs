use std::env;
use std::net::SocketAddr;

use url::Url;

use crate::constants::{
    DEFAULT_BIND_ADDR, DEFAULT_STEAM_API_BASE_URL, DEFAULT_STEAM_OPENID_URL,
    MIN_SESSION_SECRET_BYTES,
};
use crate::error::{AppError, AppResult};

/// Process configuration loaded from the environment.
#[derive(Clone, Debug)]
pub struct Config {
    pub database_url: String,
    pub session_secret: Vec<u8>,
    pub public_base_url: Url,
    pub frontend_origin: String,
    pub steam_api_key: Option<String>,
    pub steam_openid_url: String,
    pub steam_api_base_url: String,
    pub dev_auth_bypass: bool,
    pub bind_addr: SocketAddr,
}

impl Config {
    pub fn from_env() -> AppResult<Self> {
        Self::from_map(|key| env::var(key).ok())
    }

    pub fn from_map(get: impl Fn(&str) -> Option<String>) -> AppResult<Self> {
        let database_url = required(&get, "DATABASE_URL")?;
        let session_secret = required(&get, "SESSION_SECRET")?;
        if session_secret.len() < MIN_SESSION_SECRET_BYTES {
            return Err(AppError::Internal(format!(
                "SESSION_SECRET must be at least {MIN_SESSION_SECRET_BYTES} bytes"
            )));
        }

        let public_base_url = parse_base_url(&required(&get, "PUBLIC_BASE_URL")?)?;
        let frontend_origin = normalize_origin(&required(&get, "FRONTEND_ORIGIN")?)?;

        let steam_api_key = optional_nonempty(&get, "STEAM_API_KEY");
        let steam_openid_url = optional_nonempty(&get, "STEAM_OPENID_URL")
            .unwrap_or_else(|| DEFAULT_STEAM_OPENID_URL.to_string());
        let steam_api_base_url = optional_nonempty(&get, "STEAM_API_BASE_URL")
            .unwrap_or_else(|| DEFAULT_STEAM_API_BASE_URL.to_string());

        let dev_auth_bypass = parse_bool(get("DEV_AUTH_BYPASS").as_deref(), false)?;
        let bind_raw =
            optional_nonempty(&get, "BIND_ADDR").unwrap_or_else(|| DEFAULT_BIND_ADDR.to_string());
        let bind_addr = bind_raw.parse().map_err(|_| {
            AppError::Internal(format!(
                "BIND_ADDR is not a valid socket address: {bind_raw}"
            ))
        })?;

        Ok(Self {
            database_url,
            session_secret: session_secret.into_bytes(),
            public_base_url,
            frontend_origin,
            steam_api_key,
            steam_openid_url,
            steam_api_base_url,
            dev_auth_bypass,
            bind_addr,
        })
    }

    pub fn cookie_secure(&self) -> bool {
        self.public_base_url.scheme() == "https"
    }

    pub fn steam_callback_url(&self) -> String {
        format!(
            "{}{}",
            self.public_base_url.as_str().trim_end_matches('/'),
            crate::constants::STEAM_CALLBACK_PATH
        )
    }

    pub fn steam_realm(&self) -> String {
        self.public_base_url
            .as_str()
            .trim_end_matches('/')
            .to_string()
    }
}

fn required(get: &impl Fn(&str) -> Option<String>, key: &str) -> AppResult<String> {
    optional_nonempty(get, key).ok_or_else(|| AppError::Internal(format!("{key} is required")))
}

fn optional_nonempty(get: &impl Fn(&str) -> Option<String>, key: &str) -> Option<String> {
    get(key).and_then(|value| {
        let trimmed = value.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        }
    })
}

fn parse_base_url(raw: &str) -> AppResult<Url> {
    let url = Url::parse(raw)
        .map_err(|_| AppError::Internal(format!("PUBLIC_BASE_URL is not a valid URL: {raw}")))?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err(AppError::Internal(
            "PUBLIC_BASE_URL must use http or https".to_string(),
        ));
    }
    if url.host_str().is_none() {
        return Err(AppError::Internal(
            "PUBLIC_BASE_URL must include a host".to_string(),
        ));
    }
    Ok(url)
}

pub fn normalize_origin(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim().trim_end_matches('/');
    let url = Url::parse(trimmed)
        .map_err(|_| AppError::Internal(format!("FRONTEND_ORIGIN is not a valid origin: {raw}")))?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err(AppError::Internal(
            "FRONTEND_ORIGIN must use http or https".to_string(),
        ));
    }
    let host = url
        .host_str()
        .ok_or_else(|| AppError::Internal("FRONTEND_ORIGIN must include a host".to_string()))?;
    let origin = match url.port() {
        Some(port) => format!("{}://{}:{}", url.scheme(), host, port),
        None => format!("{}://{}", url.scheme(), host),
    };
    Ok(origin)
}

fn parse_bool(raw: Option<&str>, default: bool) -> AppResult<bool> {
    match raw.map(str::trim).filter(|value| !value.is_empty()) {
        None => Ok(default),
        Some("1" | "true" | "TRUE" | "yes" | "YES") => Ok(true),
        Some("0" | "false" | "FALSE" | "no" | "NO") => Ok(false),
        Some(other) => Err(AppError::Internal(format!(
            "DEV_AUTH_BYPASS must be a boolean, got {other}"
        ))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn base_vars() -> HashMap<&'static str, String> {
        HashMap::from([
            (
                "DATABASE_URL",
                "postgres://cs2analyzer:cs2analyzer@localhost:5432/cs2analyzer".to_string(),
            ),
            (
                "SESSION_SECRET",
                "0123456789abcdef0123456789abcdef".to_string(),
            ),
            ("PUBLIC_BASE_URL", "http://localhost:8080".to_string()),
            ("FRONTEND_ORIGIN", "http://localhost:5173".to_string()),
        ])
    }

    fn load(vars: &HashMap<&str, String>) -> AppResult<Config> {
        Config::from_map(|key| vars.get(key).cloned())
    }

    #[test]
    fn loads_required_values_and_defaults() {
        let config = load(&base_vars()).expect("config");
        assert!(!config.dev_auth_bypass);
        assert_eq!(config.bind_addr.to_string(), DEFAULT_BIND_ADDR);
        assert_eq!(config.steam_openid_url, DEFAULT_STEAM_OPENID_URL);
        assert!(!config.cookie_secure());
        assert_eq!(
            config.steam_callback_url(),
            "http://localhost:8080/api/v1/auth/steam/callback"
        );
    }

    #[test]
    fn rejects_short_session_secret() {
        let mut vars = base_vars();
        vars.insert("SESSION_SECRET", "too-short".to_string());
        let err = load(&vars).expect_err("short secret");
        assert!(err.to_string().contains("SESSION_SECRET"));
    }

    #[test]
    fn https_public_url_sets_secure_cookies() {
        let mut vars = base_vars();
        vars.insert(
            "PUBLIC_BASE_URL",
            "https://api.cs2analyzer.whiskeyo.pl".to_string(),
        );
        let config = load(&vars).expect("config");
        assert!(config.cookie_secure());
    }

    #[test]
    fn parses_dev_auth_bypass() {
        let mut vars = base_vars();
        vars.insert("DEV_AUTH_BYPASS", "true".to_string());
        let config = load(&vars).expect("config");
        assert!(config.dev_auth_bypass);
    }
}
