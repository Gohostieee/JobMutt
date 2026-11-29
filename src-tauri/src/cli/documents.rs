use serde::Serialize;
use serde_json::Value;
use std::{
    collections::BTreeMap,
    io::Write,
    path::Path,
    sync::{mpsc, Mutex},
    time::Duration,
};

pub const REQUEST_EVENT: &str = "jobmutt://document-requested";

pub trait DocumentEngine: Send + Sync {
    fn execute(&self, task: Value) -> Result<Value, String>;
}

#[derive(Clone, Serialize)]
pub struct DocumentTask {
    pub id: String,
    pub task: Value,
}

struct Pending {
    task: Option<DocumentTask>,
    response: mpsc::SyncSender<Result<Value, String>>,
}

pub struct DocumentBridge {
    pending: Mutex<BTreeMap<String, Pending>>,
    notify: Box<dyn Fn() + Send + Sync>,
}

impl DocumentBridge {
    pub fn new(notify: impl Fn() + Send + Sync + 'static) -> Self {
        Self {
            pending: Mutex::new(BTreeMap::new()),
            notify: Box::new(notify),
        }
    }

    pub fn take_tasks(&self) -> Vec<DocumentTask> {
        self.pending
            .lock()
            .unwrap()
            .values_mut()
            .filter_map(|pending| pending.task.take())
            .collect()
    }

    pub fn complete(&self, id: &str, result: Result<Value, String>) -> Result<(), String> {
        let pending = self
            .pending
            .lock()
            .unwrap()
            .remove(id)
            .ok_or("This document request has expired. Run the CLI command again.")?;
        pending
            .response
            .send(result)
            .map_err(|_| "The document request was cancelled.".into())
    }
}

impl DocumentEngine for DocumentBridge {
    fn execute(&self, task: Value) -> Result<Value, String> {
        let id = uuid::Uuid::new_v4().to_string();
        let (response, receiver) = mpsc::sync_channel(1);
        {
            let mut pending = self.pending.lock().unwrap();
            if pending.len() >= 8 {
                return Err(
                    "The resume renderer is busy. Try again after the current commands finish."
                        .into(),
                );
            }
            pending.insert(
                id.clone(),
                Pending {
                    task: Some(DocumentTask {
                        id: id.clone(),
                        task,
                    }),
                    response,
                },
            );
        }
        (self.notify)();
        let result = receiver.recv_timeout(Duration::from_secs(120))
            .map_err(|_| "The app's resume renderer did not respond. Wait for the app to finish loading, then retry.".to_owned());
        self.pending.lock().unwrap().remove(&id);
        result?
    }
}

#[tauri::command]
pub fn take_document_tasks(
    state: tauri::State<'_, std::sync::Arc<DocumentBridge>>,
) -> Vec<DocumentTask> {
    state.take_tasks()
}

#[tauri::command]
pub fn complete_document_task(
    id: String,
    result: Option<Value>,
    error: Option<String>,
    state: tauri::State<'_, std::sync::Arc<DocumentBridge>>,
) -> Result<(), String> {
    state.complete(
        &id,
        match (result, error) {
            (_, Some(error)) => Err(error),
            (Some(result), None) => Ok(result),
            _ => Err("The renderer returned no document.".into()),
        },
    )
}

pub fn write_artifact(path: &Path, bytes: &[u8], overwrite: bool) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or("Choose an output file inside a writable directory.")?;
    let mut pending = tempfile::NamedTempFile::new_in(parent)
        .map_err(|error| format!("Couldn't prepare the output file: {error}"))?;
    pending
        .write_all(bytes)
        .and_then(|_| pending.as_file().sync_all())
        .map_err(|error| format!("Couldn't write the output: {error}"))?;
    if overwrite {
        pending.persist(path)
    } else {
        pending.persist_noclobber(path)
    }
    .map_err(|error| format!("Couldn't save {}: {}", path.display(), error.error))?;
    Ok(())
}

pub fn absolute_output(arguments: &Value) -> Result<std::path::PathBuf, String> {
    let path = std::path::PathBuf::from(
        arguments["output"]
            .as_str()
            .ok_or("Choose an output path.")?,
    );
    if !path.is_absolute() {
        return Err("The output path must be absolute.".into());
    }
    Ok(path)
}
