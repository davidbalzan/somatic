//! WebSocket messages; see packages/protocol/README.md.
use crate::actions::Action;
use crate::config::Config;
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Incoming {
    Hello {
        #[serde(default)]
        client: Option<String>,
    },
    Gesture { id: String },
    Slide { id: String, delta: f64 },
    Pointer { id: String, x: f64, y: f64 },
    /// Relative pointer move, as a fraction of the main display.
    Move { id: String, dx: f64, dy: f64 },
    Pose { x: f64, y: f64, z: f64, yaw: f64, pitch: f64, roll: f64 },
    /// Sent once a second from the page's frame loop, and on every change.
    Status {
        camera: bool,
        armed: bool,
        #[serde(default)]
        fps: f64,
    },
    SetConfig { config: Config },
    Test { action: Action },
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Outgoing {
    Config { config: Config, gestures: serde_json::Value, platform: &'static str, version: &'static str },
    Performed { id: String, summary: String },
    /// The tray menu turned the driver on or off.
    SetArmed { armed: bool },
    Error { message: String },
}

/// OpenTrack "UDP over network" datagram: x, y, z, yaw, pitch, roll as little-endian f64.
pub fn opentrack_packet(x: f64, y: f64, z: f64, yaw: f64, pitch: f64, roll: f64) -> [u8; 48] {
    let mut out = [0u8; 48];
    for (i, v) in [x, y, z, yaw, pitch, roll].into_iter().enumerate() {
        out[i * 8..i * 8 + 8].copy_from_slice(&v.to_le_bytes());
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opentrack_layout() {
        let p = opentrack_packet(1.0, 2.0, 3.0, 4.0, 5.0, 6.0);
        assert_eq!(f64::from_le_bytes(p[24..32].try_into().unwrap()), 4.0);
        assert_eq!(f64::from_le_bytes(p[40..48].try_into().unwrap()), 6.0);
    }

    #[test]
    fn parses_page_messages() {
        let m: Incoming = serde_json::from_str(r#"{"type":"slide","id":"slide.index","delta":0.1}"#).unwrap();
        assert!(matches!(m, Incoming::Slide { delta, .. } if delta == 0.1));
    }
}
