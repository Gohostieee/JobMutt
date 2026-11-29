pub mod api;
pub mod bridge;
pub mod documents;
mod schema;
mod workflow;
pub(crate) mod workspace;

use serde_json::{json, Value};

pub const VERSION: &str = match option_env!("JOBMUTT_RELEASE_VERSION") {
    Some(version) => version,
    None => env!("CARGO_PKG_VERSION"),
};
use std::{
    ffi::OsString,
    fs,
    io::{Read, Write},
    path::PathBuf,
};

// Positional names also describe the exact JSON arguments sent to the shared app API.
const COMMANDS: &[(&str, &str, &[&str])] = &[
    ("status", "status", &[]),
    ("schema", "get_workspace_schema", &[]),
    ("profiles list", "list_profiles", &[]),
    ("profiles active", "load_profile", &[]),
    ("profiles get", "open_profile", &["id"]),
    ("profiles activate", "activate_profile", &["id"]),
    ("profiles create", "create_profile", &[]),
    ("profiles save", "save_profile", &[]),
    ("profiles delete", "delete_profile", &[]),
    ("resumes list", "list_resumes", &[]),
    ("resumes get", "open_resume", &["id"]),
    ("resumes create", "create_resume", &[]),
    ("resumes from-profile", "resume_from_profile", &["profileId"]),
    ("resumes check", "check_resume", &["id"]),
    ("resumes preview", "preview_resume", &["id", "output"]),
    ("resumes export", "export_resume", &["id", "output"]),
    ("resumes save", "save_resume", &[]),
    ("resumes migrate", "migrate_resume", &[]),
    ("resumes delete", "delete_resume", &[]),
    ("jobs list", "list_jobs", &[]),
    ("jobs get", "open_job", &["id"]),
    ("imports capabilities", "import_capabilities", &[]),
    ("imports list", "list_imports", &[]),
    ("imports get", "read_import", &["id"]),
    ("imports source", "read_import_source", &["id", "sourceId"]),
    ("imports submit", "submit_import", &[]),
    ("imports cancel", "cancel_import", &["id"]),
    ("imports retry", "retry_import", &["id"]),
    (
        "resume-imports capabilities",
        "resume_import_capabilities",
        &[],
    ),
    ("resume-imports list", "list_resume_imports", &[]),
    ("resume-imports submit", "submit_resume_import", &[]),
    ("resume-imports cancel", "cancel_resume_import", &["id"]),
    ("connection", "codex_connection", &[]),
    ("edits list", "list_edit_jobs", &[]),
    ("edits submit", "submit_edit", &[]),
    ("edits cancel", "cancel_edit", &["id"]),
    ("edits retry", "retry_edit", &["id", "operationId"]),
    ("edits undo", "undo_edit", &["id"]),
];

fn command_name(operation: &str) -> &str {
    COMMANDS
        .iter()
        .find(|entry| entry.1 == operation)
        .map(|entry| entry.0)
        .unwrap_or(operation)
}

pub fn data_dir() -> Result<PathBuf, String> {
    if let Some(path) = std::env::var_os("JOBMUTT_DATA_DIR") {
        let path = PathBuf::from(path);
        if !path.is_absolute() {
            return Err("JOBMUTT_DATA_DIR must be an absolute path.".into());
        }
        return Ok(path);
    }
    dirs::data_local_dir()
        .map(|path| path.join("com.jobmutt.app"))
        .ok_or_else(|| "Could not locate JobMutt's local data directory.".into())
}

fn help(group: &[String]) -> String {
    let mut help = String::from("JobMutt CLI — access your local workspace\n\nUsage: jobmutt <command> [arguments] [options]\n\n");
    let prefix = group.join(" ");
    for (command, operation, positional) in COMMANDS {
        if !prefix.is_empty() && !command.starts_with(&prefix) {
            continue;
        }
        let args = positional
            .iter()
            .map(|name| format!(" <{name}>"))
            .collect::<String>();
        help.push_str(&format!("  {command}{args}\n"));
        if let Some(definition) = schema::definitions()
            .into_iter()
            .find(|definition| definition.name == *operation)
        {
            help.push_str(&format!("      {}\n", definition.description));
        }
    }
    help.push_str("\n  commands                  List all commands and JSON input schemas\n  call <operation>          Call an operation using its machine name\n\nOptions:\n  --input <file|->          Read a JSON argument object from a file or stdin\n  --json <object>           Supply JSON arguments inline\n  --name <name>             Name a resume created from a profile\n  --format <a4|letter>      Choose the new resume page format\n  --id <uuid>              Set the identity for retry-safe creation\n  --output <path>          Choose an export file or new preview directory\n  --overwrite              Replace an existing export file\n  --pretty                  Pretty-print JSON output\n  --data-dir <absolute>     Select an isolated JobMutt data directory\n  --help, -h                Show help (also works after a command group)\n  --version, -V             Show version\n\nLocal commands work with the app closed. Profile-to-resume conversion, document rendering, and submitting or retrying background work still require the desktop app.\nSuccess: {\"ok\":true,\"result\":...}; failure: {\"ok\":false,\"error\":...} and exit code 1.\nRead a profile/resume first and include its exact snapshot as previous when saving or deleting.\n");
    help
}

fn input_json(mut reader: impl Read) -> Result<Value, String> {
    let mut bytes = Vec::new();
    reader
        .by_ref()
        .take(bridge::MAX_INPUT + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| error.to_string())?;
    if bytes.len() as u64 > bridge::MAX_INPUT {
        return Err("CLI input exceeds 16 MiB.".into());
    }
    let value = serde_json::from_slice::<Value>(&bytes)
        .map_err(|error| format!("Invalid JSON input: {error}"))?;
    if !value.is_object() {
        return Err("CLI input must be a JSON argument object.".into());
    }
    Ok(value)
}

pub fn run(
    args: impl IntoIterator<Item = OsString>,
    mut stdin: impl Read,
    mut stdout: impl Write,
) -> i32 {
    let args: Vec<OsString> = args.into_iter().collect();
    let mut pretty = false;
    let mut check_failed = false;
    let result = (|| {
        let mut words = Vec::new();
        let mut input = None;
        let mut inline = None;
        let mut directory = None;
        let mut show_help = false;
        let mut options = serde_json::Map::new();
        let mut index = 0;
        while index < args.len() {
            let arg = args[index]
                .to_str()
                .ok_or("Command arguments must be valid Unicode.")?;
            match arg {
                "--pretty" => pretty = true,
                "--help" | "-h" => show_help = true,
                "--version" | "-V" => {
                    return Ok(Some(format!("jobmutt {VERSION}\n")))
                }
                "--overwrite" => {
                    if options.insert("overwrite".into(), json!(true)).is_some() { return Err("--overwrite can only be supplied once.".into()); }
                }
                "--name" | "--format" | "--id" | "--output" => {
                    index += 1;
                    let value = args.get(index).and_then(|value| value.to_str()).ok_or_else(|| format!("{arg} needs a value."))?;
                    if options.insert(arg[2..].into(), json!(value)).is_some() { return Err(format!("{arg} can only be supplied once.")); }
                }
                "--input" | "--json" | "--data-dir" => {
                    index += 1;
                    let value = args
                        .get(index)
                        .ok_or_else(|| format!("{arg} needs a value."))?;
                    match arg {
                        "--input" if input.is_none() => input = Some(value.clone()),
                        "--json" if inline.is_none() => inline = Some(value.clone()),
                        "--data-dir" if directory.is_none() => {
                            directory = Some(PathBuf::from(value))
                        }
                        _ => return Err(format!("{arg} can only be supplied once.")),
                    }
                }
                value if value.starts_with('-') => return Err(format!("Unknown option: {value}")),
                _ => words.push(arg.to_owned()),
            }
            index += 1;
        }
        if show_help || words.is_empty() {
            return Ok(Some(help(&words)));
        }
        if input.is_some() && inline.is_some() {
            return Err("Choose either --input or --json.".into());
        }
        let mut arguments = if let Some(path) = input {
            if path == "-" {
                input_json(&mut stdin)?
            } else {
                input_json(
                    fs::File::open(&path)
                        .map_err(|error| format!("Couldn't open CLI input: {error}"))?,
                )?
            }
        } else if let Some(inline) = inline {
            input_json(
                inline
                    .to_str()
                    .ok_or("JSON input must be valid Unicode.")?
                    .as_bytes(),
            )?
        } else {
            json!({})
        };
        for (key, value) in options {
            if arguments.get(&key).is_some() { return Err(format!("{key} was supplied both as an option and in JSON.")); }
            arguments[&key] = value;
        }
        let (operation, positionals) = if words.first().map(String::as_str) == Some("call") {
            if words.len() != 2 {
                return Err("Usage: jobmutt call <operation> --input <file|->".into());
            }
            (words[1].as_str(), &[][..])
        } else if words == ["commands"] {
            let result =
                serde_json::to_value(schema::definitions()).map_err(|error| error.to_string())?;
            return Ok(Some(format_json(
                json!({"ok":true,"result":result}),
                pretty,
            )?));
        } else {
            let (command, operation, positional) = COMMANDS
                .iter()
                .find(|(command, _, _)| {
                    let parts: Vec<_> = command.split(' ').collect();
                    words.len() >= parts.len()
                        && words.iter().zip(parts).all(|(word, part)| word == part)
                })
                .ok_or_else(|| {
                    "Unknown command. Run jobmutt --help or jobmutt commands.".to_owned()
                })?;
            let skip = command.split(' ').count();
            let supplied = &words[skip..];
            if supplied.len() > positional.len() {
                return Err(format!("Too many arguments for {command}."));
            }
            for (name, value) in positional.iter().zip(supplied) {
                if arguments.get(*name).is_some() {
                    return Err(format!(
                        "{name} was supplied both positionally and in JSON."
                    ));
                }
                arguments[*name] = json!(value);
            }
            (*operation, &positional[supplied.len()..])
        };
        for name in positionals {
            if arguments.get(*name).is_none() {
                return Err(format!("Missing argument: {name}"));
            }
        }
        if words.first().map(String::as_str) != Some("call") && operation == "resume_from_profile" && arguments.get("id").is_none() {
            arguments["id"] = json!(uuid::Uuid::new_v4().to_string());
        }
        if ["preview_resume", "export_resume"].contains(&operation) {
            if let Some(output) = arguments.get("output").and_then(Value::as_str) {
                let path = PathBuf::from(output);
                if !path.is_absolute() {
                    arguments["output"] = json!(std::env::current_dir().map_err(|error| error.to_string())?.join(path));
                }
            }
        }
        let definition = schema::definitions()
            .into_iter()
            .find(|definition| definition.name == operation)
            .ok_or_else(|| format!("Unknown command operation: {operation}"))?;
        let validator = jsonschema::options()
            .should_validate_formats(true)
            .build(&definition.input_schema)
            .map_err(|error| error.to_string())?;
        validator
            .validate(&arguments)
            .map_err(|error| format!("Invalid command arguments: {error}"))?;
        let result = if operation == "get_workspace_schema" {
            schema::workspace_schema()?
        } else {
            let root = directory.map(Ok).unwrap_or_else(data_dir)?;
            if !root.is_absolute() {
                return Err("--data-dir must be an absolute path.".into());
            }
            workspace::execute(&root, operation, arguments)?
        };
        check_failed = ["check_resume", "preview_resume"].contains(&operation) && result["passed"] == false;
        Ok(Some(format_json(
            json!({"ok":true,"result":result}),
            pretty,
        )?))
    })();
    match result {
        Ok(Some(text)) => {
            if stdout.write_all(text.as_bytes()).is_ok() {
                if check_failed { 2 } else { 0 }
            } else {
                1
            }
        }
        Ok(None) => 0,
        Err(error) => {
            let text = format_json(json!({"ok":false,"error":error}), pretty)
                .unwrap_or_else(|_| "{\"ok\":false,\"error\":\"Output failed\"}\n".into());
            let _ = stdout.write_all(text.as_bytes());
            1
        }
    }
}

fn format_json(value: Value, pretty: bool) -> Result<String, String> {
    let mut text = if pretty {
        serde_json::to_string_pretty(&value)
    } else {
        serde_json::to_string(&value)
    }
    .map_err(|error| error.to_string())?;
    text.push('\n');
    Ok(text)
}
