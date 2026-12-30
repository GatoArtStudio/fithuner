use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use crate::domains::remote_connections::application::ConnectionRepositoryPort;
use crate::domains::remote_connections::domain::{ConnectionError, ConnectionProfile};

#[derive(Default)]
pub struct FakeConnectionRepository {
    profiles: Mutex<Vec<ConnectionProfile>>,
    failing: AtomicBool,
}

impl FakeConnectionRepository {
    pub fn with(profiles: Vec<ConnectionProfile>) -> Self {
        Self {
            profiles: Mutex::new(profiles),
            failing: AtomicBool::new(false),
        }
    }

    pub fn failing() -> Self {
        Self {
            profiles: Mutex::new(Vec::new()),
            failing: AtomicBool::new(true),
        }
    }

    /// The profiles as they are stored now.
    pub fn saved(&self) -> Vec<ConnectionProfile> {
        self.profiles.lock().unwrap().clone()
    }

    fn check(&self) -> Result<(), ConnectionError> {
        if self.failing.load(Ordering::SeqCst) {
            return Err(ConnectionError::Storage(
                "The connections file is unavailable".to_owned(),
            ));
        }
        Ok(())
    }
}

impl ConnectionRepositoryPort for FakeConnectionRepository {
    fn load_all(&self) -> Result<Vec<ConnectionProfile>, ConnectionError> {
        self.check()?;
        Ok(self.profiles.lock().unwrap().clone())
    }

    fn update(
        &self,
        change: &mut dyn FnMut(&mut Vec<ConnectionProfile>) -> Result<(), ConnectionError>,
    ) -> Result<(), ConnectionError> {
        self.check()?;
        let mut stored = self.profiles.lock().unwrap();
        let mut changed = stored.clone();
        change(&mut changed)?;
        *stored = changed;
        Ok(())
    }
}
