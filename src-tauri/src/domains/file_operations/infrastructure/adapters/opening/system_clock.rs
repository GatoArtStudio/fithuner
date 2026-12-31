use std::time::SystemTime;

use crate::domains::file_operations::application::ClockPort;

pub struct SystemClock;

impl ClockPort for SystemClock {
    fn now(&self) -> SystemTime {
        SystemTime::now()
    }
}
