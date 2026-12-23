use std::collections::HashMap;

use crate::constants::{
    STEAM_CLAIMED_ID_PREFIX_HTTP, STEAM_CLAIMED_ID_PREFIX_HTTPS, STEAM_ID64_LEN, STEAM_OPENID_NS,
};
use crate::error::{AppError, AppResult};

/// Build the Steam OpenID 2.0 login redirect URL.
pub fn steam_login_redirect_url(openid_url: &str, return_to: &str, realm: &str) -> String {
    let mut url = match url::Url::parse(openid_url) {
        Ok(url) => url,
        Err(_) => match url::Url::parse(crate::constants::DEFAULT_STEAM_OPENID_URL) {
            Ok(url) => url,
            Err(_) => return openid_url.to_string(),
        },
    };
    {
        let mut query = url.query_pairs_mut();
        query.append_pair("openid.ns", STEAM_OPENID_NS);
        query.append_pair("openid.mode", "checkid_setup");
        query.append_pair("openid.return_to", return_to);
        query.append_pair("openid.realm", realm);
        query.append_pair(
            "openid.identity",
            crate::constants::STEAM_OPENID_IDENTITY_SELECT,
        );
        query.append_pair(
            "openid.claimed_id",
            crate::constants::STEAM_OPENID_IDENTITY_SELECT,
        );
    }
    url.to_string()
}

pub fn extract_steam_id64(claimed_id: &str) -> Option<String> {
    let steam_id = claimed_id
        .strip_prefix(STEAM_CLAIMED_ID_PREFIX_HTTPS)
        .or_else(|| claimed_id.strip_prefix(STEAM_CLAIMED_ID_PREFIX_HTTP))?;
    if steam_id.len() == STEAM_ID64_LEN && steam_id.chars().all(|ch| ch.is_ascii_digit()) {
        Some(steam_id.to_string())
    } else {
        None
    }
}

pub fn validate_callback_params(
    params: &HashMap<String, String>,
    expected_return_to: &str,
) -> AppResult<String> {
    let mode = required_param(params, "openid.mode")?;
    if mode != "id_res" {
        return Err(AppError::SteamAuth);
    }
    required_param(params, "openid.ns")?;
    required_param(params, "openid.sig")?;
    required_param(params, "openid.signed")?;
    required_param(params, "openid.assoc_handle")?;
    let return_to = required_param(params, "openid.return_to")?;
    if return_to != expected_return_to {
        return Err(AppError::SteamAuth);
    }
    let claimed_id = required_param(params, "openid.claimed_id")?;
    let identity = required_param(params, "openid.identity")?;
    if identity != claimed_id {
        return Err(AppError::SteamAuth);
    }
    extract_steam_id64(claimed_id).ok_or(AppError::SteamAuth)
}

pub async fn verify_assertion(
    http: &reqwest::Client,
    openid_url: &str,
    params: &HashMap<String, String>,
) -> AppResult<()> {
    let mut form = params.clone();
    form.insert(
        "openid.mode".to_string(),
        "check_authentication".to_string(),
    );

    let response = http.post(openid_url).form(&form).send().await?;
    if !response.status().is_success() {
        return Err(AppError::SteamAuth);
    }
    let body = response.text().await?;
    if parse_openid_is_valid(&body) {
        Ok(())
    } else {
        Err(AppError::SteamAuth)
    }
}

pub fn parse_openid_is_valid(body: &str) -> bool {
    body.lines().any(|line| {
        let line = line.trim();
        line == "is_valid:true" || line == "is_valid:true\r"
    })
}

fn required_param<'a>(params: &'a HashMap<String, String>, key: &str) -> AppResult<&'a str> {
    params
        .get(key)
        .map(String::as_str)
        .filter(|value| !value.is_empty())
        .ok_or(AppError::SteamAuth)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_steamid64_from_claimed_id() {
        assert_eq!(
            extract_steam_id64("https://steamcommunity.com/openid/id/76561198000000000"),
            Some("76561198000000000".to_string())
        );
        assert_eq!(extract_steam_id64("https://example.com/id/1"), None);
    }

    #[test]
    fn rejects_missing_callback_fields() {
        let params = HashMap::from([("openid.mode".to_string(), "id_res".to_string())]);
        assert!(validate_callback_params(&params, "http://localhost:8080/cb").is_err());
    }

    #[test]
    fn parses_steam_check_authentication_body() {
        assert!(parse_openid_is_valid(
            "ns:http://specs.openid.net/auth/2.0\nis_valid:true\n"
        ));
        assert!(!parse_openid_is_valid("is_valid:false\n"));
    }
}
