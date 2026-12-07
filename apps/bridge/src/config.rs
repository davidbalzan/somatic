//! Configuration: gesture bindings and OpenTrack output, saved as JSON in the OS config folder.
use crate::actions::Action;
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs, path::PathBuf};

pub const DEFAULT_CONFIG: &str = include_str!("../../../packages/protocol/default-config.json");
pub const GESTURES: &str = include_str!("../../../packages/protocol/gestures.json");

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Config {
    pub version: u32,
    #[serde(default)]
    pub bindings: BTreeMap<String, Action>,
    #[serde(default)]
    pub opentrack: OpenTrack,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenTrack {
    pub enabled: bool,
    pub host: String,
    pub port: u16,
}

impl Default for OpenTrack {
    fn default() -> Self {
        Self { enabled: false, host: "127.0.0.1".into(), port: 4242 }
    }
}

impl Config {
    pub fn defaults() -> Self {
        serde_json::from_str(DEFAULT_CONFIG).expect("packages/protocol/default-config.json is valid")
    }

    pub fn path() -> PathBuf {
        directories::ProjectDirs::from("dev", "coolstuff", "somatic")
            .map(|d| d.config_dir().join("config.json"))
            .unwrap_or_else(|| PathBuf::from("somatic-config.json"))
    }

    /// Where the config lived before the project was renamed from gesture-bridge to Somatic.
    fn legacy_path() -> Option<PathBuf> {
        directories::ProjectDirs::from("dev", "coolstuff", "gesture-bridge").map(|d| d.config_dir().join("config.json"))
    }

    /// Move a config saved under the old name to the new place, once, so nobody loses their bindings.
    fn migrate_legacy(path: &std::path::Path) {
        let Some(old) = Self::legacy_path() else { return };
        if path.exists() || !old.exists() {
            return;
        }
        let moved = path.parent().map_or(Ok(()), fs::create_dir_all).and_then(|()| fs::copy(&old, path));
        match moved {
            Ok(_) => {
                let _ = fs::remove_file(&old);
                if let Some(dir) = old.parent() {
                    let _ = fs::remove_dir(dir); // only if now empty
                }
                eprintln!("config: moved {} to {}", old.display(), path.display());
            }
            Err(e) => eprintln!("config: could not move {} to {} ({e}); using defaults", old.display(), path.display()),
        }
    }

    /// The saved config, or the defaults if there is none or it can't be read.
    pub fn load() -> Self {
        let path = Self::path();
        Self::migrate_legacy(&path);
        match fs::read_to_string(&path) {
            Ok(text) => serde_json::from_str::<Self>(&text)
                .map(Self::with_new_defaults)
                .unwrap_or_else(|e| {
                    eprintln!("config: {} is invalid ({e}); using defaults", path.display());
                    Self::defaults()
                }),
            Err(_) => Self::defaults(),
        }
    }

    /// Gestures the saved config never mentions get their default binding, so defaults added in
    /// later versions reach existing users. Turning a gesture off saves `{"type":"none"}`, which
    /// is kept.
    fn with_new_defaults(mut self) -> Self {
        for (id, action) in Self::defaults().bindings {
            self.bindings.entry(id).or_insert(action);
        }
        self
    }

    pub fn save(&self) -> anyhow::Result<()> {
        let path = Self::path();
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir)?;
        }
        fs::write(&path, serde_json::to_string_pretty(self)?)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shipped_defaults_and_catalog_parse() {
        let c = Config::defaults();
        assert!(c.bindings.contains_key("slide.index"));
        let catalog: serde_json::Value = serde_json::from_str(GESTURES).unwrap();
        let ids: Vec<&str> = catalog.as_array().unwrap().iter().map(|g| g["id"].as_str().unwrap()).collect();
        for id in c.bindings.keys() {
            assert!(ids.contains(&id.as_str()), "default binding {id} is not in gestures.json");
        }
    }

    #[test]
    fn default_key_combos_parse() {
        for (id, action) in Config::defaults().bindings {
            if let Action::Keys { combo, mac, windows, linux } = action {
                for c in [Some(combo), mac, windows, linux].into_iter().flatten() {
                    assert!(crate::keys::parse(&c).is_ok(), "{id}: \"{c}\" doesn't parse");
                }
            }
        }
    }

    #[test]
    fn saved_config_gains_new_defaults_but_keeps_choices() {
        let saved: Config = serde_json::from_str(
            r#"{"version":1,"bindings":{"tap.index":{"type":"none"},"tap.ring":{"type":"url","url":"https://example.com"}}}"#,
        )
        .unwrap();
        let c = saved.with_new_defaults();
        assert_eq!(c.bindings["tap.index"], Action::None); // turned off stays off
        assert!(matches!(c.bindings["tap.ring"], Action::Url { .. })); // own choice kept
        assert!(matches!(c.bindings["pinch.move"], Action::Cursor { .. })); // new default added
    }
}
