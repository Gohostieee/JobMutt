use crate::job_source::{posting_url, Source, SourceProvider};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
};

pub fn now() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}
fn deserialize_status<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<String, D::Error> {
    let status = String::deserialize(deserializer)?;
    let allowed: Vec<String> = serde_json::from_str(include_str!("job-statuses.json"))
        .map_err(serde::de::Error::custom)?;
    if allowed.contains(&status) {
        Ok(status)
    } else {
        Err(serde::de::Error::custom("Unsupported import status"))
    }
}
fn pending(status: &str) -> bool {
    [
        "queued",
        "fetching",
        "extracting",
        "validating",
        "saving",
        "cancelling",
    ]
    .contains(&status)
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffortOption {
    pub reasoning_effort: String,
    pub description: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelOption {
    pub id: String,
    pub model: String,
    pub display_name: String,
    pub is_default: bool,
    pub default_reasoning_effort: String,
    pub supported_reasoning_efforts: Vec<EffortOption>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Capabilities {
    pub status: String,
    pub message: String,
    pub models: Vec<ModelOption>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SubmitImport {
    pub id: String,
    pub url: String,
    pub model: String,
    pub effort: String,
    pub text: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub model: String,
    pub model_name: String,
    pub effort: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Attempt {
    pub id: String,
    #[serde(flatten)]
    pub settings: Settings,
    pub created_at: String,
    pub provider_thread_id: Option<String>,
    pub provider_turn_id: Option<String>,
    #[serde(default)]
    pub provider_turn_ids: Vec<String>,
    #[serde(default)]
    pub source_id: Option<String>,
    #[serde(default)]
    pub sources: Vec<SourceReference>,
    #[serde(default)]
    pub effective_model: Option<String>,
    #[serde(default)]
    pub effective_effort: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Activity {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub text: String,
    pub status: String,
    pub sequence: u64,
    pub created_at: String,
}
pub enum Progress {
    Source(Source),
    Settings {
        model: Option<String>,
        effort: Option<String>,
    },
    Item {
        id: String,
        kind: String,
        title: String,
        text: String,
        status: String,
    },
    Provider {
        thread_id: String,
        turn_id: String,
    },
}
impl Progress {
    pub fn item(id: &str, kind: &str, title: &str, text: &str, status: &str) -> Self {
        Self::Item {
            id: id.into(),
            kind: kind.into(),
            title: title.into(),
            text: text.into(),
            status: status.into(),
        }
    }
}
pub trait ImportProvider: Send + Sync {
    fn capabilities(&self) -> Result<Capabilities, String>;
    fn extract(
        &self,
        source: &Source,
        settings: &Settings,
        report: &dyn Fn(Progress) -> Result<(), String>,
        cancelled: &AtomicBool,
    ) -> Result<Value, String>;
    fn import(
        &self,
        url: &str,
        supplied: Option<&Source>,
        settings: &Settings,
        retrieval: &dyn SourceProvider,
        report: &dyn Fn(Progress) -> Result<(), String>,
        cancel: &AtomicBool,
    ) -> Result<ImportOutput, String> {
        let source = match supplied
            .cloned()
            .map(Ok)
            .unwrap_or_else(|| retrieval.fetch(url, cancel))
        {
            Ok(source) => source,
            Err(reason) => {
                return Ok(ImportOutput {
                    details: None,
                    sources: vec![],
                    needs_source: Some(reason),
                })
            }
        };
        report(Progress::Source(source.clone()))?;
        let details = self.extract(&source, settings, report, cancel)?;
        Ok(ImportOutput {
            details: Some(details),
            sources: vec![source],
            needs_source: None,
        })
    }
}
pub struct ImportOutput {
    pub details: Option<Value>,
    pub sources: Vec<Source>,
    pub needs_source: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceReference {
    pub id: String,
    pub url: String,
    pub final_url: String,
    pub kind: String,
    pub captured_at: String,
}
impl From<&Source> for SourceReference {
    fn from(source: &Source) -> Self {
        Self {
            id: source.id.clone(),
            url: source.url.clone(),
            final_url: source.final_url.clone(),
            kind: source.kind.clone(),
            captured_at: source.captured_at.clone(),
        }
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestReceipt {
    pub id: String,
    pub hash: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportRun {
    pub version: u32,
    pub id: String,
    pub job_id: String,
    pub url: String,
    #[serde(deserialize_with = "deserialize_status")]
    pub status: String,
    pub created_at: String,
    pub updated_at: String,
    pub attempts: Vec<Attempt>,
    pub events: Vec<Activity>,
    pub sequence: u64,
    pub source: Option<Source>,
    pub error: Option<String>,
    pub retry_of: Option<String>,
    pub details: Option<Value>,
    pub requests: Vec<RequestReceipt>,
    #[serde(default)]
    pub duplicate_of: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobRecord {
    pub version: u32,
    pub id: String,
    pub import_id: String,
    pub attempt_id: String,
    pub url: String,
    pub imported_at: String,
    pub details: Value,
    #[serde(default)]
    pub source_id: Option<String>,
    #[serde(default)]
    pub sources: Vec<SourceReference>,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSnapshot {
    pub jobs: Vec<JobRecord>,
    pub runs: Vec<ImportRun>,
    pub warnings: Vec<String>,
}
struct Store {
    runs: BTreeMap<String, ImportRun>,
    jobs: BTreeMap<String, JobRecord>,
    warnings: Vec<String>,
}
pub struct ImportService {
    root: PathBuf,
    provider: Arc<dyn ImportProvider>,
    source: Arc<dyn SourceProvider>,
    store: Mutex<Store>,
    processing: Mutex<()>,
    cancellations: Mutex<BTreeMap<String, Arc<AtomicBool>>>,
    _owner: fs::File,
}

fn identity(id: &str) -> Result<(), String> {
    uuid::Uuid::parse_str(id)
        .map(|_| ())
        .map_err(|_| "Invalid import identity.".into())
}
fn regular_folder(path: &Path) -> Result<(), String> {
    if fs::symlink_metadata(path).is_ok_and(|metadata| !metadata.file_type().is_dir()) {
        return Err("The job import store must be a regular directory.".into());
    }
    fs::create_dir_all(path).map_err(|_| "The job import store is unavailable.".into())
}
fn write_record(path: &Path, value: &impl Serialize) -> Result<(), String> {
    if fs::symlink_metadata(path).is_ok_and(|metadata| !metadata.file_type().is_file()) {
        return Err("The job record is not a regular file.".into());
    }
    let mut file = tempfile::NamedTempFile::new_in(path.parent().ok_or("Invalid storage path.")?)
        .map_err(|_| "Job storage could not prepare a save.")?;
    serde_json::to_writer(&mut file, value).map_err(|_| "The job record could not be written.")?;
    file.flush()
        .and_then(|_| file.as_file().sync_all())
        .map_err(|_| "The job record could not be synced.")?;
    file.persist(path)
        .map_err(|_| "The job record could not be published. Check available storage.")?;
    Ok(())
}
impl ImportService {
    pub fn new(
        root: PathBuf,
        provider: Arc<dyn ImportProvider>,
        source: Arc<dyn SourceProvider>,
    ) -> Result<Self, String> {
        regular_folder(&root)?;
        regular_folder(&root.join("runs"))?;
        regular_folder(&root.join("jobs"))?;
        regular_folder(&root.join("sources"))?;
        let lock_path = root.join(".owner.lock");
        if fs::symlink_metadata(&lock_path).is_ok_and(|metadata| !metadata.file_type().is_file()) {
            return Err("The job store lock must be a regular file.".into());
        }
        let owner = fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(lock_path)
            .map_err(|_| "The job store could not establish an owner.")?;
        owner.try_lock().map_err(|_| "Another JobMutt process owns this job store. Use its window or close it before importing here.")?;
        let mut store = Store {
            runs: BTreeMap::new(),
            jobs: BTreeMap::new(),
            warnings: Vec::new(),
        };
        for kind in ["jobs", "runs"] {
            for entry in
                fs::read_dir(root.join(kind)).map_err(|_| "The job store could not be listed.")?
            {
                let entry = entry.map_err(|_| "The job store could not be listed.")?;
                if entry
                    .path()
                    .extension()
                    .and_then(|extension| extension.to_str())
                    != Some("json")
                {
                    continue;
                }
                let mut load = || -> Result<(), String> {
                    if !entry
                        .file_type()
                        .map_err(|_| "Unreadable record.")?
                        .is_file()
                    {
                        return Err("Non-file record.".into());
                    }
                    let metadata = entry.metadata().map_err(|_| "Unreadable record.")?;
                    if metadata.len() > 16 * 1024 * 1024 {
                        return Err("Oversized record.".into());
                    }
                    let bytes = fs::read(entry.path()).map_err(|_| "Unreadable record.")?;
                    if kind == "jobs" {
                        let job: JobRecord =
                            serde_json::from_slice(&bytes).map_err(|_| "Damaged job record.")?;
                        identity(&job.id)?;
                        identity(&job.import_id)?;
                        if job.version != 1
                            || entry.path() != root.join("jobs").join(format!("{}.json", job.id))
                        {
                            return Err("Unsupported job identity/version.".into());
                        }
                        validate_shape(&job.details)?;
                        posting_url(&job.url)?;
                        store.jobs.insert(job.id.clone(), job);
                    } else {
                        let run: ImportRun =
                            serde_json::from_slice(&bytes).map_err(|_| "Damaged import record.")?;
                        identity(&run.id)?;
                        identity(&run.job_id)?;
                        posting_url(&run.url)?;
                        if run.version != 1
                            || run.attempts.is_empty()
                            || entry.path() != root.join("runs").join(format!("{}.json", run.id))
                        {
                            return Err("Unsupported import identity/version.".into());
                        }
                        store.runs.insert(run.id.clone(), run);
                    }
                    Ok(())
                };
                if load().is_err() {
                    store.warnings.push(format!(
                        "A {kind} record could not be loaded. Its original file was preserved."
                    ));
                }
            }
        }
        for run in store.runs.values_mut() {
            let mut source_problem = None;
            if let Some(source) = &run.source {
                if let Err(error) = remember_source(&root, source) {
                    source_problem = Some(error);
                    store.warnings.push("A source archive could not be recovered. Healthy saved jobs remain available; its original file was preserved.".into());
                }
                if let Some(attempt) = run.attempts.last_mut() {
                    if attempt.source_id.is_none() {
                        attempt.source_id = Some(source.id.clone());
                    }
                }
            }
            let published = store.jobs.get(&run.job_id).filter(|job| {
                job.import_id == run.id
                    && Some(job.attempt_id.as_str())
                        == run.attempts.last().map(|attempt| attempt.id.as_str())
                    && run.details.as_ref() == Some(&job.details)
            });
            if published.is_some() {
                run.status = "succeeded".into();
                run.error = None;
                settle_running(run, "completed");
            } else if let Some(error) = source_problem {
                run.status = "needs_source".into();
                run.error = Some(format!(
                    "The saved source needs recovery: {error} Supply new posting text to continue."
                ));
            } else if run.status != "queued" && pending(&run.status) {
                run.status = "interrupted".into();
                run.error = Some("The app closed before this import finished. Review the saved activity and retry explicitly.".into());
                push_event(run, Progress::item("restart", "notice", "Import interrupted", "The native process stopped. The last buffered activity may be missing. No new AI request was started during recovery.", "completed"));
            }
            write_record(&root.join("runs").join(format!("{}.json", run.id)), run)?;
        }
        Ok(Self {
            root,
            provider,
            source,
            store: Mutex::new(store),
            processing: Mutex::new(()),
            cancellations: Mutex::new(BTreeMap::new()),
            _owner: owner,
        })
    }
    fn persist(&self, run: &ImportRun) -> Result<(), String> {
        write_record(
            &self.root.join("runs").join(format!("{}.json", run.id)),
            run,
        )
    }
    pub fn capabilities(&self) -> Result<Capabilities, String> {
        self.provider.capabilities()
    }
    fn settings(&self, request: &SubmitImport) -> Result<Settings, String> {
        let capabilities = self.provider.capabilities()?;
        if capabilities.status != "ready" {
            return Err(capabilities.message);
        }
        let model = capabilities.models.into_iter().find(|entry| entry.model == request.model).ok_or("The selected model is no longer available. Choose a model from the current catalog.")?;
        if !(model.supported_reasoning_efforts.is_empty() && request.effort.is_empty())
            && !model
                .supported_reasoning_efforts
                .iter()
                .any(|entry| entry.reasoning_effort == request.effort)
        {
            return Err("This thinking level is not supported by the selected model.".into());
        }
        Ok(Settings {
            model: model.model,
            model_name: model.display_name,
            effort: request.effort.clone(),
        })
    }
    pub fn snapshot(&self) -> Result<ImportSnapshot, String> {
        let store = self
            .store
            .lock()
            .map_err(|_| "Job imports are unavailable.")?;
        let mut runs: Vec<_> = store.runs.values().cloned().collect();
        for job in store.jobs.values() {
            if !store.runs.contains_key(&job.import_id) {
                runs.push(recovered_run(job));
            }
        }
        for run in &mut runs {
            run.events.clear();
            run.source = None;
            run.details = None;
        }
        Ok(ImportSnapshot {
            jobs: store.jobs.values().cloned().collect(),
            runs,
            warnings: store.warnings.clone(),
        })
    }
    pub fn read(&self, id: &str, after: u64) -> Result<ImportRun, String> {
        identity(id)?;
        let store = self
            .store
            .lock()
            .map_err(|_| "Job imports are unavailable.")?;
        let mut run = store
            .runs
            .get(id)
            .cloned()
            .or_else(|| {
                store
                    .jobs
                    .values()
                    .find(|job| job.import_id == id)
                    .map(recovered_run)
            })
            .ok_or("Import not found.")?;
        run.events.retain(|event| event.sequence > after);
        Ok(run)
    }
    pub fn read_source(&self, id: &str, source_id: &str) -> Result<Source, String> {
        let run = self.read(id, u64::MAX)?;
        if !run.attempts.iter().any(|attempt| {
            attempt.source_id.as_deref() == Some(source_id)
                || attempt.sources.iter().any(|source| source.id == source_id)
        }) {
            return Err("This source does not belong to the selected import.".into());
        }
        load_source(&self.root, source_id)
    }
    pub fn submit(&self, mut request: SubmitImport) -> Result<ImportRun, String> {
        identity(&request.id)?;
        request.url = posting_url(&request.url)?.to_string();
        let hash = request_hash(&request)?;
        {
            let mut store = self
                .store
                .lock()
                .map_err(|_| "Job imports are unavailable.")?;
            if let Some(run) = find_receipt(&store, &request.id, &hash)? {
                return Ok(run);
            }
            if let Some(run) = self.duplicate_url(&mut store, &request, &hash)? {
                return Ok(run);
            }
        }
        let settings = self.settings(&request)?;
        let source = request
            .text
            .as_deref()
            .map(|text| Source::pasted(&request.url, text))
            .transpose()?;
        if let Some(source) = &source {
            remember_source(&self.root, source)?;
        }
        let mut store = self
            .store
            .lock()
            .map_err(|_| "Job imports are unavailable.")?;
        if let Some(run) = find_receipt(&store, &request.id, &hash)? {
            return Ok(run);
        }
        if let Some(run) = self.duplicate_url(&mut store, &request, &hash)? {
            return Ok(run);
        }
        if store
            .runs
            .values()
            .filter(|run| pending(&run.status))
            .count()
            >= 11
        {
            return Err(
                "The import queue is full. Wait for an import to finish before adding another."
                    .into(),
            );
        }
        let created = now();
        let mut run = ImportRun {
            version: 1,
            id: request.id.clone(),
            job_id: uuid::Uuid::new_v4().to_string(),
            url: request.url,
            status: "queued".into(),
            created_at: created.clone(),
            updated_at: created.clone(),
            attempts: vec![Attempt {
                id: uuid::Uuid::new_v4().to_string(),
                settings,
                created_at: created,
                provider_thread_id: None,
                provider_turn_id: None,
                provider_turn_ids: vec![],
                effective_model: None,
                effective_effort: None,
                source_id: source.as_ref().map(|source| source.id.clone()),
                sources: vec![],
            }],
            events: Vec::new(),
            sequence: 0,
            source,
            error: None,
            retry_of: None,
            details: None,
            duplicate_of: None,
            requests: vec![RequestReceipt {
                id: request.id,
                hash,
            }],
        };
        push_event(
            &mut run,
            Progress::item(
                "accepted",
                "stage",
                "Import accepted",
                "The native worker owns this import. You can navigate away.",
                "completed",
            ),
        );
        self.persist(&run)?;
        store.runs.insert(run.id.clone(), run.clone());
        Ok(run)
    }
    pub fn cancel(&self, id: &str) -> Result<ImportRun, String> {
        identity(id)?;
        let mut store = self
            .store
            .lock()
            .map_err(|_| "Job imports are unavailable.")?;
        let run = store.runs.get_mut(id).ok_or("Import not found.")?;
        if pending(&run.status) || run.status == "needs_source" {
            let mut candidate = run.clone();
            candidate.status = "cancelled".into();
            candidate.error = None;
            settle_running(&mut candidate, "cancelled");
            push_event(
                &mut candidate,
                Progress::item(
                    "cancelled",
                    "stage",
                    "Import cancelled",
                    "Late results cannot publish a job after this cancellation.",
                    "completed",
                ),
            );
            self.persist(&candidate)?;
            *run = candidate;
            if let Some(cancel) = self
                .cancellations
                .lock()
                .map_err(|_| "Import cancellation is unavailable.")?
                .get(id)
            {
                cancel.store(true, Ordering::SeqCst);
            }
        }
        Ok(run.clone())
    }
    fn duplicate_url(
        &self,
        store: &mut Store,
        request: &SubmitImport,
        hash: &str,
    ) -> Result<Option<ImportRun>, String> {
        let Some(old) = store
            .runs
            .values()
            .find(|run| normalized_posting_url(&run.url) == normalized_posting_url(&request.url))
        else {
            return Ok(None);
        };
        let mut run = old.clone();
        if run.requests.len() >= 1024 {
            return Err("This import reached its submission receipt limit. Open the existing job from My jobs.".into());
        }
        run.requests.push(RequestReceipt {
            id: request.id.clone(),
            hash: hash.into(),
        });
        self.persist(&run)?;
        store.runs.insert(run.id.clone(), run.clone());
        Ok(Some(run))
    }
    pub fn retry(&self, id: &str, mut request: SubmitImport) -> Result<ImportRun, String> {
        identity(id)?;
        identity(&request.id)?;
        request.url = posting_url(&request.url)?.to_string();
        let hash = request_hash(&request)?;
        {
            let store = self
                .store
                .lock()
                .map_err(|_| "Job imports are unavailable.")?;
            if let Some(run) = find_receipt(&store, &request.id, &hash)? {
                if run.id != id {
                    return Err("This retry operation belongs to another import.".into());
                }
                return Ok(run);
            }
        }
        let settings = self.settings(&request)?;
        let source = request
            .text
            .as_deref()
            .map(|text| Source::pasted(&request.url, text))
            .transpose()?;
        if let Some(source) = &source {
            remember_source(&self.root, source)?;
        }
        let mut store = self
            .store
            .lock()
            .map_err(|_| "Job imports are unavailable.")?;
        if let Some(run) = find_receipt(&store, &request.id, &hash)? {
            if run.id != id {
                return Err("This retry operation belongs to another import.".into());
            }
            return Ok(run);
        }
        let old = store.runs.get(id).ok_or("Import not found.")?;
        if !["failed", "interrupted", "cancelled", "needs_source"].contains(&old.status.as_str()) {
            return Err("This import cannot be retried in its current state.".into());
        }
        if old.url != request.url {
            return Err("Use a new import for a different posting URL.".into());
        }
        if old.attempts.len() >= 30 {
            return Err("This import reached its thirty-attempt history limit.".into());
        }
        if store
            .runs
            .values()
            .filter(|run| pending(&run.status))
            .count()
            >= 11
        {
            return Err("The import queue is full.".into());
        }
        let mut run = old.clone();
        run.retry_of = run.attempts.last().map(|attempt| attempt.id.clone());
        if source.is_some() {
            run.source = source;
        } else if run
            .source
            .as_ref()
            .is_some_and(|source| source.kind != "paste")
        {
            run.source = None;
        }
        run.attempts.push(Attempt {
            id: uuid::Uuid::new_v4().to_string(),
            settings,
            created_at: now(),
            provider_thread_id: None,
            provider_turn_id: None,
            provider_turn_ids: vec![],
            effective_model: None,
            effective_effort: None,
            source_id: run.source.as_ref().map(|source| source.id.clone()),
            sources: vec![],
        });
        run.requests.push(RequestReceipt {
            id: request.id,
            hash,
        });
        run.status = "queued".into();
        run.error = None;
        run.details = None;
        push_event(&mut run, Progress::item("retry", "stage", "Retry accepted", "A new explicit attempt was recorded. Previously captured evidence is reused when available.", "completed"));
        self.persist(&run)?;
        store.runs.insert(id.into(), run.clone());
        Ok(run)
    }
    fn report(&self, id: &str, attempt_id: &str, progress: Progress) -> Result<(), String> {
        let mut store = self
            .store
            .lock()
            .map_err(|_| "Job imports are unavailable.")?;
        let run = store.runs.get_mut(id).ok_or("Import not found.")?;
        if run.status == "cancelled"
            || run.attempts.last().map(|attempt| attempt.id.as_str()) != Some(attempt_id)
        {
            return Err("This import attempt is no longer active.".into());
        }
        let mut candidate = run.clone();
        match progress {
            Progress::Source(source) => {
                remember_source(&self.root, &source)?;
                let attempt = candidate.attempts.last_mut().unwrap();
                if !attempt.sources.iter().any(|entry| entry.id == source.id) {
                    attempt.sources.push(SourceReference::from(&source));
                }
                if attempt.source_id.is_none() {
                    attempt.source_id = Some(source.id.clone());
                }
                if candidate.source.is_none() {
                    candidate.source = Some(source);
                }
            }
            Progress::Settings { model, effort } => {
                let attempt = candidate.attempts.last_mut().unwrap();
                if model.is_some() {
                    attempt.effective_model = model.clone();
                }
                attempt.effective_effort = effort.clone();
                push_event(
                    &mut candidate,
                    Progress::item(
                        "effective-settings",
                        "notice",
                        "Codex reported settings",
                        &format!(
                            "Model: {} · thinking: {}",
                            model.as_deref().unwrap_or("not reported"),
                            effort.as_deref().unwrap_or("runtime default")
                        ),
                        "completed",
                    ),
                );
            }
            Progress::Provider { thread_id, turn_id } => {
                let attempt = candidate.attempts.last_mut().unwrap();
                attempt.provider_thread_id = Some(thread_id);
                if !attempt.provider_turn_ids.contains(&turn_id) {
                    attempt.provider_turn_ids.push(turn_id.clone());
                }
                attempt.provider_turn_id = Some(turn_id);
            }
            update => push_event(&mut candidate, update),
        }
        self.persist(&candidate)?;
        *run = candidate;
        Ok(())
    }
    fn transition(
        &self,
        id: &str,
        attempt_id: &str,
        status: &str,
        error: Option<String>,
        source: Option<Source>,
    ) -> Result<bool, String> {
        let mut store = self
            .store
            .lock()
            .map_err(|_| "Job imports are unavailable.")?;
        let run = store.runs.get_mut(id).ok_or("Import not found.")?;
        if ["cancelled", "succeeded"].contains(&run.status.as_str())
            || run.attempts.last().map(|attempt| attempt.id.as_str()) != Some(attempt_id)
        {
            return Ok(false);
        }
        let mut candidate = run.clone();
        settle_running(
            &mut candidate,
            if error.is_some() {
                "failed"
            } else {
                "completed"
            },
        );
        candidate.status = status.into();
        candidate.error = error.clone();
        if let Some(source) = source {
            remember_source(&self.root, &source)?;
            candidate.attempts.last_mut().unwrap().source_id = Some(source.id.clone());
            candidate.source = Some(source);
        }
        push_event(
            &mut candidate,
            Progress::item(
                status,
                if error.is_some() { "error" } else { "stage" },
                stage_label(status),
                error.as_deref().unwrap_or(""),
                if pending(status) {
                    "running"
                } else {
                    "completed"
                },
            ),
        );
        self.persist(&candidate)?;
        *run = candidate;
        Ok(true)
    }
    pub fn process_next(&self) -> Result<bool, String> {
        let _worker = self
            .processing
            .lock()
            .map_err(|_| "Import worker is unavailable.")?;
        let (id, attempt) = {
            let store = self
                .store
                .lock()
                .map_err(|_| "Job imports are unavailable.")?;
            let Some(run) = store
                .runs
                .values()
                .filter(|run| run.status == "queued")
                .min_by_key(|run| run.attempts.last().map(|attempt| &attempt.created_at))
            else {
                return Ok(false);
            };
            (run.id.clone(), run.attempts.last().unwrap().clone())
        };
        let cancel = Arc::new(AtomicBool::new(false));
        self.cancellations
            .lock()
            .map_err(|_| "Import cancellation is unavailable.")?
            .insert(id.clone(), cancel.clone());
        let outcome = self.process_attempt(&id, &attempt, &cancel);
        self.cancellations
            .lock()
            .map_err(|_| "Import cancellation is unavailable.")?
            .remove(&id);
        if let Err(error) = outcome {
            if let Err(storage_error) =
                self.transition(&id, &attempt.id, "failed", Some(error), None)
            {
                let mut store = self
                    .store
                    .lock()
                    .map_err(|_| "Job imports are unavailable.")?;
                if let Some(run) = store.runs.get_mut(&id) {
                    if run.status != "succeeded" && run.status != "cancelled" {
                        run.status = "failed".into();
                        run.error = Some(storage_error.clone());
                    }
                }
                let warning = "Import state could not be persisted. Restore storage before retrying; interrupted work will be recovered on restart.".to_owned();
                if !store.warnings.contains(&warning) {
                    store.warnings.push(warning);
                }
                return Err(storage_error);
            }
        }
        Ok(true)
    }
    fn process_attempt(
        &self,
        id: &str,
        attempt: &Attempt,
        cancel: &AtomicBool,
    ) -> Result<(), String> {
        let run = self.read(id, 0)?;
        if !self.transition(id, &attempt.id, "extracting", None, None)? {
            return Ok(());
        }
        let output = self.provider.import(
            &run.url,
            run.source.as_ref().filter(|source| source.kind == "paste"),
            &attempt.settings,
            self.source.as_ref(),
            &|update| self.report(id, &attempt.id, update),
            cancel,
        )?;
        if cancel.load(Ordering::SeqCst) {
            return Ok(());
        }
        if let Some(reason) = output.needs_source {
            self.transition(id, &attempt.id, "needs_source", Some(reason), None)?;
            return Ok(());
        }
        let mut result = output
            .details
            .ok_or("The import agent returned no job details.")?;
        let sources = output.sources;
        let primary_id = result["requirementAnalysis"]["review"]["sourceIds"][0].as_str();
        let source = primary_id
            .and_then(|id| sources.iter().find(|source| source.id == id))
            .or_else(|| sources.first())
            .ok_or("The import agent did not capture any source evidence.")?
            .clone();
        if let Some(warnings) = result["warnings"].as_array_mut() {
            for capture in &sources {
                for warning in &capture.warnings {
                    let warning = json!(warning);
                    if !warnings.contains(&warning) {
                        warnings.push(warning);
                    }
                }
            }
        }
        if !self.transition(id, &attempt.id, "validating", None, None)? {
            return Ok(());
        }
        validate_details_sources(&result, &sources)?;
        self.report(
            id,
            &attempt.id,
            Progress::item(
                "requirements",
                "stage",
                "Job sources checked",
                &format!(
                    "{} requirement points checked against {} archived sources.",
                    result["requirementAnalysis"]["items"]
                        .as_array()
                        .unwrap()
                        .len(),
                    sources.len()
                ),
                "completed",
            ),
        )?;
        if self.finish_duplicate(id, &attempt.id, &source, Some(&result))? {
            return Ok(());
        }
        // Cancellation and publication share this lock. The persisted prepared result closes the save/ack gap.
        let mut store = self
            .store
            .lock()
            .map_err(|_| "Job imports are unavailable.")?;
        let run = store.runs.get_mut(id).ok_or("Import not found.")?;
        if cancel.load(Ordering::SeqCst)
            || run.status == "cancelled"
            || run.attempts.last().map(|value| value.id.as_str()) != Some(&attempt.id)
        {
            return Ok(());
        }
        let mut candidate = run.clone();
        settle_running(&mut candidate, "completed");
        candidate.source = Some(source.clone());
        candidate.attempts.last_mut().unwrap().source_id = Some(source.id.clone());
        candidate.details = Some(result.clone());
        candidate.status = "saving".into();
        push_event(
            &mut candidate,
            Progress::item(
                "saving",
                "stage",
                "Saving job",
                "The extraction passed schema and source-reference checks.",
                "running",
            ),
        );
        self.persist(&candidate)?;
        *run = candidate;
        let job = JobRecord {
            version: 1,
            id: run.job_id.clone(),
            import_id: run.id.clone(),
            attempt_id: attempt.id.clone(),
            url: run.url.clone(),
            imported_at: now(),
            details: result,
            source_id: Some(source.id.clone()),
            sources: sources.iter().map(SourceReference::from).collect(),
        };
        let path = self.root.join("jobs").join(format!("{}.json", job.id));
        if path.exists() {
            let previous: JobRecord = serde_json::from_slice(
                &fs::read(&path).map_err(|_| "The existing job could not be read.")?,
            )
            .map_err(|_| "The existing job was damaged and has been preserved.")?;
            if previous.import_id != job.import_id
                || previous.attempt_id != job.attempt_id
                || previous.details != job.details
            {
                return Err("This job identity already belongs to a different publication.".into());
            }
        } else {
            write_record(&path, &job)?;
        }
        run.status = "succeeded".into();
        run.error = None;
        push_event(
            run,
            Progress::item(
                "saving",
                "stage",
                "Job saved",
                "Validated details were saved on this device.",
                "completed",
            ),
        );
        let committed = run.clone();
        store.jobs.insert(job.id.clone(), job);
        self.persist(&committed)?;
        Ok(())
    }
    fn finish_duplicate(
        &self,
        id: &str,
        attempt_id: &str,
        source: &Source,
        details: Option<&Value>,
    ) -> Result<bool, String> {
        let mut store = self
            .store
            .lock()
            .map_err(|_| "Job imports are unavailable.")?;
        let duplicate = store
            .jobs
            .values()
            .find(|job| {
                if job.import_id == id {
                    return false;
                }
                let previous = job
                    .source_id
                    .as_deref()
                    .and_then(|source_id| load_source(&self.root, source_id).ok());
                same_posting(source, details, job, previous.as_ref())
            })
            .cloned();
        let Some(job) = duplicate else {
            return Ok(false);
        };
        let run = store.runs.get_mut(id).ok_or("Import not found.")?;
        if run.status == "cancelled"
            || run.attempts.last().map(|attempt| attempt.id.as_str()) != Some(attempt_id)
        {
            return Ok(true);
        }
        let mut candidate = run.clone();
        settle_running(&mut candidate, "completed");
        candidate.status = "succeeded".into();
        candidate.duplicate_of = Some(job.import_id.clone());
        candidate.job_id = job.id;
        candidate.details = None;
        push_event(&mut candidate,Progress::item("duplicate","notice","Posting already saved","The canonical posting or employer requisition matches an existing Job. No second Job was published.","completed"));
        self.persist(&candidate)?;
        *run = candidate;
        Ok(true)
    }
}
fn normalized_posting_url(url: &str) -> String {
    let Ok(mut url) = posting_url(url) else {
        return url.into();
    };
    let pairs = url
        .query_pairs()
        .filter(|(key, _)| {
            !key.starts_with("utm_") && !["gclid", "fbclid", "msclkid"].contains(&key.as_ref())
        })
        .map(|(key, value)| (key.into_owned(), value.into_owned()))
        .collect::<Vec<_>>();
    url.set_query(None);
    if !pairs.is_empty() {
        url.query_pairs_mut().extend_pairs(pairs);
    }
    url.to_string()
}
fn details_identity(details: &Value) -> Option<crate::job_source::PostingIdentity> {
    let fact = details["facts"].as_array()?.iter().find(|fact| {
        fact["kind"] == "stated"
            && fact["label"].as_str().is_some_and(|label| {
                let label = label.to_lowercase();
                label.contains("requisition")
                    || label.contains("job id")
                    || label.contains("posting id")
                    || label.contains("reference number")
            })
    })?;
    Some(crate::job_source::PostingIdentity {
        company: details["company"]["value"].as_str()?.into(),
        identifier: fact["value"].as_str()?.into(),
    })
}
fn same_posting(
    source: &Source,
    details: Option<&Value>,
    job: &JobRecord,
    previous: Option<&Source>,
) -> bool {
    let identity = source
        .posting_identity
        .clone()
        .or_else(|| details.and_then(details_identity));
    let old_identity = previous
        .and_then(|source| source.posting_identity.clone())
        .or_else(|| details_identity(&job.details));
    let publisher = |url: &str| {
        posting_url(url)
            .ok()
            .and_then(|url| url.host_str().map(str::to_owned))
            .map(|host| {
                if ["boards.greenhouse.io", "job-boards.greenhouse.io"].contains(&host.as_str()) {
                    "greenhouse.io".into()
                } else {
                    host
                }
            })
    };
    if let (Some(a), Some(b)) = (&identity, &old_identity) {
        if normalized(&a.company).to_lowercase() == normalized(&b.company).to_lowercase()
            && a.identifier.trim() == b.identifier.trim()
            && publisher(&source.final_url)
                == publisher(
                    previous
                        .map(|value| value.final_url.as_str())
                        .unwrap_or(&job.url),
                )
        {
            return true;
        }
        if a.identifier.trim() != b.identifier.trim() {
            return false;
        }
    }
    let urls = [
        Some(source.url.as_str()),
        Some(source.final_url.as_str()),
        source.canonical_url.as_deref(),
    ];
    let old_urls = [
        Some(job.url.as_str()),
        previous.map(|value| value.final_url.as_str()),
        previous.and_then(|value| value.canonical_url.as_deref()),
    ];
    let aliases = urls.into_iter().flatten().any(|url| {
        old_urls
            .into_iter()
            .flatten()
            .any(|old| normalized_posting_url(url) == normalized_posting_url(old))
    });
    aliases
        && details.is_some_and(|details| {
            ["title", "company"].iter().all(|field| {
                details[*field]["value"]
                    .as_str()
                    .zip(job.details[*field]["value"].as_str())
                    .is_some_and(|(a, b)| normalized(a).eq_ignore_ascii_case(&normalized(b)))
            })
        })
}
fn source_path(root: &Path, id: &str) -> Result<PathBuf, String> {
    let hash = id
        .strip_prefix("sha256:")
        .ok_or("Invalid source identity.")?;
    if hash.len() != 64 || !hash.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err("Invalid source identity.".into());
    }
    Ok(root.join("sources").join(format!("{hash}.json")))
}
fn load_source(root: &Path, id: &str) -> Result<Source, String> {
    let path = source_path(root, id)?;
    let metadata = fs::symlink_metadata(&path).map_err(|_| "This saved source is unavailable.")?;
    if !metadata.file_type().is_file() || metadata.len() > 4 * 1024 * 1024 {
        return Err("This source record is invalid. Its file was preserved.".into());
    }
    let source: Source =
        serde_json::from_slice(&fs::read(path).map_err(|_| "The saved source could not be read.")?)
            .map_err(|_| "The saved source is damaged.")?;
    if source.id != id || !source.valid_identity() {
        return Err("The saved source does not match its content identity.".into());
    }
    Ok(source)
}
fn remember_source(root: &Path, source: &Source) -> Result<(), String> {
    if !source.valid_identity() {
        return Err("The captured source has an invalid content identity.".into());
    }
    let path = source_path(root, &source.id)?;
    if path.exists() {
        load_source(root, &source.id).map(|_| ())
    } else {
        write_record(&path, source)
    }
}
fn recovered_run(job: &JobRecord) -> ImportRun {
    ImportRun { version: 1, id: job.import_id.clone(), job_id: job.id.clone(), url: job.url.clone(), status: "succeeded".into(), created_at: job.imported_at.clone(), updated_at: job.imported_at.clone(), attempts: vec![Attempt { id: job.attempt_id.clone(), settings: Settings { model: "unknown".into(), model_name: "Original settings unavailable".into(), effort: "".into() }, created_at: job.imported_at.clone(), provider_thread_id: None, provider_turn_id: None, provider_turn_ids: vec![], effective_model: None, effective_effort: None, source_id: job.source_id.clone(), sources: job.sources.clone() }], events: vec![Activity { id: "history-unavailable".into(), kind: "notice".into(), title: "Import history unavailable".into(), text: "The saved Job is readable. Its original import record is missing or damaged and was preserved for recovery.".into(), status: "completed".into(), sequence: 1, created_at: job.imported_at.clone() }], sequence: 1, source: None, error: None, retry_of: None, details: Some(job.details.clone()), duplicate_of: None, requests: vec![] }
}
fn request_hash(request: &SubmitImport) -> Result<String, String> {
    Ok(format!("{:x}", Sha256::digest(serde_json::to_vec(&json!({"url":request.url,"model":request.model,"effort":request.effort,"text":request.text,"schema":3,"prompt":3})).map_err(|_| "Invalid import request.")?)))
}
fn find_receipt(store: &Store, id: &str, hash: &str) -> Result<Option<ImportRun>, String> {
    for run in store.runs.values() {
        if let Some(receipt) = run.requests.iter().find(|receipt| receipt.id == id) {
            if receipt.hash != hash {
                return Err(
                    "This operation identity belongs to a different import request.".into(),
                );
            }
            return Ok(Some(run.clone()));
        }
    }
    Ok(None)
}
fn stage_label(status: &str) -> &str {
    match status {
        "fetching" => "Fetching posting",
        "extracting" => "Researching and extracting job",
        "validating" => "Checking job details and sources",
        "needs_source" => "Needs posting text",
        "failed" => "Import failed",
        other => other,
    }
}
fn settle_running(run: &mut ImportRun, status: &str) {
    if run.events.iter().any(|event| event.status == "running") {
        run.sequence += 1;
        for event in &mut run.events {
            if event.status == "running" {
                event.status = status.into();
                event.sequence = run.sequence;
            }
        }
    }
}
fn push_event(run: &mut ImportRun, update: Progress) {
    let Progress::Item {
        id,
        kind,
        title,
        text,
        status,
    } = update
    else {
        return;
    };
    run.sequence += 1;
    run.updated_at = now();
    let attempt = run
        .attempts
        .last()
        .map(|attempt| attempt.id.as_str())
        .unwrap_or("system");
    let id = format!("{attempt}:{id}");
    let truncated = text.chars().count() > 24_000;
    let mut text: String = text.chars().take(24_000).collect();
    if truncated {
        text.push_str("\n[Activity text truncated at 24,000 characters.]");
    }
    if let Some(event) = run.events.iter_mut().find(|event| event.id == id) {
        event.text = text;
        event.status = status;
        event.title = title;
        event.sequence = run.sequence;
    } else {
        run.events.push(Activity {
            id,
            kind,
            title,
            text,
            status,
            sequence: run.sequence,
            created_at: run.updated_at.clone(),
        });
    }
    if run.events.len() > 240
        || run
            .events
            .iter()
            .map(|event| event.text.len())
            .sum::<usize>()
            > 2 * 1024 * 1024
    {
        while run.events.len() > 180
            || run
                .events
                .iter()
                .map(|event| event.text.len())
                .sum::<usize>()
                > 1536 * 1024
        {
            run.events.remove(0);
        }
        run.events.insert(0, Activity { id: format!("retention:{}",run.sequence), kind: "notice".into(), title: "Earlier activity omitted".into(), text: "The bounded activity history omitted older details. Saved job facts, sources, and attempt receipts are retained.".into(), status: "completed".into(), sequence: run.sequence, created_at: run.updated_at.clone() });
    }
}
fn validate_shape(result: &Value) -> Result<(), String> {
    let schema: Value = serde_json::from_str(include_str!("job-details-schema.json"))
        .map_err(|_| "The extraction contract is unavailable.")?;
    let validator =
        jsonschema::validator_for(&schema).map_err(|_| "The extraction contract is invalid.")?;
    if !validator.is_valid(result) {
        return Err(
            "Codex returned incomplete or invalid job details. No job was published.".into(),
        );
    }
    Ok(())
}
fn normalized(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}
pub fn validate_details(result: &Value, source: &Source) -> Result<(), String> {
    validate_details_sources(result, std::slice::from_ref(source))
}
pub fn validate_details_sources(result: &Value, sources: &[Source]) -> Result<(), String> {
    let schema: Value = serde_json::from_str(include_str!("job-extraction-schema.json"))
        .map_err(|_| "The extraction contract is unavailable.")?;
    if let Err(error) = jsonschema::validate(&schema, result) {
        return Err(format!(
            "Invalid job record at {}: {}",
            error.instance_path(),
            error
        ));
    }
    crate::job_requirements::validate_agent_analysis(result, sources)?;
    if result["title"]["value"]
        .as_str()
        .is_none_or(|text| text.trim().is_empty())
        || result["company"]["value"]
            .as_str()
            .is_none_or(|text| text.trim().is_empty())
    {
        return Err("The source did not support an identifiable role and company. Supply the full posting before retrying.".into());
    }
    fn check(value: &Value, sources: &[Source], path: &str) -> Result<(), String> {
        if let Some(object) = value.as_object() {
            if let Some(references) = object.get("evidence").and_then(Value::as_array) {
                let populated = object.get("value").is_some_and(|value| !value.is_null());
                if populated && references.is_empty() {
                    return Err(format!(
                        "At {path}: a populated fact needs supporting source evidence."
                    ));
                }
                for (index, reference) in references.iter().enumerate() {
                    let quote = reference["quote"].as_str().unwrap_or("");
                    let source = sources.iter().find(|source| reference["sourceId"] == source.id)
                        .ok_or_else(|| format!("At {path}/evidence/{index}/sourceId: the cited source was not captured by this import."))?;
                    if quote.trim().is_empty()
                        || !normalized(&source.text).contains(&normalized(quote))
                    {
                        return Err(format!("At {path}/evidence/{index}/quote: {:?} does not occur in the cited capture. Read the source and copy its exact wording.", quote.chars().take(160).collect::<String>()));
                    }
                }
                if object.get("kind").and_then(Value::as_str) == Some("stated") {
                    if let Some(text) = object.get("value").and_then(Value::as_str) {
                        let quoted = references
                            .iter()
                            .filter_map(|reference| reference["quote"].as_str())
                            .map(normalized)
                            .collect::<Vec<_>>()
                            .join(" ")
                            .to_lowercase();
                        if text.trim().is_empty()
                            || !quoted.contains(&normalized(text).to_lowercase())
                        {
                            return Err(format!("At {path}/value: {:?} is marked stated but is absent from its cited quotes. Keep exact source wording, or use kind summary for an evidence-backed paraphrase.", text.chars().take(160).collect::<String>()));
                        }
                    }
                }
            }
            for (key, child) in object {
                check(child, sources, &format!("{path}/{key}"))?;
            }
        } else if let Some(items) = value.as_array() {
            for (index, item) in items.iter().enumerate() {
                check(item, sources, &format!("{path}/{index}"))?;
            }
        }
        Ok(())
    }
    check(result, sources, "")?;
    for compensation in result["compensation"].as_array().unwrap() {
        let quoted = evidence_text(compensation);
        if !quoted.contains(&normalized(compensation["raw"].as_str().unwrap_or("")).to_lowercase())
        {
            return Err("The compensation wording was not present in its cited evidence.".into());
        }
        let numbers = regex::Regex::new(r"\d[\d,]*(?:\.\d+)?")
            .unwrap()
            .find_iter(&quoted)
            .map(|matched| decimal_key(matched.as_str()))
            .collect::<Vec<_>>();
        for field in ["amount", "min", "max"] {
            if let Some(number) = compensation[field].as_str() {
                if !numbers.contains(&decimal_key(number)) {
                    return Err(
                        "A compensation amount was not supported by its cited evidence.".into(),
                    );
                }
                if number
                    .parse::<f64>()
                    .ok()
                    .is_none_or(|value| !value.is_finite() || value < 0.0)
                {
                    return Err("An extracted compensation amount was invalid.".into());
                }
            }
        }
        if let Some(currency) = compensation["currency"].as_str() {
            let code = currency.to_lowercase();
            let aliases: &[&str] = match currency.to_uppercase().as_str() {
                "USD" => &["us dollar", "u.s. dollar", "united states dollar"],
                "CAD" => &["canadian dollar"],
                "AUD" => &["australian dollar"],
                "NZD" => &["new zealand dollar"],
                "EUR" => &["euro", "€"],
                "GBP" => &["british pound", "pound sterling"],
                "JPY" => &["japanese yen"],
                "INR" => &["indian rupee"],
                "CHF" => &["swiss franc"],
                _ => &[],
            };
            if !quoted
                .split(|ch: char| !ch.is_alphanumeric())
                .any(|token| token == code)
                && !aliases.iter().any(|alias| quoted.contains(alias))
            {
                return Err(
                    "The compensation currency was not supported by its cited evidence.".into(),
                );
            }
        }
        if let Some(period) = compensation["period"].as_str() {
            let period = period.to_lowercase();
            let aliases: &[&str] = match period.as_str() {
                "year" | "yearly" | "annual" | "annually" => &["year", "annual", "annum"],
                "month" | "monthly" => &["month"],
                "week" | "weekly" => &["week"],
                "day" | "daily" => &["day", "daily"],
                "hour" | "hourly" | "hr" => &["hour", "/hr", "per hr"],
                _ => &[],
            };
            if !quoted.contains(&period) && !aliases.iter().any(|alias| quoted.contains(alias)) {
                return Err(
                    "The compensation time period was not supported by its cited evidence.".into(),
                );
            }
        }
        if let (Some(min), Some(max)) = (compensation["min"].as_str(), compensation["max"].as_str())
        {
            if min.parse::<f64>().unwrap() > max.parse::<f64>().unwrap() {
                return Err("An extracted salary range was reversed.".into());
            }
        }
    }
    let posted = &result["postedDate"];
    let source = sources
        .iter()
        .find(|source| posted["evidence"][0]["sourceId"] == source.id)
        .or_else(|| sources.first())
        .ok_or("The job has no captured sources.")?;
    if !posted.is_null() {
        let raw = posted["raw"].as_str().unwrap();
        if raw.trim().is_empty() {
            return Err("A posted date must retain actual source wording or be unknown.".into());
        }
        if !evidence_text(posted).contains(&normalized(raw).to_lowercase()) {
            return Err("The posted date wording was not present in its cited evidence.".into());
        }
        if let Some(value) = posted["normalized"].as_str() {
            if raw != value {
                let parsed = ["%Y-%m-%d", "%B %d, %Y", "%b %d, %Y", "%d %B %Y", "%d %b %Y"]
                    .iter()
                    .find_map(|format| chrono::NaiveDate::parse_from_str(raw, format).ok());
                let relative = regex::Regex::new(r"(?i)^(\d+)\s+days?\s+ago$").unwrap();
                let days = match raw.to_lowercase().as_str() {
                    "today" => Some(0),
                    "yesterday" => Some(1),
                    _ => relative
                        .captures(raw)
                        .and_then(|captures| captures[1].parse::<u64>().ok()),
                };
                let relative_date = if posted["derived"] == true
                    && posted["anchor"] == source.captured_at
                    && posted["precision"] == "relative"
                {
                    days.and_then(|days| {
                        chrono::DateTime::parse_from_rfc3339(&source.captured_at)
                            .ok()?
                            .date_naive()
                            .checked_sub_days(chrono::Days::new(days))
                    })
                } else {
                    None
                };
                let same_date = parsed
                    .or(relative_date)
                    .is_some_and(|date| date.to_string() == value);
                let same_instant = chrono::DateTime::parse_from_rfc3339(raw)
                    .ok()
                    .zip(chrono::DateTime::parse_from_rfc3339(value).ok())
                    .is_some_and(|(a, b)| a == b);
                if !same_date && !same_instant {
                    return Err("The normalized posted date could not be verified against its source wording and capture time.".into());
                }
            }
        }
    }
    Ok(())
}
fn evidence_text(value: &Value) -> String {
    value["evidence"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|reference| reference["quote"].as_str())
        .map(normalized)
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}
fn decimal_key(value: &str) -> String {
    let cleaned = value.replace(',', "");
    let (whole, fraction) = cleaned.split_once('.').unwrap_or((&cleaned, ""));
    format!(
        "{}.{}",
        whole.trim_start_matches('0'),
        fraction.trim_end_matches('0')
    )
}
