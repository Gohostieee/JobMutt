fn main() -> std::process::ExitCode {
    let code = jobmutt_lib::cli::run(
        std::env::args_os().skip(1),
        std::io::stdin().lock(),
        std::io::stdout().lock(),
    );
    std::process::ExitCode::from(code as u8)
}
