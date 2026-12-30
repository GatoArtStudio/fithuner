/// The key a server showed during a connection attempt. It holds public data only.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ServerIdentity {
    host: String,
    port: u16,
    algorithm: String,
    fingerprint: String,
    public_key: String,
}

impl ServerIdentity {
    /// `public_key` is the OpenSSH text of the key (`algorithm base64`), without a comment.
    pub fn new(
        host: String,
        port: u16,
        algorithm: String,
        fingerprint: String,
        public_key: String,
    ) -> Self {
        Self {
            host,
            port,
            algorithm,
            fingerprint,
            public_key,
        }
    }

    pub fn host(&self) -> &str {
        &self.host
    }

    pub fn port(&self) -> u16 {
        self.port
    }

    pub fn algorithm(&self) -> &str {
        &self.algorithm
    }

    pub fn fingerprint(&self) -> &str {
        &self.fingerprint
    }

    pub fn public_key(&self) -> &str {
        &self.public_key
    }
}
