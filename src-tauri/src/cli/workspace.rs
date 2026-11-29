use super::{
    api::{status, Api, Workspace},
    bridge, command_name,
    documents::DocumentEngine,
};
use crate::{
    codex::CodexGenerator, edit_jobs::EditJobService, job_imports::ImportService,
    job_source::NativeSource, profile::ProfileRepository, profile_imports::ResumeImportService,
    resumes::ResumeRepository,
};
use serde_json::Value;
use std::{
    path::{Path, PathBuf},
    sync::Arc,
    time::{Duration, Instant},
};

pub(crate) struct Paths {
    pub imports: PathBuf,
    pub profiles: PathBuf,
    pub resumes: PathBuf,
}

impl Paths {
    pub fn new(root: &Path) -> Result<Self, String> {
        Ok(Self {
            imports: store_path(root, "job-imports", "JOBMUTT_TEST_IMPORT_DIR")?,
            profiles: store_path(root, "profile", "JOBMUTT_TEST_PROFILE_DIR")?,
            resumes: store_path(root, "resumes", "JOBMUTT_TEST_RESUME_DIR")?,
        })
    }

    pub fn imports(&self) -> Result<Arc<ImportService>, String> {
        ImportService::new(
            self.imports.clone(),
            Arc::new(CodexGenerator::new(self.imports.join(".codex-work"))),
            Arc::new(NativeSource),
        )
        .map(Arc::new)
    }

    pub fn resume_imports(&self) -> Result<Arc<ResumeImportService>, String> {
        let root = self.profiles.join("imports");
        ResumeImportService::new(
            root.clone(),
            Arc::new(CodexGenerator::new(root.join(".codex-work"))),
        )
        .map(Arc::new)
    }

    pub fn generator(&self) -> Arc<CodexGenerator> {
        Arc::new(CodexGenerator::new(self.resumes.join(".codex-work")))
    }

    pub fn edits(
        &self,
        resumes: Arc<ResumeRepository>,
        generator: Arc<CodexGenerator>,
    ) -> Result<Arc<EditJobService>, String> {
        EditJobService::new(self.resumes.join(".edit-jobs"), resumes, generator).map(Arc::new)
    }
}

fn store_path(root: &Path, folder: &str, _debug_override: &str) -> Result<PathBuf, String> {
    #[cfg(debug_assertions)]
    if let Some(path) = std::env::var_os(_debug_override) {
        let path = PathBuf::from(path);
        if !path.is_absolute() {
            return Err(format!("{_debug_override} must be an absolute path."));
        }
        return Ok(path);
    }
    Ok(root.join(folder))
}

fn desktop_reason(operation: &str) -> Option<&'static str> {
    match operation {
        "resume_from_profile" => Some("profile-to-resume conversion runs in the desktop webview"),
        "check_resume" | "preview_resume" | "export_resume" => {
            Some("document rendering runs in the desktop webview")
        }
        "submit_import"
        | "retry_import"
        | "submit_resume_import"
        | "submit_edit"
        | "retry_edit" => {
            Some("the desktop app runs the background worker after this command returns")
        }
        _ => None,
    }
}

struct NoDocumentEngine;

impl DocumentEngine for NoDocumentEngine {
    fn execute(&self, _: Value) -> Result<Value, String> {
        Err("The desktop document engine is not available.".into())
    }
}

fn standalone(root: &Path, operation: &str, arguments: Value) -> Result<Value, String> {
    if let Some(reason) = desktop_reason(operation) {
        return Err(format!(
            "Open the JobMutt desktop app before running `jobmutt {}`: {reason}.",
            command_name(operation)
        ));
    }
    if operation == "status" {
        return Ok(status(false));
    }
    let paths = Paths::new(root)?;
    let resumes = Arc::new(ResumeRepository::new(paths.resumes.clone()));
    let profiles = Arc::new(ProfileRepository::new(paths.profiles.clone()));
    let generator = paths.generator();
    let not_loaded = || "This command did not open the store.".to_owned();
    let imports = match operation {
        "list_jobs"
        | "open_job"
        | "list_imports"
        | "read_import"
        | "read_import_source"
        | "import_capabilities"
        | "cancel_import" => paths.imports(),
        _ => Err(not_loaded()),
    };
    let resume_imports = match operation {
        "list_resume_imports" | "resume_import_capabilities" | "cancel_resume_import" => {
            paths.resume_imports()
        }
        _ => Err(not_loaded()),
    };
    let edits = match operation {
        "list_edit_jobs" | "cancel_edit" | "undo_edit" => {
            paths.edits(resumes.clone(), generator.clone())
        }
        _ => Err(not_loaded()),
    };
    Api::new(Workspace {
        resumes,
        profiles,
        imports,
        resume_imports,
        edits,
        generator,
        documents: Arc::new(NoDocumentEngine),
        changed: Arc::new(|_| {}),
    })?
    .execute(operation, arguments)
}

pub(super) fn execute(root: &Path, operation: &str, arguments: Value) -> Result<Value, String> {
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        if let Some(_access) = bridge::try_standalone(root)? {
            return standalone(root, operation, arguments);
        }
        match tauri::async_runtime::block_on(bridge::connect(root)) {
            Ok(client) => return tauri::async_runtime::block_on(client.call(operation, arguments)),
            Err(error) if Instant::now() >= deadline => {
                return Err(format!("The JobMutt workspace is in use but is not accepting CLI connections. Wait for the desktop app to finish starting or the other command to finish, then retry. {error}"));
            }
            Err(_) => std::thread::sleep(Duration::from_millis(50)),
        }
    }
}
