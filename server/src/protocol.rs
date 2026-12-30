use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use ts_rs::TS;

pub const PROTOCOL_VERSION: u32 = 1;
pub const UPDATE_INTERVAL_MS: u64 = 50;

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq, TS)]
#[serde(rename_all = "camelCase")]
pub enum Animation {
    #[default]
    Idle,
    Running,
    RunningBackwards,
    Jumping,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlayerState {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub rotation_x: f64,
    pub rotation_y: f64,
    pub rotation_z: f64,
    pub animation: Animation,
}

impl Default for PlayerState {
    fn default() -> Self {
        Self {
            x: 1179.8,
            y: -575.03,
            z: 1820.55,
            rotation_x: 0.0,
            rotation_y: 0.0,
            rotation_z: 0.0,
            animation: Animation::Idle,
        }
    }
}

impl PlayerState {
    pub fn is_valid(&self) -> bool {
        [
            self.x,
            self.y,
            self.z,
            self.rotation_x,
            self.rotation_y,
            self.rotation_z,
        ]
        .iter()
        .all(|value| value.is_finite() && value.abs() < 1_000_000.0)
    }
}

#[derive(Debug, Deserialize, Serialize, TS)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum ClientMessage {
    UpdatePlayer { player: PlayerState },
}

#[derive(Debug, Deserialize, Serialize, TS)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ServerMessage {
    Welcome {
        version: u32,
        session_id: String,
        players: BTreeMap<String, PlayerState>,
    },
    State {
        players: BTreeMap<String, PlayerState>,
    },
    Error {
        message: String,
    },
}

#[derive(Debug, Serialize, TS)]
pub struct HealthResponse {
    pub ok: bool,
    pub service: String,
    pub version: u32,
}

pub fn typescript() -> String {
    let declarations = [
        Animation::decl(),
        PlayerState::decl(),
        ClientMessage::decl(),
        ServerMessage::decl(),
        HealthResponse::decl(),
    ];
    format!(
        "// Protocol v1 snapshot exported by ccf-server. Keep this file inside the client project.\n\nexport const PROTOCOL_VERSION = {PROTOCOL_VERSION} as const\nexport const UPDATE_INTERVAL_MS = {UPDATE_INTERVAL_MS} as const\n\n{}\n",
        declarations
            .map(|declaration| format!("export {declaration}"))
            .join("\n\n")
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn typescript_matches_rust_protocol() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/protocol/client.ts");
        assert_eq!(
            std::fs::read_to_string(path).unwrap(),
            typescript(),
            "Run cargo run --example export_protocol"
        );
    }

    #[test]
    fn welcome_uses_camel_case_session_id() {
        let value = serde_json::to_value(ServerMessage::Welcome {
            version: PROTOCOL_VERSION,
            session_id: "test".into(),
            players: BTreeMap::new(),
        })
        .unwrap();
        assert_eq!(value["sessionId"], "test");
        assert!(!value.as_object().unwrap().contains_key("session_id"));
        assert!(typescript().contains("sessionId"));
    }

    #[test]
    fn rejects_out_of_range_and_non_finite_positions() {
        let mut player = PlayerState::default();
        assert!(player.is_valid());
        for x in [1_000_000.0, -1_000_000.0, f64::NAN, f64::INFINITY] {
            player.x = x;
            assert!(!player.is_valid());
        }
    }
}
