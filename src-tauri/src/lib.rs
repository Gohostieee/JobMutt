pub mod codex;
pub mod edit_jobs;
pub mod edit_targets;
pub mod resumes;

use codex::{CodexGenerator, Connection, Generator};
use edit_jobs::{EditJob, EditJobService, SubmitEdit};
use resumes::{ResumeListing, ResumeRecord, ResumeRepository};
use std::sync::Arc;
use tauri::{Manager, State};

struct JobsState(Result<Arc<EditJobService>, String>);
struct CodexState(Arc<dyn Generator>);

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
            let root = app.path().app_local_data_dir()?.join("resumes");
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
            app.manage(repository);
            app.manage(CodexState(generator));
            app.manage(JobsState(jobs));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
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
