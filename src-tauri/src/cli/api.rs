//! Shared command boundary for standalone execution and the desktop app's local CLI bridge.
use super::schema;
use crate::{
    codex::Generator,
    edit_jobs::EditJobService,
    edit_targets::validate_data,
    job_imports::ImportService,
    profile::{ProfileRecord, ProfileRepository},
    profile_imports::ResumeImportService,
    resumes::{ResumeRecord, ResumeRepository},
};
use serde::{de::DeserializeOwned, Serialize};
use serde_json::{json, Value};
use std::sync::Arc;

pub const CHANGE_EVENT: &str = "jobmutt://workspace-changed";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceChange {
    pub domain: &'static str,
}

pub struct Workspace {
    pub resumes: Arc<ResumeRepository>,
    pub profiles: Arc<ProfileRepository>,
    pub imports: Result<Arc<ImportService>, String>,
    pub resume_imports: Result<Arc<ResumeImportService>, String>,
    pub edits: Result<Arc<EditJobService>, String>,
    pub generator: Arc<dyn Generator>,
    pub documents: Arc<dyn super::documents::DocumentEngine>,
    pub changed: Arc<dyn Fn(WorkspaceChange) + Send + Sync>,
}
struct Definition {
    command: schema::CommandDefinition,
    validator: jsonschema::Validator,
}
#[derive(Clone)]
pub struct Api {
    workspace: Arc<Workspace>,
    definitions: Arc<Vec<Definition>>,
}

fn argument<T: DeserializeOwned>(arguments: &Value, name: &str) -> Result<T, String> {
    serde_json::from_value(
        arguments
            .get(name)
            .cloned()
            .ok_or_else(|| format!("Missing argument: {name}"))?,
    )
    .map_err(|error| format!("Invalid {name}: {error}"))
}
fn value(result: impl Serialize) -> Result<Value, String> {
    serde_json::to_value(result).map_err(|error| error.to_string())
}
fn service<T>(service: &Result<Arc<T>, String>) -> Result<&T, String> {
    service.as_ref().map(Arc::as_ref).map_err(Clone::clone)
}
pub(super) fn status(connected: bool) -> Value {
    json!({"connected":connected,"version":env!("CARGO_PKG_VERSION")})
}
pub(super) fn validate_resume(record: &ResumeRecord) -> Result<(), String> {
    if record.name.encode_utf16().count() > 100 || record.name.trim() != record.name {
        return Err("Use a trimmed resume name between 1 and 100 characters.".into());
    }
    for timestamp in [&record.created_at, &record.updated_at] {
        chrono::DateTime::parse_from_rfc3339(timestamp).map_err(|_| "Invalid resume timestamp.")?;
    }
    validate_data(&record.data)
        .map_err(|message| message.replace("Codex returned content", "The resume contains content"))
}

impl Api {
    pub fn new(workspace: Workspace) -> Result<Self, String> {
        let definitions = schema::definitions()
            .into_iter()
            .map(|command| {
                let validator = jsonschema::options()
                    .should_validate_formats(true)
                    .build(&command.input_schema)
                    .map_err(|error| error.to_string())?;
                Ok(Definition { command, validator })
            })
            .collect::<Result<_, String>>()?;
        Ok(Self {
            workspace: Arc::new(workspace),
            definitions: Arc::new(definitions),
        })
    }

    pub fn execute(&self, name: &str, arguments: Value) -> Result<Value, String> {
        let definition = self
            .definitions
            .iter()
            .find(|definition| definition.command.name == name)
            .ok_or_else(|| format!("Unknown command: {name}"))?;
        if let Err(error) = definition.validator.validate(&arguments) {
            return Err(format!("Invalid command arguments: {error}"));
        }
        let w = &self.workspace;
        let result = match name {
            "get_workspace_schema" => schema::workspace_schema(),
            "status" => Ok(status(true)),
            "list_resumes" => value(w.resumes.list()?),
            "open_resume" => value(w.resumes.open(&argument::<String>(&arguments, "id")?)?),
            "resume_from_profile" => super::workflow::from_profile(&w.resumes, &w.profiles, w.documents.as_ref(), &arguments),
            "check_resume" | "preview_resume" | "export_resume" => super::workflow::document(&w.resumes, w.documents.as_ref(), name, &arguments),
            "create_resume" => {
                let mut record = argument::<ResumeRecord>(&arguments, "record")?;
                record.presentation.get_or_insert_with(schema::default_presentation);
                validate_resume(&record)?;
                value(w.resumes.create(record)?)
            }
            "save_resume" | "migrate_resume" => {
                let record = argument::<ResumeRecord>(&arguments, "record")?;
                validate_resume(&record)?;
                value(w.resumes.save(
                    record,
                    argument(&arguments, "previous")?,
                    name == "migrate_resume",
                )?)
            }
            "delete_resume" => {
                w.resumes.delete(argument(&arguments, "previous")?)?;
                Ok(json!({"deleted":true}))
            }
            "list_profiles" => value(w.profiles.list()?),
            "load_profile" => value(w.profiles.load()?),
            "open_profile" => {
                let id: String = argument(&arguments, "id")?;
                value(
                    w.profiles
                        .list()?
                        .profiles
                        .into_iter()
                        .find(|profile| profile.id == id)
                        .ok_or("Profile not found.")?,
                )
            }
            "activate_profile" => value(w.profiles.activate(argument(&arguments, "id")?)?),
            "create_profile" => value(
                w.profiles
                    .create(argument::<ProfileRecord>(&arguments, "candidate")?)?,
            ),
            "save_profile" => value(w.profiles.save(
                argument(&arguments, "candidate")?,
                argument(&arguments, "previous")?,
            )?),
            "delete_profile" => value(w.profiles.delete(argument(&arguments, "previous")?)?),
            "list_jobs" | "list_imports" => value(service(&w.imports)?.snapshot()?),
            "open_job" => {
                let id: String = argument(&arguments, "id")?;
                value(
                    service(&w.imports)?
                        .snapshot()?
                        .jobs
                        .into_iter()
                        .find(|job| job.id == id)
                        .ok_or("Job not found.")?,
                )
            }
            "import_capabilities" => value(service(&w.imports)?.capabilities()?),
            "read_import" => value(service(&w.imports)?.read(
                &argument::<String>(&arguments, "id")?,
                arguments.get("after").and_then(Value::as_u64).unwrap_or(0),
            )?),
            "read_import_source" => value(service(&w.imports)?.read_source(
                &argument::<String>(&arguments, "id")?,
                &argument::<String>(&arguments, "sourceId")?,
            )?),
            "submit_import" => {
                value(service(&w.imports)?.submit(argument(&arguments, "request")?)?)
            }
            "cancel_import" => {
                value(service(&w.imports)?.cancel(&argument::<String>(&arguments, "id")?)?)
            }
            "retry_import" => value(service(&w.imports)?.retry(
                &argument::<String>(&arguments, "id")?,
                argument(&arguments, "request")?,
            )?),
            "resume_import_capabilities" => value(service(&w.resume_imports)?.capabilities()?),
            "list_resume_imports" => value(service(&w.resume_imports)?.list()?),
            "submit_resume_import" => {
                value(service(&w.resume_imports)?.submit(argument(&arguments, "request")?)?)
            }
            "cancel_resume_import" => {
                value(service(&w.resume_imports)?.cancel(&argument::<String>(&arguments, "id")?)?)
            }
            "codex_connection" => value(w.generator.connection()?),
            "list_edit_jobs" => value(service(&w.edits)?.list()?),
            "submit_edit" => value(service(&w.edits)?.submit(argument(&arguments, "request")?)?),
            "cancel_edit" => {
                value(service(&w.edits)?.cancel(&argument::<String>(&arguments, "id")?)?)
            }
            "retry_edit" => value(service(&w.edits)?.retry(
                &argument::<String>(&arguments, "id")?,
                argument(&arguments, "operationId")?,
            )?),
            "undo_edit" => value(service(&w.edits)?.undo(&argument::<String>(&arguments, "id")?)?),
            _ => Err(format!("Unknown command: {name}")),
        }?;
        if !definition.command.read_only && !["preview_resume", "export_resume"].contains(&name) {
            let domain = if name.contains("profile") {
                "profiles"
            } else if name.contains("resume") || name.contains("edit") {
                "resumes"
            } else {
                "jobs"
            };
            (w.changed)(WorkspaceChange { domain });
        }
        Ok(result)
    }
}
