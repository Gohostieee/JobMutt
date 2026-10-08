use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    fs::{self, File, OpenOptions},
    io::Write,
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResumeRecord {
    pub version: u32,
    pub id: String,
    pub name: String,
    pub created_at: String,
    pub updated_at: String,
    pub data: Value,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordWarning {
    pub file: String,
    pub message: String,
}

#[derive(Debug, Serialize, Default)]
pub struct ResumeListing {
    pub records: Vec<ResumeRecord>,
    pub warnings: Vec<RecordWarning>,
}

/// The native list/create/open boundary. Payload validation belongs to the canonical TS schema.
pub struct ResumeRepository {
    root: PathBuf,
}

impl ResumeRepository {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    fn check_directory(&self) -> Result<(), String> {
        match fs::symlink_metadata(&self.root) {
            Ok(meta) if !meta.file_type().is_dir() => {
                Err("The resume folder must be a regular directory.".into())
            }
            Ok(_) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(format!("Couldn't access the resume folder: {error}")),
        }
    }

    fn path(&self, id: &str) -> Result<PathBuf, String> {
        let valid = id.len() == 36
            && id.bytes().enumerate().all(|(index, value)| {
                if [8, 13, 18, 23].contains(&index) {
                    value == b'-'
                } else {
                    value.is_ascii_hexdigit()
                }
            });
        if !valid {
            return Err("Invalid resume identity.".into());
        }
        Ok(self.root.join(format!("{id}.json")))
    }

    fn validate(&self, record: &ResumeRecord) -> Result<(), String> {
        self.path(&record.id)?;
        if record.version != 1 {
            return Err("This resume uses an unsupported file version.".into());
        }
        if record.name.trim().is_empty() || record.name.chars().count() > 100 {
            return Err("The resume title must contain between 1 and 100 characters.".into());
        }
        if record.created_at.is_empty() || record.updated_at.is_empty() || !record.data.is_object()
        {
            return Err("This resume has an invalid file envelope.".into());
        }
        Ok(())
    }

    pub fn open(&self, id: &str) -> Result<ResumeRecord, String> {
        let path = self.path(id)?;
        self.check_directory()?;
        let metadata = fs::symlink_metadata(&path)
            .map_err(|error| format!("Couldn't open this resume: {error}"))?;
        if !metadata.file_type().is_file() {
            return Err("The resume must be a regular file inside the resume folder.".into());
        }
        let bytes =
            fs::read(path).map_err(|error| format!("Couldn't read this resume: {error}"))?;
        let record: ResumeRecord = serde_json::from_slice(&bytes)
            .map_err(|_| "This resume contains invalid JSON.".to_string())?;
        self.validate(&record)?;
        if record.id != id {
            return Err("The resume identity does not match its file.".into());
        }
        Ok(record)
    }

    pub fn list(&self) -> Result<ResumeListing, String> {
        self.check_directory()?;
        let entries = match fs::read_dir(&self.root) {
            Ok(entries) => entries,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Ok(ResumeListing::default())
            }
            Err(error) => return Err(format!("Couldn't load the resume library: {error}")),
        };
        let mut listing = ResumeListing::default();
        for entry in entries {
            let entry =
                entry.map_err(|error| format!("Couldn't read the resume directory: {error}"))?;
            let path = entry.path();
            if path.extension().and_then(|extension| extension.to_str()) != Some("json") {
                continue;
            }
            let file = entry.file_name().to_string_lossy().into_owned();
            let id = path
                .file_stem()
                .and_then(|stem| stem.to_str())
                .unwrap_or_default();
            match self.open(id) {
                Ok(record) => listing.records.push(record),
                Err(message) => listing.warnings.push(RecordWarning { file, message }),
            }
        }
        // The canonical TS boundary orders validated timestamp instants for the library.
        listing.records.sort_by(|a, b| a.id.cmp(&b.id));
        listing.warnings.sort_by(|a, b| a.file.cmp(&b.file));
        Ok(listing)
    }

    pub fn create(&self, record: ResumeRecord) -> Result<ResumeRecord, String> {
        self.validate(&record)?;
        self.check_directory()?;
        fs::create_dir_all(&self.root)
            .map_err(|error| format!("Couldn't create the resume folder: {error}"))?;
        let destination = self.path(&record.id)?;
        if destination
            .try_exists()
            .map_err(|error| error.to_string())?
        {
            return self.reconcile(&record);
        }
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|error| error.to_string())?
            .as_nanos();
        let temporary = self.root.join(format!(
            ".{}-{}-{nonce}.pending",
            record.id,
            std::process::id()
        ));
        let result = (|| {
            let mut file = OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&temporary)
                .map_err(|error| format!("Couldn't save the resume: {error}"))?;
            let bytes = serde_json::to_vec_pretty(&record).map_err(|error| error.to_string())?;
            file.write_all(&bytes)
                .and_then(|_| file.sync_all())
                .map_err(|error| format!("Couldn't finish saving the resume: {error}"))?;
            drop(file);
            // Publishing a fully synced file with an exclusive link never overwrites another document.
            match fs::hard_link(&temporary, &destination) {
                Ok(()) => {
                    if let Ok(directory) = File::open(&self.root) {
                        let _ = directory.sync_all();
                    }
                    Ok(record.clone())
                }
                Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                    self.reconcile(&record)
                }
                Err(error) => Err(format!("Couldn't publish the saved resume: {error}")),
            }
        })();
        let _ = fs::remove_file(temporary);
        result
    }

    fn reconcile(&self, candidate: &ResumeRecord) -> Result<ResumeRecord, String> {
        let existing = self.open(&candidate.id)?;
        if existing == *candidate {
            Ok(existing)
        } else {
            Err("A different resume already has this identity. It was not overwritten.".into())
        }
    }
}
