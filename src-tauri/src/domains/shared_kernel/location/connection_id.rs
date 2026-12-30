use super::LocationError;

const MAX_CONNECTION_ID_LENGTH: usize = 64;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct ConnectionId(String);

impl ConnectionId {
    pub fn parse(raw: &str) -> Result<Self, LocationError> {
        let has_valid_length = (1..=MAX_CONNECTION_ID_LENGTH).contains(&raw.len());
        let has_valid_characters = raw
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_');
        if !has_valid_length || !has_valid_characters {
            return Err(LocationError::InvalidConnectionId);
        }
        Ok(Self(raw.to_owned()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_letters_digits_dashes_and_underscores() {
        for raw in ["nas", "server-1", "My_Box_2", "a"] {
            assert_eq!(ConnectionId::parse(raw).unwrap().as_str(), raw);
        }
    }

    #[test]
    fn accepts_exactly_64_characters_and_rejects_65() {
        let longest = "a".repeat(64);

        assert!(ConnectionId::parse(&longest).is_ok());
        assert_eq!(
            ConnectionId::parse(&"a".repeat(65)),
            Err(LocationError::InvalidConnectionId)
        );
    }

    #[test]
    fn rejects_empty_ids_and_other_characters() {
        for raw in ["", "a b", "a/b", "a.b", "ñandu", "a\\b", "a:b", "a\0"] {
            assert_eq!(
                ConnectionId::parse(raw),
                Err(LocationError::InvalidConnectionId),
                "{raw:?} should be rejected"
            );
        }
    }
}
