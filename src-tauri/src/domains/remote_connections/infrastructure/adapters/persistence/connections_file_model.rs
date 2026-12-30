use serde::{Deserialize, Serialize};

pub const CONNECTIONS_FILE_VERSION: u32 = 1;

/// The shape of `connections.json`. It holds no secret: passwords and passphrases live in the keyring.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionsFileModel {
    pub schema_version: u32,
    #[serde(default)]
    pub connections: Vec<ConnectionModel>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionModel {
    pub id: String,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    #[serde(default)]
    pub start_folder: Option<String>,
    pub auth_method: AuthMethodModel,
    #[serde(default)]
    pub private_key_path: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AuthMethodModel {
    Password,
    Key,
    Agent,
}
