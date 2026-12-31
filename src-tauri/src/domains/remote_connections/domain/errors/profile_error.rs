use std::fmt;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ProfileError {
    EmptyName,
    InvalidHost,
    InvalidPort,
    EmptyUsername,
    InvalidUsername,
    InvalidStartFolder(String),
    MissingKeyFile,
    KeyFileNotAbsolute,
}

impl fmt::Display for ProfileError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::EmptyName => formatter.write_str("The connection needs a name"),
            Self::InvalidHost => formatter.write_str(
                "The server address cannot be empty or contain spaces, /, @ or control characters",
            ),
            Self::InvalidPort => formatter.write_str("The port must be between 1 and 65535"),
            Self::EmptyUsername => formatter.write_str("The connection needs a user name"),
            Self::InvalidUsername => {
                formatter.write_str("The user name cannot contain control characters")
            }
            Self::InvalidStartFolder(reason) => {
                write!(formatter, "The start folder is not valid: {reason}")
            }
            Self::MissingKeyFile => formatter.write_str("Choose the private key file"),
            Self::KeyFileNotAbsolute => {
                formatter.write_str("The private key file must have an absolute path")
            }
        }
    }
}

impl std::error::Error for ProfileError {}
