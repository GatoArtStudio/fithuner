/// Why a text sent by another program is not a path Fithuner accepts. Never carries the text.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RequestedPathError {
    Empty,
    ContainsNul,
    UnsupportedScheme,
    UnsupportedHost,
    MissingUriPath,
    InvalidEncoding,
}
