use std::path::PathBuf;

use crate::domains::open_requests::domain::OpenIntent;

pub struct OpenRequestInput {
    pub texts: Vec<String>,
    pub base_directory: PathBuf,
    pub intent: OpenIntent,
}
