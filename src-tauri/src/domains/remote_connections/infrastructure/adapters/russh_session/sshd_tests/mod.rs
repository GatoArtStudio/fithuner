//! Runs throwaway sshd servers on loopback. Ignored by default: run with `cargo test -- --ignored sshd`.
//! Needs `sshd` and `ssh-keygen` on the PATH. Every file they write lives in a temporary folder.

mod harness;
mod heads;
mod login;
mod transfers;
mod trees;
