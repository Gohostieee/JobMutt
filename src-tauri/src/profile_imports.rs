use crate::{
    edit_targets::validate_data,
    job_imports::{now, Activity, Capabilities, Progress, Settings},
    profile::ProfileRecord,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::BTreeMap,
    fs,
    io::Write,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, OnceLock,
    },
};

pub trait ResumeImportProvider: Send + Sync {
    fn capabilities(&self) -> Result<Capabilities, String>;
    fn extract_resume(
        &self,
        text: &str,
        settings: &Settings,
        report: &dyn Fn(Progress) -> Result<(), String>,
        cancel: &AtomicBool,
    ) -> Result<Value, String>;
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SubmitResumeImport {
    pub id: String,
    pub name: String,
    pub source_name: String,
    pub text: String,
    pub model: String,
    pub effort: String,
    pub retry_of: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResumeImportRun {
    pub version: u32,
    pub id: String,
    pub request: SubmitResumeImport,
    pub settings: Settings,
    pub status: String,
    pub created_at: String,
    pub updated_at: String,
    pub events: Vec<Activity>,
    pub provider_thread_id: Option<String>,
    pub provider_turn_ids: Vec<String>,
    pub effective_model: Option<String>,
    pub effective_effort: Option<String>,
    pub error: Option<String>,
    pub result: Option<ProfileRecord>,
    pub warnings: Vec<String>,
}
pub fn pending(status: &str) -> bool {
    matches!(status, "queued" | "extracting")
}

/// Assemble career content using the generated canonical defaults, never model-authored styling.
pub fn profile_from_output(output: &Value, name: &str, id: &str) -> Result<ProfileRecord, String> {
    // The provider's strict schema encodes optional fields as null. The canonical
    // career contract only uses null for date endpoints; other nulls mean absent.
    fn omit_optional_nulls(value: &mut Value) {
        match value {
            Value::Object(fields) => {
                fields.retain(|key, child| !child.is_null() || key == "start" || key == "end");
                for child in fields.values_mut() {
                    omit_optional_nulls(child);
                }
            }
            Value::Array(items) => {
                for child in items {
                    omit_optional_nulls(child);
                }
            }
            _ => (),
        }
    }
    let mut normalized = output.clone();
    omit_optional_nulls(&mut normalized);
    let output = &normalized;
    static SCHEMA: OnceLock<jsonschema::Validator> = OnceLock::new();
    let validator = SCHEMA.get_or_init(|| {
        let schema: Value = serde_json::from_str(include_str!("profile-import-schema.json"))
            .expect("generated profile import schema");
        jsonschema::validator_for(&schema).expect("valid generated import schema")
    });
    if let Some(error) = validator.iter_errors(output).next() {
        return Err(format!(
            "Profile field {}: {}",
            error.instance_path(),
            error
        ));
    }
    let mut data: Value = serde_json::from_str(include_str!("profile-default-data.json"))
        .map_err(|e| e.to_string())?;
    data["basics"] = output["basics"].clone();
    data["summary"]["content"] = output["summary"].clone();
    let mut order = Vec::new();
    if !output["summary"].as_str().unwrap_or("").trim().is_empty() {
        order.push("summary".into());
    }
    for (key, items) in output["sections"]
        .as_object()
        .ok_or("Missing profile sections.")?
    {
        data["sections"][key]["items"] = items.clone();
        if items.as_array().is_some_and(|items| !items.is_empty()) {
            order.push(key.clone());
        }
    }
    data["customSections"] = output["customSections"].clone();
    for section in output["customSections"]
        .as_array()
        .ok_or("Missing custom sections.")?
    {
        order.push(
            section["id"]
                .as_str()
                .ok_or("Missing custom section identity.")?
                .into(),
        );
    }
    if data["basics"]["name"]
        .as_str()
        .unwrap_or("")
        .trim()
        .is_empty()
        && order.is_empty()
    {
        return Err(
            "No career information could be identified. Supply the full resume text and retry."
                .into(),
        );
    }
    fn check_ids(
        value: &Value,
        seen: &mut std::collections::HashSet<String>,
    ) -> Result<(), String> {
        match value {
            Value::Object(fields) => {
                if let Some(id) = fields.get("id") {
                    let id = id
                        .as_str()
                        .filter(|id| !id.trim().is_empty())
                        .ok_or("Each profile entry needs an identity.")?;
                    if !seen.insert(id.into()) {
                        return Err(format!("Duplicate profile entry identity: {id}. Generate distinct identities for each entry and role."));
                    }
                }
                for child in fields.values() {
                    check_ids(child, seen)?;
                }
            }
            Value::Array(items) => {
                for child in items {
                    check_ids(child, seen)?;
                }
            }
            _ => (),
        }
        Ok(())
    }
    check_ids(&data, &mut std::collections::HashSet::new())?;
    validate_data(&data)?;
    let stamp = now();
    let record = ProfileRecord {
        version: 1,
        id: id.into(),
        name: Some(name.into()),
        created_at: stamp.clone(),
        updated_at: stamp,
        section_order: order,
        data,
    };
    crate::profile::ProfileRepository::validate(&record)?;
    Ok(record)
}

pub struct ResumeImportService {
    root: PathBuf,
    provider: Arc<dyn ResumeImportProvider>,
    runs: Mutex<BTreeMap<String, ResumeImportRun>>,
    cancellation: Mutex<BTreeMap<String, Arc<AtomicBool>>>,
    worker: Mutex<()>,
}
impl ResumeImportService {
    pub fn new(root: PathBuf, provider: Arc<dyn ResumeImportProvider>) -> Result<Self, String> {
        fs::create_dir_all(&root)
            .map_err(|e| format!("Resume import storage is unavailable: {e}"))?;
        let mut runs = BTreeMap::new();
        for entry in fs::read_dir(&root).map_err(|e| e.to_string())? {
            let path = entry.map_err(|e| e.to_string())?.path();
            if path.extension().is_none_or(|ext| ext != "json") {
                continue;
            }
            let run: ResumeImportRun =
                serde_json::from_slice(&fs::read(&path).map_err(|e| e.to_string())?)
                    .map_err(|_| "A saved resume import is unreadable. Its data was preserved.")?;
            uuid::Uuid::parse_str(&run.id).map_err(|_| "Invalid saved resume import identity.")?;
            if run.version != 1 {
                return Err("Unsupported saved resume import version.".into());
            }
            runs.insert(run.id.clone(), run);
        }
        let service = Self {
            root,
            provider,
            runs: Mutex::new(runs),
            cancellation: Mutex::new(BTreeMap::new()),
            worker: Mutex::new(()),
        };
        // Never silently replay a private resume after a process restart.
        for run in service
            .runs
            .lock()
            .map_err(|_| "Resume imports unavailable.")?
            .values_mut()
        {
            if pending(&run.status) {
                run.status = "interrupted".into();
                run.error = Some(
                    "The app closed before this import finished. Retry explicitly to continue."
                        .into(),
                );
                run.updated_at = now();
                service.persist(run)?;
            }
        }
        Ok(service)
    }
    fn persist(&self, run: &ResumeImportRun) -> Result<(), String> {
        let mut temp = tempfile::NamedTempFile::new_in(&self.root).map_err(|e| e.to_string())?;
        serde_json::to_writer(&mut temp, run).map_err(|e| e.to_string())?;
        temp.flush()
            .and_then(|_| temp.as_file().sync_all())
            .map_err(|e| e.to_string())?;
        temp.persist(self.root.join(format!("{}.json", run.id)))
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    pub fn capabilities(&self) -> Result<Capabilities, String> {
        self.provider.capabilities()
    }
    pub fn list(&self) -> Result<Vec<ResumeImportRun>, String> {
        let mut runs: Vec<_> = self
            .runs
            .lock()
            .map_err(|_| "Resume imports unavailable.")?
            .values()
            .cloned()
            .collect();
        runs.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        Ok(runs)
    }
    pub fn submit(&self, request: SubmitResumeImport) -> Result<ResumeImportRun, String> {
        uuid::Uuid::parse_str(&request.id).map_err(|_| "Invalid resume import identity.")?;
        let reconcile =
            |runs: &BTreeMap<String, ResumeImportRun>| -> Result<Option<ResumeImportRun>, String> {
                match runs.get(&request.id) {
                    Some(run) if run.request == request => Ok(Some(run.clone())),
                    Some(_) => Err(
                        "This import identity already belongs to a different submission.".into(),
                    ),
                    None => Ok(None),
                }
            };
        if let Some(run) = reconcile(
            &*self
                .runs
                .lock()
                .map_err(|_| "Resume imports unavailable.")?,
        )? {
            return Ok(run);
        }
        if request.text.trim().len() < 40 || request.text.len() > 800_000 {
            return Err("Supply readable resume text between 40 and 800,000 bytes.".into());
        }
        if request.name.trim().is_empty()
            || request.name.trim() != request.name
            || request.name.encode_utf16().count() > 100
            || request.source_name.len() > 500
        {
            return Err(
                "Use a profile name between 1 and 100 characters and a shorter source filename."
                    .into(),
            );
        }
        let capabilities = self.capabilities()?;
        let selected = capabilities
            .models
            .iter()
            .find(|m| m.model == request.model)
            .ok_or("Choose an available Codex model.")?;
        if capabilities.status != "ready" {
            return Err(capabilities.message);
        }
        if !(selected.supported_reasoning_efforts.is_empty() && request.effort.is_empty())
            && !selected
                .supported_reasoning_efforts
                .iter()
                .any(|e| e.reasoning_effort == request.effort)
        {
            return Err("Choose an available thinking level.".into());
        }
        let mut runs = self
            .runs
            .lock()
            .map_err(|_| "Resume imports unavailable.")?;
        if let Some(run) = reconcile(&runs)? {
            return Ok(run);
        }
        if let Some(id) = &request.retry_of {
            let prior = runs
                .get(id)
                .ok_or("The previous resume import was not found.")?;
            if pending(&prior.status) || prior.status == "succeeded" {
                return Err("Only a stopped import can be retried.".into());
            }
        }
        let stamp = now();
        let run = ResumeImportRun {
            version: 1,
            id: request.id.clone(),
            settings: Settings {
                model: request.model.clone(),
                model_name: selected.display_name.clone(),
                effort: request.effort.clone(),
            },
            request,
            status: "queued".into(),
            created_at: stamp.clone(),
            updated_at: stamp,
            events: vec![],
            provider_thread_id: None,
            provider_turn_ids: vec![],
            effective_model: None,
            effective_effort: None,
            error: None,
            result: None,
            warnings: vec![],
        };
        self.persist(&run)?;
        runs.insert(run.id.clone(), run.clone());
        Ok(run)
    }
    fn update(
        &self,
        id: &str,
        change: impl FnOnce(&mut ResumeImportRun) -> Result<(), String>,
    ) -> Result<ResumeImportRun, String> {
        let mut runs = self
            .runs
            .lock()
            .map_err(|_| "Resume imports unavailable.")?;
        let current = runs.get_mut(id).ok_or("Resume import not found.")?;
        let mut next = current.clone();
        change(&mut next)?;
        next.updated_at = now();
        self.persist(&next)?;
        *current = next.clone();
        Ok(next)
    }
    pub fn cancel(&self, id: &str) -> Result<ResumeImportRun, String> {
        let result = self.update(id, |run| {
            if pending(&run.status) {
                run.status = "cancelled".into();
                run.error = None;
            }
            Ok(())
        })?;
        if let Some(flag) = self
            .cancellation
            .lock()
            .map_err(|_| "Resume imports unavailable.")?
            .get(id)
        {
            flag.store(true, Ordering::SeqCst);
        }
        Ok(result)
    }
    pub fn process_next(&self) -> Result<bool, String> {
        let Ok(_worker) = self.worker.try_lock() else {
            return Ok(false);
        };
        let Some(run) = self
            .list()?
            .into_iter()
            .rev()
            .find(|r| r.status == "queued")
        else {
            return Ok(false);
        };
        let cancel = Arc::new(AtomicBool::new(false));
        self.cancellation
            .lock()
            .map_err(|_| "Resume imports unavailable.")?
            .insert(run.id.clone(), cancel.clone());
        let started = self.update(&run.id, |r| {
            if r.status != "queued" {
                return Err("Resume import is no longer queued.".into());
            }
            r.status = "extracting".into();
            Ok(())
        });
        let result = started
            .and_then(|_| {
                self.provider.extract_resume(
                    &run.request.text,
                    &run.settings,
                    &|progress| {
                        self.update(&run.id, |r| {
                            if !pending(&r.status) {
                                return Err("This resume import is no longer active.".into());
                            }
                            match progress {
                                Progress::Provider { thread_id, turn_id } => {
                                    r.provider_thread_id = Some(thread_id);
                                    if !r.provider_turn_ids.contains(&turn_id) {
                                        r.provider_turn_ids.push(turn_id);
                                    }
                                }
                                Progress::Settings { model, effort } => {
                                    r.effective_model = model;
                                    r.effective_effort = effort;
                                }
                                Progress::Item {
                                    id,
                                    kind,
                                    title,
                                    text,
                                    status,
                                } => {
                                    let sequence =
                                        r.events.iter().map(|e| e.sequence).max().unwrap_or(0) + 1;
                                    let event = Activity {
                                        id: id.clone(),
                                        kind,
                                        title,
                                        text: text.chars().take(24_000).collect(),
                                        status,
                                        sequence,
                                        created_at: now(),
                                    };
                                    if let Some(prior) = r.events.iter_mut().find(|e| e.id == id) {
                                        *prior = event;
                                    } else {
                                        r.events.push(event);
                                    }
                                    while r.events.len() > 180
                                        || r.events.iter().map(|e| e.text.len()).sum::<usize>()
                                            > 1536 * 1024
                                    {
                                        r.events.remove(0);
                                    }
                                }
                                Progress::Source(_) => (),
                            }
                            Ok(())
                        })
                        .map(|_| ())
                    },
                    &cancel,
                )
            })
            .and_then(|output| {
                let record = profile_from_output(&output, &run.request.name, &run.id)?;
                let warnings = output["warnings"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .filter_map(Value::as_str)
                    .map(str::to_owned)
                    .collect::<Vec<_>>();
                Ok((record, warnings))
            });
        self.cancellation
            .lock()
            .map_err(|_| "Resume imports unavailable.")?
            .remove(&run.id);
        self.update(&run.id, |r| {
            // Cancellation wins even if a provider ignores the flag and returns a late result.
            if !pending(&r.status) {
                return Ok(());
            }
            match result {
                Ok((record, warnings)) => {
                    r.status = "succeeded".into();
                    r.result = Some(record);
                    r.warnings = warnings;
                }
                Err(error) => {
                    r.status = "failed".into();
                    r.error = Some(error);
                }
            }
            for event in &mut r.events {
                if event.status == "running" {
                    event.status = r.status.clone();
                }
            }
            Ok(())
        })?;
        Ok(true)
    }
}
