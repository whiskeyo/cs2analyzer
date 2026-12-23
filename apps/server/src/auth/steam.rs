use serde::Deserialize;

use crate::config::Config;
use crate::error::AppResult;

#[derive(Debug, Clone)]
pub struct SteamProfile {
    pub display_name: String,
    pub avatar_url: Option<String>,
    /// True when persona name or avatar came from the Steam Web API.
    pub from_steam_api: bool,
}

#[derive(Debug, Deserialize)]
struct SummariesResponse {
    response: SummariesBody,
}

#[derive(Debug, Deserialize)]
struct SummariesBody {
    players: Vec<SteamPlayer>,
}

#[derive(Debug, Deserialize)]
struct SteamPlayer {
    personaname: Option<String>,
    avatarfull: Option<String>,
}

/// Fetch persona name and avatar when `STEAM_API_KEY` is set.
/// Falls back to the SteamID64 when the key is missing or the request fails.
pub async fn fetch_profile(
    http: &reqwest::Client,
    config: &Config,
    steam_id: &str,
) -> AppResult<SteamProfile> {
    let fallback = SteamProfile {
        display_name: steam_id.to_string(),
        avatar_url: None,
        from_steam_api: false,
    };
    let Some(api_key) = config.steam_api_key.as_deref() else {
        return Ok(fallback);
    };

    let url = format!(
        "{}/ISteamUser/GetPlayerSummaries/v2/",
        config.steam_api_base_url.trim_end_matches('/')
    );
    let response = http
        .get(url)
        .query(&[("key", api_key), ("steamids", steam_id)])
        .send()
        .await;

    let Ok(response) = response else {
        tracing::warn!(steam_id, "Steam Web API request failed");
        return Ok(fallback);
    };
    if !response.status().is_success() {
        tracing::warn!(
            steam_id,
            status = response.status().as_u16(),
            "Steam Web API returned an error status"
        );
        return Ok(fallback);
    }
    let Ok(payload) = response.json::<SummariesResponse>().await else {
        tracing::warn!(steam_id, "Steam Web API response could not be parsed");
        return Ok(fallback);
    };
    let Some(player) = payload.response.players.into_iter().next() else {
        tracing::warn!(steam_id, "Steam Web API returned no player summary");
        return Ok(fallback);
    };

    let display_name = player
        .personaname
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| steam_id.to_string());
    let avatar_url = player.avatarfull.filter(|url| !url.is_empty());
    let from_steam_api = display_name != steam_id || avatar_url.is_some();

    Ok(SteamProfile {
        display_name,
        avatar_url,
        from_steam_api,
    })
}
