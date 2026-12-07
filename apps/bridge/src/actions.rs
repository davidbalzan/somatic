//! Action definitions (what a gesture does) and a human-readable summary of each.
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Action {
    None,
    Mouse {
        button: MouseButton,
        #[serde(default)]
        double: bool,
    },
    Scroll {
        axis: ScrollAxis,
        #[serde(default = "one")]
        speed: f64,
        #[serde(default)]
        invert: bool,
    },
    Keys {
        combo: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        mac: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        windows: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        linux: Option<String>,
    },
    Media {
        key: MediaKey,
    },
    Launch {
        target: String,
    },
    Url {
        url: String,
    },
    Command {
        program: String,
        #[serde(default)]
        args: Vec<String>,
    },
    Cursor {
        #[serde(default = "one")]
        speed: f64,
    },
}

fn one() -> f64 {
    1.0
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum MouseButton {
    Left,
    Right,
    Middle,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ScrollAxis {
    Vertical,
    Horizontal,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum MediaKey {
    PlayPause,
    Next,
    Previous,
    VolumeUp,
    VolumeDown,
    Mute,
}

impl Action {
    /// The key combo that applies on this OS.
    pub fn combo_for_this_os(&self) -> Option<&str> {
        let Action::Keys { combo, mac, windows, linux } = self else { return None };
        let os = if cfg!(target_os = "macos") {
            mac
        } else if cfg!(target_os = "windows") {
            windows
        } else {
            linux
        };
        Some(os.as_deref().unwrap_or(combo))
    }

    pub fn summary(&self) -> String {
        match self {
            Action::None => "nothing".into(),
            Action::Mouse { button, double } => format!("{}{:?} click", if *double { "double " } else { "" }, button).to_lowercase(),
            Action::Scroll { axis, .. } => format!("scroll {axis:?}").to_lowercase(),
            Action::Keys { .. } => format!("keys {}", self.combo_for_this_os().unwrap_or_default()),
            Action::Media { key } => format!("media {key:?}"),
            Action::Launch { target } => format!("launch {target}"),
            Action::Url { url } => format!("open {url}"),
            Action::Command { program, .. } => format!("run {program}"),
            Action::Cursor { .. } => "move cursor".into(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_protocol_shapes() {
        let a: Action = serde_json::from_str(r#"{"type":"keys","combo":"Alt+Left","mac":"Cmd+["}"#).unwrap();
        let expect = if cfg!(target_os = "macos") { "Cmd+[" } else { "Alt+Left" };
        assert_eq!(a.combo_for_this_os(), Some(expect));
        let s: Action = serde_json::from_str(r#"{"type":"scroll","axis":"vertical"}"#).unwrap();
        assert_eq!(s, Action::Scroll { axis: ScrollAxis::Vertical, speed: 1.0, invert: false });
        let c: Action = serde_json::from_str(r#"{"type":"cursor"}"#).unwrap();
        assert_eq!(c, Action::Cursor { speed: 1.0 });
        let m: Action = serde_json::from_str(r#"{"type":"media","key":"playPause"}"#).unwrap();
        assert_eq!(m, Action::Media { key: MediaKey::PlayPause });
    }
}
