const END_OF_OPTIONS: &str = "--";

/// Keeps the texts that can be paths from a command line. The first argument is the program itself.
/// Options (starting with `-`) are ignored, except that everything after `--` is a path.
pub fn arguments_to_texts(arguments: impl IntoIterator<Item = String>) -> Vec<String> {
    let mut after_end_of_options = false;
    arguments
        .into_iter()
        .skip(1)
        .filter_map(|argument| {
            if after_end_of_options {
                return Some(argument);
            }
            if argument == END_OF_OPTIONS {
                after_end_of_options = true;
                return None;
            }
            (!argument.starts_with('-')).then_some(argument)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn texts(arguments: &[&str]) -> Vec<String> {
        arguments_to_texts(arguments.iter().map(|argument| argument.to_string()))
    }

    #[test]
    fn the_program_name_is_not_a_path() {
        assert_eq!(texts(&["fithuner", "folder"]), vec!["folder"]);
    }

    #[test]
    fn options_are_ignored_before_end_of_options() {
        assert_eq!(texts(&["fithuner", "--debug", "folder"]), vec!["folder"]);
        assert_eq!(texts(&["fithuner", "-x"]), Vec::<String>::new());
    }

    #[test]
    fn everything_after_end_of_options_is_a_path() {
        assert_eq!(
            texts(&["fithuner", "--", "-odd name", "--also"]),
            vec!["-odd name", "--also"]
        );
    }

    #[test]
    fn arguments_keep_their_order_and_spaces() {
        assert_eq!(
            texts(&["fithuner", "first folder", "second"]),
            vec!["first folder", "second"]
        );
    }
}
