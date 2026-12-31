use std::path::PathBuf;

use crate::domains::open_requests::domain::{FailureReason, OpenIntent, OpenRequest, PathKind};

/// Turns the inspected paths of one call into requests. Items that share a folder become one
/// request selecting all of them, and the order of the first occurrence is kept.
pub fn plan_requests(intent: OpenIntent, inspected: Vec<(PathBuf, PathKind)>) -> Vec<OpenRequest> {
    let mut requests: Vec<OpenRequest> = Vec::new();
    for (path, kind) in inspected {
        let failure = match kind {
            PathKind::Missing => Some(FailureReason::Missing),
            PathKind::Unreadable => Some(FailureReason::Unreadable),
            PathKind::Directory | PathKind::File => None,
        };
        if let Some(reason) = failure {
            requests.push(OpenRequest::Failed { path, reason });
            continue;
        }
        let (folder, selected) = folder_and_selection(intent, path, kind);
        add_to_folder(&mut requests, folder, selected);
    }
    requests
}

fn folder_and_selection(
    intent: OpenIntent,
    path: PathBuf,
    kind: PathKind,
) -> (PathBuf, Option<PathBuf>) {
    if intent == OpenIntent::Open && kind == PathKind::Directory {
        return (path, None);
    }
    match path.parent() {
        Some(parent) => (parent.to_path_buf(), Some(path)),
        None => (path, None),
    }
}

fn add_to_folder(requests: &mut Vec<OpenRequest>, folder: PathBuf, selected: Option<PathBuf>) {
    let existing = requests.iter_mut().find_map(|request| match request {
        OpenRequest::Show {
            folder: existing_folder,
            selection,
        } if *existing_folder == folder => Some(selection),
        _ => None,
    });
    match existing {
        Some(selection) => {
            if let Some(item) = selected.filter(|item| !selection.contains(item)) {
                selection.push(item);
            }
        }
        None => requests.push(OpenRequest::Show {
            folder,
            selection: selected.into_iter().collect(),
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder() -> PathBuf {
        PathBuf::from("root").join("folder")
    }

    fn child(name: &str) -> PathBuf {
        folder().join(name)
    }

    #[test]
    fn open_shows_a_folder_without_selection() {
        let requests = plan_requests(OpenIntent::Open, vec![(folder(), PathKind::Directory)]);

        assert_eq!(
            requests,
            vec![OpenRequest::Show {
                folder: folder(),
                selection: vec![]
            }]
        );
    }

    #[test]
    fn open_selects_a_file_in_its_parent() {
        let requests = plan_requests(OpenIntent::Open, vec![(child("a.txt"), PathKind::File)]);

        assert_eq!(
            requests,
            vec![OpenRequest::Show {
                folder: folder(),
                selection: vec![child("a.txt")]
            }]
        );
    }

    #[test]
    fn reveal_selects_a_folder_in_its_parent() {
        let requests = plan_requests(
            OpenIntent::Reveal,
            vec![(child("sub"), PathKind::Directory)],
        );

        assert_eq!(
            requests,
            vec![OpenRequest::Show {
                folder: folder(),
                selection: vec![child("sub")]
            }]
        );
    }

    #[test]
    fn items_with_the_same_parent_become_one_request_in_order() {
        let requests = plan_requests(
            OpenIntent::Reveal,
            vec![
                (child("b"), PathKind::File),
                (child("a"), PathKind::Directory),
                (child("b"), PathKind::File),
            ],
        );

        assert_eq!(
            requests,
            vec![OpenRequest::Show {
                folder: folder(),
                selection: vec![child("b"), child("a")]
            }]
        );
    }

    #[test]
    fn a_folder_and_an_item_inside_it_share_one_request() {
        let requests = plan_requests(
            OpenIntent::Open,
            vec![
                (folder(), PathKind::Directory),
                (child("a.txt"), PathKind::File),
            ],
        );

        assert_eq!(
            requests,
            vec![OpenRequest::Show {
                folder: folder(),
                selection: vec![child("a.txt")]
            }]
        );
    }

    #[test]
    fn missing_and_unreadable_paths_become_failures_in_their_place() {
        let requests = plan_requests(
            OpenIntent::Open,
            vec![
                (child("gone"), PathKind::Missing),
                (child("locked"), PathKind::Unreadable),
                (child("a.txt"), PathKind::File),
            ],
        );

        assert_eq!(
            requests,
            vec![
                OpenRequest::Failed {
                    path: child("gone"),
                    reason: FailureReason::Missing
                },
                OpenRequest::Failed {
                    path: child("locked"),
                    reason: FailureReason::Unreadable
                },
                OpenRequest::Show {
                    folder: folder(),
                    selection: vec![child("a.txt")]
                },
            ]
        );
    }

    #[test]
    fn a_root_item_has_no_parent_so_it_is_shown_without_selection() {
        let root = PathBuf::from(std::path::MAIN_SEPARATOR_STR);
        let requests = plan_requests(
            OpenIntent::Reveal,
            vec![(root.clone(), PathKind::Directory)],
        );

        assert_eq!(
            requests,
            vec![OpenRequest::Show {
                folder: root,
                selection: vec![]
            }]
        );
    }
}
