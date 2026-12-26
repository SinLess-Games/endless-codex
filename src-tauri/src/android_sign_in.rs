use tauri::{Emitter, Url, WebviewWindow};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_opener::OpenerExt;

const ISSUER: &str = "https://endless-codex.com";
const AUTHORIZE: &str = "/auth/native/authorize";
const CALLBACK: &str = "https://endless-codex.com/auth/native/android/callback";
const DEV: &str = "https://dev.endless-codex.com";
const DEV_CALLBACK: &str = "https://dev.endless-codex.com/auth/native/android/callback";
const DEV_AUTHORIZE: &str = "/api/v1/auth/native/authorize";
fn dev_hosted() -> bool {
    cfg!(debug_assertions) && option_env!("EC_ANDROID_DEV_HOSTED") == Some("1")
}

pub fn route_app_links(app: &tauri::App) {
    let handle = app.handle().clone();
    app.deep_link().on_open_url(move |event| {
        for url in event.urls() {
            let receiver = if dev_hosted() { DEV_CALLBACK } else { CALLBACK };
            if url.as_str().starts_with(&format!("{receiver}?")) && url.as_str().len() <= 2048 {
                // The UI verifies the pending state and issuer before redeeming.
                // No account tokens or URLs are written to logs.
                let _ = handle.emit_to("main", "android-sign-in-return", url.as_str());
            }
        }
    });
}

#[tauri::command]
pub fn android_sign_in_browser(
    window: WebviewWindow,
    authorization_url: String,
) -> Result<(), String> {
    if window.label() != "main" || authorization_url.len() > 2048 {
        return Err("Invalid Android sign-in request.".into());
    }
    let address = Url::parse(&authorization_url).map_err(|_| "Invalid Android sign-in request.")?;
    let values: Vec<_> = address.query_pairs().collect();
    let get = |key: &str| {
        values
            .iter()
            .find(|(k, _)| k == key)
            .map(|(_, value)| value.as_ref())
    };
    let bootstrap = cfg!(debug_assertions)
        && option_env!("EC_ANDROID_EMULATOR_AUTH") == Some("1")
        && address.origin().ascii_serialization() == "http://localhost:4173"
        && address.path() == "/api/v1/auth/native/authorize";
    let hosted = address.origin().ascii_serialization() == ISSUER && address.path() == AUTHORIZE;
    let dev = dev_hosted()
        && address.origin().ascii_serialization() == DEV
        && address.path() == DEV_AUTHORIZE;
    if !(bootstrap || (hosted && !dev_hosted()) || dev)
        || address.fragment().is_some()
        || !address.username().is_empty()
        || address.password().is_some()
        || values.len() != 6
        || get("redirect_uri") != Some(if dev { DEV_CALLBACK } else { CALLBACK })
        || get("client_id") != Some("endless-codex-android")
        || get("response_type") != Some("code")
        || get("code_challenge_method") != Some("S256")
        || !get("state").is_some_and(|v| {
            v.len() == 64
                && v.bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        })
        || !get("code_challenge").is_some_and(|v| {
            v.len() == 43
                && v.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        })
    {
        return Err("Invalid Android sign-in request.".into());
    }
    window
        .opener()
        .open_url(address.to_string(), None::<&str>)
        .map_err(|_| "Couldn't open your browser.".into())
}
