use std::path::PathBuf;

use crate::domains::shared_kernel::location::{Location, LocationError};

/// Text that could not become a location, kept with its reason so the command can report it per item.
pub type RejectedInput = (String, LocationError);

/// Parses a path for a command that only works on local files. Remote text is rejected here,
/// never treated as a relative path.
pub fn parse_local_path(text: &str) -> Result<PathBuf, LocationError> {
    match Location::parse(text)? {
        Location::Local(path) => Ok(path),
        Location::Remote { .. } => Err(LocationError::RemoteNotAvailable),
    }
}

/// Parses every text, keeping the valid ones and reporting each invalid one without stopping the rest.
pub fn parse_locations(texts: Vec<String>) -> (Vec<Location>, Vec<RejectedInput>) {
    split_valid(texts, Location::parse)
}

/// Parses every text as a local path, keeping the valid ones and reporting each invalid one.
pub fn parse_local_paths(texts: Vec<String>) -> (Vec<PathBuf>, Vec<RejectedInput>) {
    split_valid(texts, parse_local_path)
}

/// Parses every text as a local path, or fails with the first invalid one.
pub fn all_local_paths(texts: &[String]) -> Result<Vec<PathBuf>, LocationError> {
    texts.iter().map(|text| parse_local_path(text)).collect()
}

fn split_valid<T>(
    texts: Vec<String>,
    parse: impl Fn(&str) -> Result<T, LocationError>,
) -> (Vec<T>, Vec<RejectedInput>) {
    let mut valid = Vec::new();
    let mut rejected = Vec::new();
    for text in texts {
        match parse(&text) {
            Ok(value) => valid.push(value),
            Err(error) => rejected.push((text, error)),
        }
    }
    (valid, rejected)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_paths_are_taken_exactly_as_written() {
        let text = PathBuf::from("base")
            .join("notes.txt")
            .to_string_lossy()
            .into_owned();

        assert_eq!(parse_local_path(&text).unwrap(), PathBuf::from(&text));
    }

    #[test]
    fn remote_text_is_rejected_instead_of_becoming_a_relative_path() {
        assert_eq!(
            parse_local_path("remote://nas/home"),
            Err(LocationError::RemoteNotAvailable)
        );
        assert!(matches!(
            parse_local_path("remote://bad id/home"),
            Err(LocationError::InvalidConnectionId)
        ));
    }

    #[test]
    fn one_invalid_item_does_not_stop_the_others() {
        let (valid, rejected) =
            parse_local_paths(vec!["remote://nas/home".to_owned(), "base".to_owned()]);

        assert_eq!(valid, vec![PathBuf::from("base")]);
        assert_eq!(
            rejected,
            vec![(
                "remote://nas/home".to_owned(),
                LocationError::RemoteNotAvailable
            )]
        );
    }

    #[test]
    fn a_mixed_list_keeps_the_valid_locations_in_order() {
        let (valid, rejected) = parse_locations(vec![
            "remote://nas/a".to_owned(),
            "remote://nas//b/".to_owned(),
            "remote://nas".to_owned(),
            "local".to_owned(),
        ]);

        assert_eq!(
            valid,
            vec![
                Location::parse("remote://nas/a").unwrap(),
                Location::parse("remote://nas/b").unwrap(),
                Location::from(PathBuf::from("local")),
            ]
        );
        assert_eq!(rejected.len(), 1);
        assert_eq!(rejected[0].0, "remote://nas");
    }

    #[test]
    fn all_local_paths_fails_on_the_first_remote_item() {
        let texts = vec!["base".to_owned(), "remote://nas/home".to_owned()];

        assert_eq!(
            all_local_paths(&texts),
            Err(LocationError::RemoteNotAvailable)
        );
    }
}
