//! Private local IPC between the command-line client and the desktop-owned workspace.
use super::api::{Api, Workspace};
use interprocess::local_socket::{
    tokio::{prelude::*, Stream},
    GenericFilePath, GenericNamespaced, ListenerOptions, Name,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fs::{self, File, OpenOptions, TryLockError},
    io::Write,
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio_util::sync::CancellationToken;

pub const MAX_INPUT: u64 = 16 * 1024 * 1024;
const MAX_RESPONSE: u64 = 64 * 1024 * 1024;

#[derive(Serialize, Deserialize)]
struct Connection {
    version: u32,
    session: String,
    endpoint: String,
    namespaced: bool,
    token: String,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    token: String,
    operation: String,
    arguments: Value,
}

fn socket_name(connection: &Connection) -> Result<Name<'static>, String> {
    let name = if connection.namespaced {
        connection
            .endpoint
            .as_str()
            .to_ns_name::<GenericNamespaced>()
    } else {
        connection.endpoint.as_str().to_fs_name::<GenericFilePath>()
    };
    name.map(Name::into_owned)
        .map_err(|error| error.to_string())
}

fn read_connection(path: &Path) -> Result<Connection, String> {
    let metadata = fs::symlink_metadata(path)
        .map_err(|_| "Open the JobMutt desktop app before using workspace commands.".to_owned())?;
    if !metadata.is_file() || metadata.len() > 4096 {
        return Err("The CLI connection file is invalid. Restart JobMutt.".into());
    }
    let connection: Connection =
        serde_json::from_slice(&fs::read(path).map_err(|error| error.to_string())?)
            .map_err(|_| "The CLI connection file is unreadable. Restart JobMutt.")?;
    if connection.version != 1 {
        return Err("Unsupported CLI connection version. Update the app and CLI together.".into());
    }
    Ok(connection)
}

async fn read_line(reader: impl AsyncRead + Unpin, limit: u64) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    BufReader::new(reader.take(limit + 1))
        .read_until(b'\n', &mut bytes)
        .await
        .map_err(|error| error.to_string())?;
    if bytes.len() as u64 > limit {
        return Err("The CLI message exceeds the size limit.".into());
    }
    if bytes.last() != Some(&b'\n') {
        return Err("The CLI connection closed before a complete response was received. Check saved state before retrying.".into());
    }
    Ok(bytes)
}

async fn handle(stream: Stream, token: Arc<String>, api: Api) {
    let result = async {
        let bytes = tokio::time::timeout(Duration::from_secs(15), read_line(&stream, MAX_INPUT))
            .await
            .map_err(|_| "CLI request timed out.".to_owned())??;
        let request: Request =
            serde_json::from_slice(&bytes).map_err(|_| "Invalid CLI request.".to_owned())?;
        if request.token != *token {
            return Err("This CLI connection is no longer valid. Restart JobMutt.".to_owned());
        }
        tokio::task::spawn_blocking(move || api.execute(&request.operation, request.arguments))
            .await
            .map_err(|_| {
                "The CLI operation stopped. Check saved state before retrying.".to_owned()
            })?
    }
    .await;
    let response = match result {
        Ok(result) => json!({"ok":true,"result":result}),
        Err(error) => json!({"ok":false,"error":error}),
    };
    let mut bytes = response.to_string().into_bytes();
    bytes.push(b'\n');
    let _ = tokio::time::timeout(Duration::from_secs(30), (&stream).write_all(&bytes)).await;
}

pub struct AppBridge {
    cancel: CancellationToken,
    connection_path: PathBuf,
    session: String,
    _owner: WorkspaceLock,
}

fn lock_dir(data_dir: &Path) -> Result<PathBuf, String> {
    let root = data_dir.join("cli");
    if fs::symlink_metadata(&root).is_ok_and(|metadata| !metadata.file_type().is_dir()) {
        return Err("CLI settings must be stored in a regular directory.".into());
    }
    fs::create_dir_all(&root).map_err(|error| error.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&root, fs::Permissions::from_mode(0o700))
            .map_err(|error| error.to_string())?;
    }
    Ok(root)
}

pub(crate) struct WorkspaceLock(File);

impl Drop for WorkspaceLock {
    fn drop(&mut self) {
        let _ = self.0.unlock();
    }
}

fn lock_file(root: &Path, name: &str) -> Result<File, String> {
    let path = root.join(name);
    if fs::symlink_metadata(&path).is_ok_and(|metadata| !metadata.file_type().is_file()) {
        return Err("The CLI workspace locks must be regular files.".into());
    }
    OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(path)
        .map_err(|error| error.to_string())
}

fn try_exclusive(root: &Path, name: &str) -> Result<Option<WorkspaceLock>, String> {
    let file = lock_file(root, name)?;
    match file.try_lock() {
        Ok(()) => Ok(Some(WorkspaceLock(file))),
        Err(TryLockError::WouldBlock) => Ok(None),
        Err(TryLockError::Error(error)) => Err(error.to_string()),
    }
}

pub(crate) fn desktop_access(data_dir: &Path) -> Result<WorkspaceLock, String> {
    fs::create_dir_all(data_dir).map_err(|error| error.to_string())?;
    let file = lock_file(data_dir, ".workspace.lock")?;
    file.lock_shared().map_err(|error| error.to_string())?;
    Ok(WorkspaceLock(file))
}

pub(crate) fn try_standalone(
    data_dir: &Path,
) -> Result<Option<(WorkspaceLock, WorkspaceLock)>, String> {
    fs::create_dir_all(data_dir).map_err(|error| error.to_string())?;
    let Some(workspace) = try_exclusive(data_dir, ".workspace.lock")? else {
        return Ok(None);
    };
    Ok(try_exclusive(&lock_dir(data_dir)?, "owner.lock")?.map(|owner| (owner, workspace)))
}

impl AppBridge {
    pub fn start(data_dir: &Path, workspace: Workspace) -> Result<Self, String> {
        let root = lock_dir(data_dir)?;
        let owner = try_exclusive(&root, "owner.lock")?.ok_or(
            "Another JobMutt app owns this CLI workspace. Use its window or close it first.",
        )?;
        let session = uuid::Uuid::new_v4().simple().to_string();
        let namespaced = GenericNamespaced::is_supported();
        let endpoint = if namespaced {
            format!("jobmutt-{session}")
        } else {
            root.join(format!("{session}.sock"))
                .to_str()
                .ok_or("CLI socket path must be valid Unicode.")?
                .to_owned()
        };
        let connection = Connection {
            version: 1,
            session: session.clone(),
            endpoint,
            namespaced,
            token: format!(
                "{}{}",
                uuid::Uuid::new_v4().simple(),
                uuid::Uuid::new_v4().simple()
            ),
        };
        let name = socket_name(&connection)?;
        let api = Api::new(workspace)?;
        let listener = tauri::async_runtime::block_on(async move {
            ListenerOptions::new().name(name).create_tokio()
        })
        .map_err(|error| error.to_string())?;
        let connection_path = root.join("connection.json");
        if fs::symlink_metadata(&connection_path)
            .is_ok_and(|metadata| !metadata.file_type().is_file())
        {
            return Err("The CLI connection must be a regular file.".into());
        }
        let mut temporary =
            tempfile::NamedTempFile::new_in(&root).map_err(|error| error.to_string())?;
        serde_json::to_writer(&mut temporary, &connection).map_err(|error| error.to_string())?;
        temporary
            .flush()
            .and_then(|_| temporary.as_file().sync_all())
            .map_err(|error| error.to_string())?;
        temporary
            .persist(&connection_path)
            .map_err(|error| error.to_string())?;
        let cancel = CancellationToken::new();
        let shutdown = cancel.clone();
        let token = Arc::new(connection.token);
        tauri::async_runtime::spawn(async move {
            let permits = Arc::new(tokio::sync::Semaphore::new(32));
            loop {
                let stream = tokio::select! {
                    _ = shutdown.cancelled() => break,
                    result = listener.accept() => match result { Ok(stream) => stream, Err(_) => break },
                };
                let token = token.clone();
                let api = api.clone();
                let permits = permits.clone();
                tauri::async_runtime::spawn(async move {
                    if let Ok(_permit) = permits.try_acquire_owned() {
                        handle(stream, token, api).await;
                    }
                });
            }
        });
        Ok(Self {
            cancel,
            connection_path,
            session,
            _owner: owner,
        })
    }
}

impl Drop for AppBridge {
    fn drop(&mut self) {
        self.cancel.cancel();
        if read_connection(&self.connection_path)
            .is_ok_and(|connection| connection.session == self.session)
        {
            let _ = fs::remove_file(&self.connection_path);
        }
    }
}

pub(crate) struct Client {
    stream: Stream,
    token: String,
}

pub(crate) async fn connect(data_dir: &Path) -> Result<Client, String> {
    let connection = read_connection(&data_dir.join("cli/connection.json"))?;
    let stream = tokio::time::timeout(
        Duration::from_millis(500),
        Stream::connect(socket_name(&connection)?),
    )
    .await
    .map_err(|_| "Timed out connecting to the JobMutt desktop app.")?
    .map_err(|_| "JobMutt is not accepting CLI connections. Open or restart the desktop app.")?;
    Ok(Client {
        stream,
        token: connection.token,
    })
}

impl Client {
    pub(crate) async fn call(self, operation: &str, arguments: Value) -> Result<Value, String> {
        let request = Request {
            token: self.token,
            operation: operation.into(),
            arguments,
        };
        let mut bytes = serde_json::to_vec(&request).map_err(|error| error.to_string())?;
        bytes.push(b'\n');
        if bytes.len() as u64 > MAX_INPUT {
            return Err("CLI input exceeds 16 MiB.".into());
        }
        let exchange = async {
            (&self.stream).write_all(&bytes).await.map_err(|_| {
                "The CLI request could not be sent. Check saved state before retrying.".to_owned()
            })?;
            let bytes = read_line(&self.stream, MAX_RESPONSE).await?;
            let response: Value = serde_json::from_slice(&bytes)
                .map_err(|_| "Invalid response from JobMutt.".to_owned())?;
            if response["ok"] == true {
                Ok(response["result"].clone())
            } else {
                Err(response["error"]
                    .as_str()
                    .unwrap_or("The CLI operation failed.")
                    .to_owned())
            }
        };
        tokio::time::timeout(Duration::from_secs(330), exchange)
            .await
            .map_err(|_| {
                "The CLI request timed out. Check saved state before retrying.".to_owned()
            })?
    }
}

pub async fn call(data_dir: &Path, operation: &str, arguments: Value) -> Result<Value, String> {
    connect(data_dir).await?.call(operation, arguments).await
}
