pub mod codex;
pub mod edit_jobs;
pub mod edit_targets;
pub mod job_agent;
pub mod job_imports;
pub mod job_requirements;
pub mod job_source;
pub mod cli;
pub mod profile;
pub mod profile_imports;
pub mod resumes;

use codex::{CodexGenerator, Connection, Generator};
use edit_jobs::{EditJob, EditJobService, SubmitEdit};
use resumes::{ResumeListing, ResumeRecord, ResumeRepository};
use std::sync::Arc;
use tauri::{Emitter, Manager, State};

struct JobsState(Result<Arc<EditJobService>, String>);
struct CodexState(Arc<dyn Generator>);
struct ImportState(Result<Arc<job_imports::ImportService>, String>);
struct CliState {
    _bridge: Option<cli::bridge::AppBridge>,
}

#[tauri::command]
async fn import_capabilities(
    state: State<'_, ImportState>,
) -> Result<job_imports::Capabilities, String> {
    let service = state.0.as_ref().map_err(Clone::clone)?.clone();
    tauri::async_runtime::spawn_blocking(move || service.capabilities())
        .await
        .map_err(|_| "The import connection check stopped.".to_owned())?
}
#[tauri::command]
async fn list_imports(
    state: State<'_, ImportState>,
) -> Result<job_imports::ImportSnapshot, String> {
    let service = state.0.as_ref().map_err(Clone::clone)?.clone();
    tauri::async_runtime::spawn_blocking(move || service.snapshot())
        .await
        .map_err(|_| "Job imports could not be loaded.".to_owned())?
}
#[tauri::command]
async fn read_import(
    id: String,
    after: u64,
    state: State<'_, ImportState>,
) -> Result<job_imports::ImportRun, String> {
    let service = state.0.as_ref().map_err(Clone::clone)?.clone();
    tauri::async_runtime::spawn_blocking(move || service.read(&id, after))
        .await
        .map_err(|_| "Import activity could not be loaded.".to_owned())?
}
#[tauri::command]
async fn read_import_source(
    id: String,
    source_id: String,
    state: State<'_, ImportState>,
) -> Result<job_source::Source, String> {
    let service = state.0.as_ref().map_err(Clone::clone)?.clone();
    tauri::async_runtime::spawn_blocking(move || service.read_source(&id, &source_id))
        .await
        .map_err(|_| "The saved source could not be loaded.".to_owned())?
}
#[tauri::command]
async fn submit_import(
    request: job_imports::SubmitImport,
    state: State<'_, ImportState>,
) -> Result<job_imports::ImportRun, String> {
    let service = state.0.as_ref().map_err(Clone::clone)?.clone();
    tauri::async_runtime::spawn_blocking(move || service.submit(request))
        .await
        .map_err(|_| {
            "Import acceptance was interrupted. Retry the same submission to reconcile it."
                .to_owned()
        })?
}
#[tauri::command]
async fn cancel_import(
    id: String,
    state: State<'_, ImportState>,
) -> Result<job_imports::ImportRun, String> {
    let service = state.0.as_ref().map_err(Clone::clone)?.clone();
    tauri::async_runtime::spawn_blocking(move || service.cancel(&id))
        .await
        .map_err(|_| "Import cancellation was interrupted.".to_owned())?
}
#[tauri::command]
async fn retry_import(
    id: String,
    request: job_imports::SubmitImport,
    state: State<'_, ImportState>,
) -> Result<job_imports::ImportRun, String> {
    let service = state.0.as_ref().map_err(Clone::clone)?.clone();
    tauri::async_runtime::spawn_blocking(move || service.retry(&id, request))
        .await
        .map_err(|_| {
            "Retry acceptance was interrupted. Repeat the same operation to reconcile it."
                .to_owned()
        })?
}

#[tauri::command]
async fn load_profile(
    repository: State<'_, Arc<profile::ProfileRepository>>,
) -> Result<Option<profile::ProfileRecord>, String> {
    let repository = repository.inner().clone();
    tauri::async_runtime::spawn_blocking(move || repository.load())
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn list_profiles(
    repository: State<'_, Arc<profile::ProfileRepository>>,
) -> Result<profile::ProfileCollection, String> {
    let repository = repository.inner().clone();
    tauri::async_runtime::spawn_blocking(move || repository.list())
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn activate_profile(
    id: String,
    repository: State<'_, Arc<profile::ProfileRepository>>,
) -> Result<profile::ProfileCollection, String> {
    let repository = repository.inner().clone();
    tauri::async_runtime::spawn_blocking(move || repository.activate(id))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn create_profile(
    candidate: profile::ProfileRecord,
    repository: State<'_, Arc<profile::ProfileRepository>>,
) -> Result<profile::ProfileCollection, String> {
    let repository = repository.inner().clone();
    tauri::async_runtime::spawn_blocking(move || repository.create(candidate))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn save_profile(
    candidate: profile::ProfileRecord,
    previous: Option<profile::ProfileRecord>,
    repository: State<'_, Arc<profile::ProfileRepository>>,
) -> Result<profile::ProfileRecord, String> {
    let repository = repository.inner().clone();
    tauri::async_runtime::spawn_blocking(move || repository.save(candidate, previous))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn codex_connection(generator: State<'_, CodexState>) -> Result<Connection, String> {
    let generator = generator.0.clone();
    tauri::async_runtime::spawn_blocking(move || generator.connection())
        .await
        .map_err(|_| "The Codex connection check stopped.".to_owned())?
}
#[tauri::command]
async fn codex_login(generator: State<'_, CodexState>) -> Result<String, String> {
    let generator = generator.0.clone();
    tauri::async_runtime::spawn_blocking(move || generator.login())
        .await
        .map_err(|_| "Codex sign-in stopped.".to_owned())?
}
#[tauri::command]
fn list_edit_jobs(state: State<'_, JobsState>) -> Result<Vec<EditJob>, String> {
    state.0.as_ref().map_err(Clone::clone)?.list()
}
#[tauri::command]
fn submit_edit(request: SubmitEdit, state: State<'_, JobsState>) -> Result<EditJob, String> {
    state.0.as_ref().map_err(Clone::clone)?.submit(request)
}
#[tauri::command]
fn cancel_edit(id: String, state: State<'_, JobsState>) -> Result<EditJob, String> {
    state.0.as_ref().map_err(Clone::clone)?.cancel(&id)
}
#[tauri::command]
fn retry_edit(
    id: String,
    operation_id: String,
    state: State<'_, JobsState>,
) -> Result<EditJob, String> {
    state
        .0
        .as_ref()
        .map_err(Clone::clone)?
        .retry(&id, operation_id)
}
#[tauri::command]
fn undo_edit(id: String, state: State<'_, JobsState>) -> Result<EditJob, String> {
    state.0.as_ref().map_err(Clone::clone)?.undo(&id)
}

#[tauri::command]
fn list_resumes(repository: State<'_, Arc<ResumeRepository>>) -> Result<ResumeListing, String> {
    repository.list()
}

#[tauri::command]
fn open_resume(
    id: String,
    repository: State<'_, Arc<ResumeRepository>>,
) -> Result<ResumeRecord, String> {
    repository.open(&id)
}

#[tauri::command]
fn create_resume(
    record: ResumeRecord,
    repository: State<'_, Arc<ResumeRepository>>,
) -> Result<ResumeRecord, String> {
    repository.create(record)
}

#[tauri::command]
fn save_resume(
    record: ResumeRecord,
    previous: ResumeRecord,
    repository: State<'_, Arc<ResumeRepository>>,
) -> Result<ResumeRecord, String> {
    repository.save(record, previous, false)
}

#[tauri::command]
fn migrate_resume(
    record: ResumeRecord,
    previous: ResumeRecord,
    repository: State<'_, Arc<ResumeRepository>>,
) -> Result<ResumeRecord, String> {
    repository.save(record, previous, true)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data_root = if std::env::var_os("JOBMUTT_DATA_DIR").is_some() {
                cli::data_dir().map_err(std::io::Error::other)?
            } else {
                app.path().app_local_data_dir()?
            };
            let import_root = data_root.join("job-imports");
            #[cfg(debug_assertions)]
            let import_root = if let Some(isolated) = std::env::var_os("JOBMUTT_TEST_IMPORT_DIR") {
                let isolated = std::path::PathBuf::from(isolated);
                if !isolated.is_absolute() {
                    return Err("The test import directory must be absolute.".into());
                }
                isolated
            } else {
                import_root
            };
            let imports = job_imports::ImportService::new(
                import_root.clone(),
                Arc::new(CodexGenerator::new(import_root.join(".codex-work"))),
                Arc::new(job_source::NativeSource),
            )
            .map(Arc::new);
            if let Ok(service) = &imports {
                let service = service.clone();
                std::thread::spawn(move || loop {
                    match service.process_next() {
                        Ok(true) => continue,
                        _ => std::thread::sleep(std::time::Duration::from_millis(250)),
                    }
                });
            }
            app.manage(ImportState(imports.clone()));
            let profile_root = data_root.join("profile");
            #[cfg(debug_assertions)]
            let profile_root = if let Some(isolated) = std::env::var_os("JOBMUTT_TEST_PROFILE_DIR")
            {
                let isolated = std::path::PathBuf::from(isolated);
                if !isolated.is_absolute() {
                    return Err("The test Profile directory must be absolute.".into());
                }
                isolated
            } else {
                profile_root
            };
            let resume_import_root = profile_root.join("imports");
            let resume_imports = profile_imports::ResumeImportService::new(
                resume_import_root.clone(),
                Arc::new(CodexGenerator::new(resume_import_root.join(".codex-work"))),
            )
            .map(Arc::new);
            if let Ok(service) = &resume_imports {
                let service = service.clone();
                std::thread::spawn(move || loop {
                    match service.process_next() {
                        Ok(true) => continue,
                        _ => std::thread::sleep(std::time::Duration::from_millis(250)),
                    }
                });
            }
            let profiles = Arc::new(profile::ProfileRepository::new(profile_root));
            app.manage(profiles.clone());
            let root = data_root.join("resumes");
            // Integration runs opt into isolated storage at startup; release builds ignore overrides.
            #[cfg(debug_assertions)]
            let root = if let Some(isolated) = std::env::var_os("JOBMUTT_TEST_RESUME_DIR") {
                let isolated = std::path::PathBuf::from(isolated);
                if !isolated.is_absolute() {
                    return Err("The test resume directory must be absolute.".into());
                }
                isolated
            } else {
                root
            };
            let repository = Arc::new(ResumeRepository::new(root.clone()));
            let generator: Arc<dyn Generator> =
                Arc::new(CodexGenerator::new(root.join(".codex-work")));
            let jobs = EditJobService::new(
                root.join(".edit-jobs"),
                repository.clone(),
                generator.clone(),
            )
            .map(Arc::new);
            if let Ok(service) = &jobs {
                let service = service.clone();
                std::thread::spawn(move || loop {
                    // Accepted jobs belong to this native worker, never a mounted page.
                    match service.process_next() {
                        Ok(true) => continue,
                        _ => std::thread::sleep(std::time::Duration::from_millis(250)),
                    }
                });
            }
            let app_handle = app.handle().clone();
            let document_app = app.handle().clone();
            let documents = Arc::new(cli::documents::DocumentBridge::new(move || {
                let _ = document_app.emit(cli::documents::REQUEST_EVENT, ());
            }));
            app.manage(documents.clone());
            let workspace = cli::api::Workspace {
                resumes: repository.clone(),
                profiles,
                imports,
                resume_imports,
                edits: jobs.clone(),
                generator: generator.clone(),
                documents,
                changed: Arc::new(move |change| {
                    let _ = app_handle.emit(cli::api::CHANGE_EVENT, change);
                }),
            };
            let bridge = cli::bridge::AppBridge::start(&data_root, workspace);
            if let Err(error) = &bridge {
                eprintln!("JobMutt CLI could not start: {error}");
            }
            app.manage(CliState { _bridge: bridge.ok() });
            app.manage(repository);
            app.manage(CodexState(generator));
            app.manage(JobsState(jobs));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            cli::documents::take_document_tasks,
            cli::documents::complete_document_task,
            import_capabilities,
            list_imports,
            read_import,
            read_import_source,
            submit_import,
            cancel_import,
            retry_import,
            load_profile,
            list_profiles,
            activate_profile,
            create_profile,
            save_profile,
            list_resumes,
            open_resume,
            create_resume,
            save_resume,
            migrate_resume,
            codex_connection,
            codex_login,
            list_edit_jobs,
            submit_edit,
            cancel_edit,
            retry_edit,
            undo_edit
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
