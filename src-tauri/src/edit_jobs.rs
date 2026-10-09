use crate::{
    codex::{GenerateRequest, Generator},
    edit_targets::{replacement_schema, validate_data, EditTarget},
    resumes::{ResumeRecord, ResumeRepository},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fs,
    io::Write,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SubmitEdit {
    pub id: String,
    pub previous: ResumeRecord,
    pub target: EditTarget,
    pub instruction: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditJob {
    #[serde(default = "job_version")]
    pub version: u32,
    #[serde(default)]
    pub sequence: u64,
    pub id: String,
    pub resume_id: String,
    pub target: EditTarget,
    pub instruction: String,
    pub status: String,
    pub created_at: String,
    pub updated_at: String,
    pub error: Option<String>,
    pub previous: ResumeRecord,
    pub result: Option<ResumeRecord>,
    pub undone: bool,
    #[serde(default)]
    pub retry_of: Option<String>,
    #[serde(default)]
    pub provider_thread_id: Option<String>,
    #[serde(default)]
    pub provider_turn_id: Option<String>,
}
fn job_version() -> u32 {
    1
}

fn timestamp() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}
fn pending(status: &str) -> bool {
    ["queued", "running", "validating", "saving"].contains(&status)
}

pub struct EditJobService {
    root: PathBuf,
    resumes: Arc<ResumeRepository>,
    generator: Arc<dyn Generator>,
    jobs: Mutex<BTreeMap<String, EditJob>>,
    processing: Mutex<()>,
    cancellations: Mutex<BTreeMap<String, Arc<AtomicBool>>>,
}

impl EditJobService {
    pub fn new(
        root: PathBuf,
        resumes: Arc<ResumeRepository>,
        generator: Arc<dyn Generator>,
    ) -> Result<Self, String> {
        if let Ok(metadata) = fs::symlink_metadata(&root) {
            if !metadata.file_type().is_dir() {
                return Err("The edit-job folder must be a regular directory.".into());
            }
        }
        fs::create_dir_all(&root).map_err(|_| "The edit-job folder is unavailable.")?;
        let service = Self {
            root,
            resumes,
            generator,
            jobs: Mutex::new(BTreeMap::new()),
            processing: Mutex::new(()),
            cancellations: Mutex::new(BTreeMap::new()),
        };
        let mut jobs = service
            .jobs
            .lock()
            .map_err(|_| "Edit jobs are unavailable.")?;
        for entry in fs::read_dir(&service.root).map_err(|_| "Edit jobs could not be read.")? {
            let entry = entry.map_err(|_| "An edit job could not be read.")?;
            if entry.path().extension().and_then(|v| v.to_str()) != Some("json") {
                continue;
            }
            if !entry
                .file_type()
                .map_err(|_| "An edit job is unavailable.")?
                .is_file()
            {
                return Err("An edit-job record is not a regular file.".into());
            }
            let mut job: EditJob = serde_json::from_slice(
                &fs::read(entry.path()).map_err(|_| "An edit job could not be read.")?,
            )
            .map_err(|_| "An edit-job record is damaged. Its file has been preserved.")?;
            if job.version != job_version()
                || entry.path() != service.path(&job.id)?
                || job.resume_id != job.previous.id
            {
                return Err("An edit job has an invalid identity or unsupported version.".into());
            }
            if job.status == "undoing" {
                if service.resumes.open(&job.resume_id).ok().as_ref() == job.result.as_ref() {
                    job.undone = true;
                    job.status = "succeeded".into();
                } else {
                    job.status = "interrupted".into();
                    job.error =
                        Some("Undo was interrupted. Reopen the resume before continuing.".into());
                }
                service.persist(&job)?;
            } else if job.status != "queued" && pending(&job.status) {
                if job.status == "saving"
                    && job.result.is_some()
                    && service.resumes.open(&job.resume_id).ok().as_ref() == job.result.as_ref()
                {
                    job.status = "succeeded".into();
                    job.error = None;
                } else {
                    job.status = "interrupted".into();
                    job.error = Some(
                        "The app closed before this change finished. You can retry it.".into(),
                    );
                }
                job.updated_at = timestamp();
                service.persist(&job)?;
            }
            jobs.insert(job.id.clone(), job);
        }
        drop(jobs);
        Ok(service)
    }

    fn path(&self, id: &str) -> Result<PathBuf, String> {
        uuid::Uuid::parse_str(id).map_err(|_| "Invalid edit-job identity.")?;
        Ok(self.root.join(format!("{id}.json")))
    }
    fn persist(&self, job: &EditJob) -> Result<(), String> {
        let destination = self.path(&job.id)?;
        if let Ok(metadata) = fs::symlink_metadata(&destination) {
            if !metadata.file_type().is_file() {
                return Err("The edit-job record must be a regular file.".into());
            }
        }
        let mut file = tempfile::NamedTempFile::new_in(&self.root)
            .map_err(|_| "The edit job could not be saved.")?;
        file.write_all(&serde_json::to_vec_pretty(job).map_err(|_| "Invalid edit job.")?)
            .and_then(|_| file.as_file().sync_all())
            .map_err(|_| "The edit job could not be saved.")?;
        file.persist(destination)
            .map_err(|_| "The edit job could not be published.")?;
        Ok(())
    }

    pub fn list(&self) -> Result<Vec<EditJob>, String> {
        let mut jobs: Vec<_> = self
            .jobs
            .lock()
            .map_err(|_| "Edit jobs are unavailable.")?
            .values()
            .cloned()
            .collect();
        jobs.sort_by(|a, b| {
            a.sequence
                .cmp(&b.sequence)
                .then(a.created_at.cmp(&b.created_at))
        });
        Ok(jobs)
    }
    pub fn submit(&self, request: SubmitEdit) -> Result<EditJob, String> {
        self.submit_attempt(request, None)
    }
    fn submit_attempt(
        &self,
        request: SubmitEdit,
        retry_of: Option<String>,
    ) -> Result<EditJob, String> {
        self.path(&request.id)?;
        let instruction = request.instruction.trim();
        if instruction.is_empty() || instruction.chars().count() > 8000 {
            return Err("Describe the change in 1 to 8000 characters.".into());
        }
        let mut jobs = self.jobs.lock().map_err(|_| "Edit jobs are unavailable.")?;
        if let Some(existing) = jobs.get(&request.id) {
            if existing.previous == request.previous
                && existing.target == request.target
                && existing.instruction == instruction
                && existing.retry_of == retry_of
            {
                return Ok(existing.clone());
            }
            return Err("This operation identity belongs to a different change.".into());
        }
        if self.resumes.open(&request.previous.id)? != request.previous {
            return Err("This resume changed. Reopen it before requesting a change.".into());
        }
        validate_data(&request.previous.data)?;
        request.target.content(&request.previous.data)?;
        let now = timestamp();
        let job = EditJob {
            version: job_version(),
            sequence: jobs
                .values()
                .map(|job| job.sequence)
                .max()
                .unwrap_or(0)
                .checked_add(1)
                .ok_or("The edit queue is full.")?,
            id: request.id,
            resume_id: request.previous.id.clone(),
            target: request.target,
            instruction: instruction.into(),
            status: "queued".into(),
            created_at: now.clone(),
            updated_at: now,
            error: None,
            previous: request.previous,
            result: None,
            undone: false,
            retry_of,
            provider_thread_id: None,
            provider_turn_id: None,
        };
        self.persist(&job)?;
        jobs.insert(job.id.clone(), job.clone());
        Ok(job)
    }
    pub fn cancel(&self, id: &str) -> Result<EditJob, String> {
        let mut jobs = self.jobs.lock().map_err(|_| "Edit jobs are unavailable.")?;
        let job = jobs.get_mut(id).ok_or("This edit job was not found.")?;
        if !pending(&job.status) {
            return Ok(job.clone());
        }
        if let Some(flag) = self
            .cancellations
            .lock()
            .map_err(|_| "Cancellation is unavailable.")?
            .get(id)
        {
            flag.store(true, Ordering::SeqCst);
        }
        let mut cancelled = job.clone();
        cancelled.status = "cancelled".into();
        cancelled.updated_at = timestamp();
        self.persist(&cancelled)?;
        *job = cancelled;
        Ok(job.clone())
    }
    pub fn retry(&self, id: &str, operation_id: String) -> Result<EditJob, String> {
        let job = self
            .jobs
            .lock()
            .map_err(|_| "Edit jobs are unavailable.")?
            .get(id)
            .cloned()
            .ok_or("This edit job was not found.")?;
        if pending(&job.status) || job.status == "succeeded" {
            return Err("This change does not need a retry.".into());
        }
        let current = self.resumes.open(&job.resume_id)?;
        if job.target.content(&current.data)? != job.target.content(&job.previous.data)? {
            return Err("The selected content changed. Select it on the current resume to request another edit.".into());
        }
        self.submit_attempt(
            SubmitEdit {
                id: operation_id,
                previous: current,
                target: job.target,
                instruction: job.instruction,
            },
            Some(id.into()),
        )
    }
    pub fn undo(&self, id: &str) -> Result<EditJob, String> {
        let mut jobs = self.jobs.lock().map_err(|_| "Edit jobs are unavailable.")?;
        let job = jobs.get_mut(id).ok_or("This change was not found.")?;
        if job.status != "succeeded" || job.undone {
            return Err("This change cannot be undone.".into());
        }
        let after = job
            .result
            .clone()
            .ok_or("The saved change is unavailable.")?;
        let mut restored = job.previous.clone();
        validate_data(&restored.data)?;
        restored.updated_at = timestamp();
        let mut journal = job.clone();
        journal.status = "undoing".into();
        journal.result = Some(restored.clone());
        self.persist(&journal)?;
        if let Err(error) = self.resumes.save(restored, after, false) {
            self.persist(job)?;
            return Err(error);
        }
        journal.status = "succeeded".into();
        journal.undone = true;
        journal.updated_at = timestamp();
        *job = journal;
        self.persist(job)?;
        Ok(job.clone())
    }
    pub fn process_next(&self) -> Result<bool, String> {
        let Ok(_processing) = self.processing.try_lock() else {
            return Ok(false);
        };
        let cancel = Arc::new(AtomicBool::new(false));
        let mut job = {
            let mut jobs = self.jobs.lock().map_err(|_| "Edit jobs are unavailable.")?;
            let selected = jobs
                .values()
                .filter(|job| job.status == "queued")
                .min_by(|a, b| {
                    a.sequence
                        .cmp(&b.sequence)
                        .then(a.created_at.cmp(&b.created_at))
                })
                .cloned();
            let Some(mut job) = selected else {
                return Ok(false);
            };
            job.status = "running".into();
            job.updated_at = timestamp();
            self.persist(&job)?;
            self.cancellations
                .lock()
                .map_err(|_| "Edit jobs are unavailable.")?
                .insert(job.id.clone(), cancel.clone());
            jobs.insert(job.id.clone(), job.clone());
            job
        };
        let generated = (|| {
            if self.resumes.open(&job.resume_id)? != job.previous {
                return Err("Conflict: this resume changed before the edit began. Select the current content and try again.".into());
            }
            let content = job.target.content(&job.previous.data)?;
            let record_provider = |thread: &str, turn: &str| {
                let mut jobs = self.jobs.lock().map_err(|_| "Edit jobs are unavailable.")?;
                let mut correlated = jobs
                    .get(&job.id)
                    .cloned()
                    .ok_or("This change was not found.")?;
                correlated.provider_thread_id = Some(thread.into());
                correlated.provider_turn_id = Some(turn.into());
                self.persist(&correlated)?;
                jobs.insert(job.id.clone(), correlated);
                Ok(())
            };
            self.generator.generate(
                GenerateRequest {
                    instruction: job.instruction.clone(),
                    content: content.clone(),
                    schema: replacement_schema(&content),
                    record_provider: &record_provider,
                },
                &cancel,
            )
        })();
        self.cancellations
            .lock()
            .map_err(|_| "Edit jobs are unavailable.")?
            .remove(&job.id);
        let outcome = (|| {
            let output = generated?;
            if !self.transition(&mut job, "validating", None)? {
                return Ok(());
            }
            let content = job.target.content(&job.previous.data)?;
            if !jsonschema::is_valid(&replacement_schema(&content), &output) {
                return Err("Codex returned an incomplete or invalid response.".into());
            }
            let candidate = job.target.apply(
                &job.previous,
                output["replacement"].clone(),
                &job.instruction,
            )?;
            if !self.transition(&mut job, "saving", Some(candidate.clone()))? {
                return Ok(());
            }
            // This gate defines the cancel-versus-publication race. Queries can
            // observe the durable saving journal before publication starts.
            let mut jobs = self.jobs.lock().map_err(|_| "Edit jobs are unavailable.")?;
            if jobs
                .get(&job.id)
                .is_some_and(|saved| saved.status == "cancelled")
            {
                return Ok(());
            }
            let saved = self.resumes.save(candidate, job.previous.clone(), false)?;
            job.result = Some(saved);
            job.status = "succeeded".into();
            job.error = None;
            job.updated_at = timestamp();
            jobs.insert(job.id.clone(), job.clone());
            self.persist(&job)?;
            Ok::<(), String>(())
        })();
        if let Err(error) = outcome {
            let mut jobs = self.jobs.lock().map_err(|_| "Edit jobs are unavailable.")?;
            if jobs
                .get(&job.id)
                .is_some_and(|saved| ["cancelled", "succeeded"].contains(&saved.status.as_str()))
            {
                return Ok(true);
            }
            job.status = if error.starts_with("Conflict:") || error.contains("changed elsewhere") {
                "conflicted"
            } else {
                "failed"
            }
            .into();
            job.error = Some(error);
            job.result = None;
            job.updated_at = timestamp();
            jobs.insert(job.id.clone(), job.clone());
            self.persist(&job)?;
        }
        Ok(true)
    }
    fn transition(
        &self,
        job: &mut EditJob,
        status: &str,
        result: Option<ResumeRecord>,
    ) -> Result<bool, String> {
        let mut jobs = self.jobs.lock().map_err(|_| "Edit jobs are unavailable.")?;
        let current = jobs.get(&job.id).ok_or("This change was not found.")?;
        if current.status == "cancelled" {
            return Ok(false);
        }
        job.provider_thread_id = current.provider_thread_id.clone();
        job.provider_turn_id = current.provider_turn_id.clone();
        job.status = status.into();
        job.result = result;
        job.updated_at = timestamp();
        self.persist(job)?;
        jobs.insert(job.id.clone(), job.clone());
        Ok(true)
    }
}
