#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .setup(|app| {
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
            ["'self'", "ipc:", "http://ipc.localhost", "https://endless-codex.com"]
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
