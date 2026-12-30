use std::path::PathBuf;

use crate::domains::remote_connections::domain::AuthMethod;

/// What the user typed for a connection, before validation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConnectionDetails {
    pub name: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub start_folder: Option<String>,
    pub auth_method: AuthMethod,
    pub private_key_path: Option<PathBuf>,
}
