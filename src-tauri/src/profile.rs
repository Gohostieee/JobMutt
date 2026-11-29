use crate::edit_targets::validate_data;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    fs::{self, File, OpenOptions},
    io::Write,
    path::PathBuf,
};

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProfileRecord {
    pub version: u32,
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub section_order: Vec<String>,
    pub data: Value,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProfileCollection {
    pub version: u32,
    pub active_profile_id: Option<String>,
    pub profiles: Vec<ProfileRecord>,
}

pub struct ProfileRepository {
    root: PathBuf,
}

impl ProfileRepository {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    fn check_directory(&self) -> Result<(), String> {
        match fs::symlink_metadata(&self.root) {
            Ok(meta) if !meta.file_type().is_dir() => {
                Err("The Profile folder must be a regular directory.".into())
            }
            Ok(_) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(format!("Couldn't access Profile storage: {error}")),
        }
    }

    pub(crate) fn validate(record: &ProfileRecord) -> Result<(), String> {
        if record.version != 1 {
            return Err(
                "This Profile uses an unsupported version. Its data was left intact.".into(),
            );
        }
        uuid::Uuid::parse_str(&record.id).map_err(|_| "Invalid Profile identity.")?;
        if let Some(name) = &record.name {
            if name.trim().is_empty() || name.encode_utf16().count() > 100 || name.trim() != name {
                return Err("Use a Profile name between 1 and 100 characters.".into());
            }
        }
        for stamp in [&record.created_at, &record.updated_at] {
            chrono::DateTime::parse_from_rfc3339(stamp)
                .map_err(|_| "Invalid Profile timestamp.")?;
        }
        validate_data(&record.data).map_err(|error| {
            error.replace("Codex returned content", "The Profile contains content")
        })?;
        let mut allowed: std::collections::HashSet<&str> = record.data["sections"]
            .as_object()
            .ok_or("Invalid Profile sections.")?
            .keys()
            .map(String::as_str)
            .collect();
        allowed.extend(["summary", "notes"]);
        for section in record.data["customSections"]
            .as_array()
            .ok_or("Invalid custom sections.")?
        {
            allowed.insert(
                section["id"]
                    .as_str()
                    .ok_or("Invalid custom section identity.")?,
            );
        }
        let mut seen = std::collections::HashSet::new();
        for id in &record.section_order {
            if !allowed.contains(id.as_str()) || !seen.insert(id) {
                return Err("Invalid Profile section order.".into());
            }
        }
        Ok(())
    }

    fn read_file<T: serde::de::DeserializeOwned>(&self, name: &str) -> Result<Option<T>, String> {
        self.check_directory()?;
        let path = self.root.join(name);
        match fs::symlink_metadata(&path) {
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(format!("Couldn't access the saved Profile: {error}")),
            Ok(meta) if !meta.file_type().is_file() => {
                return Err("The saved Profile must be a regular file.".into())
            }
            _ => (),
        }
        let bytes =
            fs::read(path).map_err(|error| format!("Couldn't read the Profile: {error}"))?;
        let record = serde_json::from_slice(&bytes)
            .map_err(|_| "The saved Profile is unreadable. Its data was left intact.")?;
        Ok(Some(record))
    }

    pub fn list(&self) -> Result<ProfileCollection, String> {
        let collection = if let Some(collection) = self.read_file("profiles.json")? {
            collection
        } else {
            // Read the original singleton in place. The first successful write migrates
            // it atomically, leaving the original file intact as a recovery copy.
            let legacy: Option<ProfileRecord> = self.read_file("profile.json")?;
            ProfileCollection {
                version: 1,
                active_profile_id: legacy.as_ref().map(|profile| profile.id.clone()),
                profiles: legacy.into_iter().collect(),
            }
        };
        if collection.version != 1 {
            return Err(
                "These Profiles use an unsupported version. Their data was left intact.".into(),
            );
        }
        let mut seen = std::collections::HashSet::new();
        for record in &collection.profiles {
            Self::validate(record)?;
            if !seen.insert(&record.id) {
                return Err("The saved Profiles contain duplicate identities.".into());
            }
        }
        if collection.profiles.is_empty() {
            if collection.active_profile_id.is_some() {
                return Err("The saved Profile selection is invalid.".into());
            }
        } else if !collection
            .profiles
            .iter()
            .any(|profile| Some(&profile.id) == collection.active_profile_id.as_ref())
        {
            return Err("The saved Profile selection is invalid.".into());
        }
        Ok(collection)
    }

    pub fn load(&self) -> Result<Option<ProfileRecord>, String> {
        let collection = self.list()?;
        Ok(collection
            .profiles
            .into_iter()
            .find(|profile| Some(&profile.id) == collection.active_profile_id.as_ref()))
    }

    fn lock(&self) -> Result<File, String> {
        self.check_directory()?;
        fs::create_dir_all(&self.root)
            .map_err(|error| format!("Couldn't create Profile storage: {error}"))?;
        // A filesystem lock also serializes different app instances. Readers see atomic snapshots.
        let lock_path = self.root.join(".profile-lock");
        if let Ok(meta) = fs::symlink_metadata(&lock_path) {
            if !meta.file_type().is_file() {
                return Err("Profile storage lock is unavailable.".into());
            }
        }
        let lock = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(lock_path)
            .map_err(|error| format!("Couldn't lock Profile storage: {error}"))?;
        lock.lock()
            .map_err(|error| format!("Couldn't lock Profile storage: {error}"))?;
        Ok(lock)
    }

    fn publish(&self, collection: &ProfileCollection) -> Result<(), String> {
        let mut temporary =
            tempfile::NamedTempFile::new_in(&self.root).map_err(|error| error.to_string())?;
        let bytes = serde_json::to_vec_pretty(collection).map_err(|error| error.to_string())?;
        temporary
            .write_all(&bytes)
            .and_then(|_| temporary.as_file().sync_all())
            .map_err(|error| format!("Couldn't save the Profile: {error}"))?;
        let path = self.root.join("profiles.json");
        if !path.try_exists().map_err(|error| error.to_string())? {
            temporary
                .persist_noclobber(path)
                .map_err(|error| format!("Couldn't publish the Profile: {error}"))?;
        } else {
            temporary
                .persist(path)
                .map_err(|error| format!("Couldn't replace the saved Profile: {error}"))?;
        }
        if let Ok(directory) = File::open(&self.root) {
            let _ = directory.sync_all();
        }
        Ok(())
    }

    pub fn activate(&self, id: String) -> Result<ProfileCollection, String> {
        let _lock = self.lock()?;
        let mut collection = self.list()?;
        if !collection.profiles.iter().any(|profile| profile.id == id) {
            return Err(
                "This Profile is no longer available. Reload your profiles and try again.".into(),
            );
        }
        collection.active_profile_id = Some(id);
        self.publish(&collection)?;
        Ok(collection)
    }

    pub fn create(&self, candidate: ProfileRecord) -> Result<ProfileCollection, String> {
        Self::validate(&candidate)?;
        let _lock = self.lock()?;
        let mut collection = self.list()?;
        if let Some(existing) = collection
            .profiles
            .iter()
            .find(|profile| profile.id == candidate.id)
        {
            if existing == &candidate {
                return Ok(collection);
            }
            return Err("A different Profile already has this identity.".into());
        }
        collection.active_profile_id = Some(candidate.id.clone());
        collection.profiles.push(candidate);
        self.publish(&collection)?;
        Ok(collection)
    }

    pub fn save(
        &self,
        candidate: ProfileRecord,
        previous: Option<ProfileRecord>,
    ) -> Result<ProfileRecord, String> {
        Self::validate(&candidate)?;
        if let Some(ref previous) = previous {
            if candidate.id != previous.id || candidate.created_at != previous.created_at {
                return Err("The Profile identity and creation date cannot change.".into());
            }
        }
        let _lock = self.lock()?;
        let mut collection = self.list()?;
        let index = collection
            .profiles
            .iter()
            .position(|profile| profile.id == candidate.id);
        let existing = index.map(|index| &collection.profiles[index]);
        if existing == Some(&candidate) {
            return Ok(candidate);
        }
        if existing != previous.as_ref() || (previous.is_none() && !collection.profiles.is_empty())
        {
            return Err("This Profile changed elsewhere. Your draft has been kept. Reload the saved Profile before editing again.".into());
        }
        if let Some(index) = index {
            collection.profiles[index] = candidate.clone();
        } else {
            collection.active_profile_id = Some(candidate.id.clone());
            collection.profiles.push(candidate.clone());
        }
        self.publish(&collection)?;
        Ok(candidate)
    }

    pub fn delete(&self, previous: ProfileRecord) -> Result<ProfileCollection, String> {
        let _lock = self.lock()?;
        let mut collection = self.list()?;
        let index = collection
            .profiles
            .iter()
            .position(|profile| profile.id == previous.id)
            .ok_or("Profile not found.")?;
        if collection.profiles[index] != previous {
            return Err("This Profile changed elsewhere. Reload it before deleting.".into());
        }
        collection.profiles.remove(index);
        if collection.active_profile_id.as_ref() == Some(&previous.id) {
            collection.active_profile_id = collection
                .profiles
                .first()
                .map(|profile| profile.id.clone());
        }
        self.publish(&collection)?;
        Ok(collection)
    }
}
