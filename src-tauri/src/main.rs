// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    if let Some(version) = option_env!("JOBMUTT_RELEASE_VERSION") {
        use std::{ffi::OsStr, os::unix::process::CommandExt, path::Path, process};
        let mut args = std::env::args_os();
        let argv0 = args.next().unwrap_or_default();
        let mut args = args.peekable();
        match args.peek().and_then(|arg| arg.to_str()) {
            Some("--release-version") => {
                println!("{version}");
                return;
            }
            Some("--release-source") => {
                println!(
                    "{}",
                    option_env!("JOBMUTT_RELEASE_SOURCE").unwrap_or("development")
                );
                return;
            }
            Some("--check-update" | "--update") => {
                let mode = if args.next().unwrap() == "--update" {
                    "update"
                } else {
                    "check"
                };
                let error = process::Command::new("python3")
                    .args([
                        "-I",
                        "-c",
                        include_str!("../../scripts/release/update.py"),
                        mode,
                    ])
                    .exec();
                eprintln!("Cannot run the JobMutt updater: {error}");
                process::exit(1);
            }
            _ => {}
        }
        let cli = args.peek().is_some_and(|arg| arg == "--cli");
        if cli {
            args.next();
        }
        if cli || Path::new(&argv0).file_name() == Some(OsStr::new("jobmutt")) {
            process::exit(jobmutt_lib::cli::run(
                args,
                std::io::stdin().lock(),
                std::io::stdout().lock(),
            ));
        }
    }
    jobmutt_lib::run()
}
