#[cfg(target_os = "android")]
mod android_sign_in;

#[cfg(all(debug_assertions, target_os = "linux"))]
mod native_sign_in_preview;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(all(debug_assertions, target_os = "linux"))]
    let builder = builder
        .manage(native_sign_in_preview::DesktopSignIn::default())
        .invoke_handler(tauri::generate_handler![
            native_sign_in_preview::desktop_sign_in_listener,
            native_sign_in_preview::desktop_sign_in_browser
        ]);
    #[cfg(target_os = "android")]
    let builder = builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        .invoke_handler(tauri::generate_handler![
            android_sign_in::android_sign_in_browser
        ]);
    builder
        .setup(|app| {
            #[cfg(target_os = "android")]
            android_sign_in::route_app_links(app);
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    fn config() -> Value {
        serde_json::from_str(include_str!("../tauri.conf.json")).expect("valid Tauri config")
    }

    #[test]
    fn preserves_application_identity_and_asset_contract() {
        let config = config();
        assert_eq!(config["identifier"], "com.sinlessgames.endlesscodex");
        assert_eq!(config["version"], env!("CARGO_PKG_VERSION"));
        assert_eq!(config["build"]["frontendDist"], "../dist/client");
        assert_eq!(config["build"]["devUrl"], "http://localhost:5173");
    }

    #[test]
    fn production_csp_does_not_allow_development_or_arbitrary_network_origins() {
        let config = config();
        let csp = &config["app"]["security"]["csp"];
        let connect: Vec<&str> = csp["connect-src"]
            .as_str()
            .unwrap()
            .split_whitespace()
            .collect();
        assert_eq!(
            connect,
            [
                "'self'",
                "ipc:",
                "http://ipc.localhost",
                "https://endless-codex.com"
            ]
        );
        assert_eq!(csp["default-src"], "'self'");
        assert_eq!(csp["script-src"], "'self'");
        assert_eq!(csp["object-src"], "'none'");
    }

    #[test]
    fn main_window_has_only_approved_core_capability() {
        let capability: Value =
            serde_json::from_str(include_str!("../capabilities/default.json")).unwrap();
        assert_eq!(capability["windows"], json!(["main"]));
        assert_eq!(capability["permissions"], json!(["core:default"]));
    }
}
