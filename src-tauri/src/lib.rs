pub mod resumes;

use resumes::{ResumeListing, ResumeRecord, ResumeRepository};
use tauri::{Manager, State};

#[tauri::command]
fn list_resumes(repository: State<'_, ResumeRepository>) -> Result<ResumeListing, String> {
    repository.list()
}

#[tauri::command]
fn open_resume(
    id: String,
    repository: State<'_, ResumeRepository>,
) -> Result<ResumeRecord, String> {
    repository.open(&id)
}

#[tauri::command]
fn create_resume(
    record: ResumeRecord,
    repository: State<'_, ResumeRepository>,
) -> Result<ResumeRecord, String> {
    repository.create(record)
}

#[tauri::command]
fn save_resume(
    record: ResumeRecord,
    previous: ResumeRecord,
    repository: State<'_, ResumeRepository>,
) -> Result<ResumeRecord, String> {
    repository.save(record, previous, false)
}

#[tauri::command]
fn migrate_resume(
    record: ResumeRecord,
    previous: ResumeRecord,
    repository: State<'_, ResumeRepository>,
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
            app.manage(ResumeRepository::new(root));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_resumes,
            open_resume,
            create_resume,
            save_resume,
            migrate_resume
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
