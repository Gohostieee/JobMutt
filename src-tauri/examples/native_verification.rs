// The same native application and bundled frontend, with a separate executable
// so verification never replaces or stops someone's running development app.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
fn main() {
    jobmutt_lib::run();
}
