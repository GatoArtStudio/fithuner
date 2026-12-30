use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use super::connections_file_model::{
    AuthMethodModel, CONNECTIONS_FILE_VERSION, ConnectionModel, ConnectionsFileModel,
};
use crate::domains::remote_connections::application::ConnectionRepositoryPort;
use crate::domains::remote_connections::domain::{
    AuthMethod, ConnectionDetails, ConnectionError, ConnectionProfile,
};
use crate::domains::remote_connections::infrastructure::adapters::write_private_file;
use crate::domains::shared_kernel::location::ConnectionId;

const DAMAGED_COPY_NAME: &str = "connections.damaged.json";

const DAMAGED_FILE_MESSAGE: &str =
    "The connections file is damaged and was left unchanged; a copy was kept next to it";
const READ_FAILED_MESSAGE: &str = "The connections file could not be read";
const SAVE_FAILED_MESSAGE: &str = "The connections file could not be saved";

pub struct JsonConnectionRepository {
    file_path: PathBuf,
    write_lock: Mutex<()>,
}

impl JsonConnectionRepository {
    pub fn new(file_path: PathBuf) -> Self {
        Self {
            file_path,
            write_lock: Mutex::new(()),
        }
    }

    /// A damaged file is never overwritten. One copy with a fixed name is kept beside it, and it is
    /// rewritten only when its content differs, so reading the damaged file again does not pile up copies.
    fn keep_damaged_copy(&self) {
        let copy_path = self.file_path.with_file_name(DAMAGED_COPY_NAME);
        let Ok(damaged) = fs::read(&self.file_path) else {
            log::warn!("The damaged connections file could not be read to keep a copy");
            return;
        };
        if fs::read(&copy_path).is_ok_and(|existing| existing == damaged) {
            return;
        }
        if let Err(error) = write_private_file(&copy_path, &damaged) {
            log::warn!("The damaged connections file could not be copied: {error}");
        }
    }

    fn save_all(&self, profiles: &[ConnectionProfile]) -> Result<(), ConnectionError> {
        let model = ConnectionsFileModel {
            schema_version: CONNECTIONS_FILE_VERSION,
            connections: profiles.iter().map(to_model).collect(),
        };
        let content = serde_json::to_string_pretty(&model)
            .map_err(|_| ConnectionError::Storage(SAVE_FAILED_MESSAGE.to_owned()))?;
        write_private_file(&self.file_path, content.as_bytes())
            .map_err(|_| ConnectionError::Storage(SAVE_FAILED_MESSAGE.to_owned()))
    }

    fn lock_writes(&self) -> MutexGuard<'_, ()> {
        self.write_lock
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }
}

impl ConnectionRepositoryPort for JsonConnectionRepository {
    fn load_all(&self) -> Result<Vec<ConnectionProfile>, ConnectionError> {
        let content = match fs::read_to_string(&self.file_path) {
            Ok(content) => content,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(_) => return Err(ConnectionError::Storage(READ_FAILED_MESSAGE.to_owned())),
        };

        match parse_connections(&content) {
            Some(profiles) => Ok(profiles),
            None => {
                self.keep_damaged_copy();
                Err(ConnectionError::Storage(DAMAGED_FILE_MESSAGE.to_owned()))
            }
        }
    }

    fn update(
        &self,
        change: &mut dyn FnMut(&mut Vec<ConnectionProfile>) -> Result<(), ConnectionError>,
    ) -> Result<(), ConnectionError> {
        let _guard = self.lock_writes();
        let mut profiles = self.load_all()?;
        change(&mut profiles)?;
        self.save_all(&profiles)
    }
}

/// Returns `None` when the file is not valid JSON, has an entry that is not a valid profile, or repeats an id.
fn parse_connections(content: &str) -> Option<Vec<ConnectionProfile>> {
    let model: ConnectionsFileModel = serde_json::from_str(content).ok()?;
    let mut profiles: Vec<ConnectionProfile> = Vec::with_capacity(model.connections.len());
    for entry in model.connections {
        let profile = to_domain(entry)?;
        if profiles.iter().any(|saved| saved.id() == profile.id()) {
            return None;
        }
        profiles.push(profile);
    }
    Some(profiles)
}

fn to_domain(model: ConnectionModel) -> Option<ConnectionProfile> {
    let id = ConnectionId::parse(&model.id).ok()?;
    let details = ConnectionDetails {
        name: model.name,
        host: model.host,
        port: model.port,
        username: model.username,
        start_folder: model.start_folder,
        auth_method: match model.auth_method {
            AuthMethodModel::Password => AuthMethod::Password,
            AuthMethodModel::Key => AuthMethod::Key,
            AuthMethodModel::Agent => AuthMethod::Agent,
        },
        private_key_path: model.private_key_path.map(PathBuf::from),
    };
    ConnectionProfile::new(id, details).ok()
}

fn to_model(profile: &ConnectionProfile) -> ConnectionModel {
    ConnectionModel {
        id: profile.id().as_str().to_owned(),
        name: profile.name().to_owned(),
        host: profile.host().to_owned(),
        port: profile.port(),
        username: profile.username().to_owned(),
        start_folder: profile
            .start_folder()
            .map(|folder| folder.as_str().to_owned()),
        auth_method: match profile.auth_method() {
            AuthMethod::Password => AuthMethodModel::Password,
            AuthMethod::Key => AuthMethodModel::Key,
            AuthMethod::Agent => AuthMethodModel::Agent,
        },
        private_key_path: profile
            .private_key_path()
            .map(|path: &Path| path.to_string_lossy().into_owned()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn repository_in(directory: &tempfile::TempDir) -> JsonConnectionRepository {
        JsonConnectionRepository::new(directory.path().join("fithuner").join("connections.json"))
    }

    fn profile(raw_id: &str, method: AuthMethod) -> ConnectionProfile {
        ConnectionProfile::new(
            ConnectionId::parse(raw_id).unwrap(),
            ConnectionDetails {
                name: "Office NAS".to_owned(),
                host: "nas.example.org".to_owned(),
                port: 2222,
                username: "alice".to_owned(),
                start_folder: Some("/srv/share".to_owned()),
                auth_method: method,
                private_key_path: (method == AuthMethod::Key)
                    .then(|| std::env::temp_dir().join("id_ed25519")),
            },
        )
        .unwrap()
    }

    #[test]
    fn a_missing_file_is_an_empty_list() {
        let directory = tempfile::tempdir().unwrap();

        assert!(repository_in(&directory).load_all().unwrap().is_empty());
    }

    #[test]
    fn saves_and_loads_every_field_of_every_connection() {
        let directory = tempfile::tempdir().unwrap();
        let repository = repository_in(&directory);
        let saved = vec![
            profile("nas", AuthMethod::Password),
            profile("box-2", AuthMethod::Key),
            profile("agent", AuthMethod::Agent),
        ];

        repository.save_all(&saved).unwrap();

        assert_eq!(repository.load_all().unwrap(), saved);
    }

    #[test]
    fn the_file_never_contains_a_secret_field() {
        let directory = tempfile::tempdir().unwrap();
        let repository = repository_in(&directory);

        repository
            .save_all(&[profile("nas", AuthMethod::Password)])
            .unwrap();

        let content =
            fs::read_to_string(directory.path().join("fithuner").join("connections.json")).unwrap();
        assert!(!content.to_lowercase().contains("password\":"));
        assert!(!content.contains("secret"));
        assert!(!content.contains("passphrase"));
    }

    #[test]
    fn a_damaged_file_is_reported_and_a_copy_is_kept() {
        let directory = tempfile::tempdir().unwrap();
        let repository = repository_in(&directory);
        let folder = directory.path().join("fithuner");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("connections.json"), "{ not json").unwrap();

        assert!(matches!(
            repository.load_all(),
            Err(ConnectionError::Storage(_))
        ));

        let names: Vec<String> = fs::read_dir(&folder)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert!(names.iter().any(|name| name == DAMAGED_COPY_NAME));
        assert_eq!(
            fs::read_to_string(folder.join("connections.json")).unwrap(),
            "{ not json"
        );
    }

    #[test]
    fn an_invalid_entry_makes_the_whole_file_damaged() {
        let directory = tempfile::tempdir().unwrap();
        let repository = repository_in(&directory);
        let folder = directory.path().join("fithuner");
        fs::create_dir_all(&folder).unwrap();
        fs::write(
            folder.join("connections.json"),
            r#"{ "schemaVersion": 1, "connections": [ { "id": "nas", "name": "", "host": "h", "port": 22, "username": "u", "authMethod": "password" } ] }"#,
        )
        .unwrap();

        assert!(matches!(
            repository.load_all(),
            Err(ConnectionError::Storage(_))
        ));
    }

    #[test]
    fn a_repeated_id_makes_the_file_damaged() {
        let directory = tempfile::tempdir().unwrap();
        let repository = repository_in(&directory);
        let entry = r#"{ "id": "nas", "name": "n", "host": "h", "port": 22, "username": "u", "authMethod": "agent" }"#;
        let folder = directory.path().join("fithuner");
        fs::create_dir_all(&folder).unwrap();
        fs::write(
            folder.join("connections.json"),
            format!(r#"{{ "schemaVersion": 1, "connections": [{entry}, {entry}] }}"#),
        )
        .unwrap();

        assert!(matches!(
            repository.load_all(),
            Err(ConnectionError::Storage(_))
        ));
    }

    #[test]
    fn reading_a_damaged_file_again_keeps_one_copy_and_updates_it_when_it_changes() {
        let directory = tempfile::tempdir().unwrap();
        let repository = repository_in(&directory);
        let folder = directory.path().join("fithuner");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("connections.json"), "{ not json").unwrap();

        let _ = repository.load_all();
        let _ = repository.load_all();
        let copies: Vec<String> = fs::read_dir(&folder)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .filter(|name| name.contains("damaged"))
            .collect();
        assert_eq!(copies, vec!["connections.damaged.json".to_owned()]);

        fs::write(folder.join("connections.json"), "{ still not json").unwrap();
        let _ = repository.load_all();
        assert_eq!(
            fs::read_to_string(folder.join("connections.damaged.json")).unwrap(),
            "{ still not json"
        );
    }
}
