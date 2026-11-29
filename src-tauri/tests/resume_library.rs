use jobmutt_lib::resumes::{ResumeRecord, ResumeRepository};
use std::fs;

fn sample(id: &str, name: &str) -> ResumeRecord {
    ResumeRecord {
        presentation: None,
        version: 2,
        id: id.into(),
        name: name.into(),
        created_at: "2026-10-08T12:00:00.000Z".into(),
        updated_at: "2026-10-08T12:00:00.000Z".into(),
        data: serde_json::from_str(include_str!("../../tests/fixtures/upstream-sample.json"))
            .unwrap(),
    }
}

#[test]
fn corrupt_and_unsupported_files_are_reported_without_changing_them() {
    let isolated = tempfile::tempdir().unwrap();
    let repository = ResumeRepository::new(isolated.path().into());
    let good = sample("00000000-0000-4000-8000-000000000001", "Saved resume");
    repository.create(good.clone()).unwrap();
    let corrupt = isolated
        .path()
        .join("00000000-0000-4000-8000-000000000002.json");
    fs::write(&corrupt, b"{broken").unwrap();
    let mut unsupported = sample("00000000-0000-4000-8000-000000000003", "Future version");
    unsupported.version = 99;
    let future = isolated.path().join(format!("{}.json", unsupported.id));
    let future_bytes = serde_json::to_vec(&unsupported).unwrap();
    fs::write(&future, &future_bytes).unwrap();
    fs::write(isolated.path().join(".interrupted.pending"), b"{incomplete").unwrap();
    let listing = repository.list().unwrap();
    assert_eq!(listing.records, vec![good]);
    assert_eq!(listing.warnings.len(), 2);
    assert_eq!(fs::read(corrupt).unwrap(), b"{broken");
    assert_eq!(fs::read(future).unwrap(), future_bytes);
}

#[test]
fn creation_retries_reconcile_and_never_overwrite_another_resume() {
    let isolated = tempfile::tempdir().unwrap();
    let repository = ResumeRepository::new(isolated.path().into());
    let record = sample("00000000-0000-4000-8000-000000000001", "Saved resume");
    repository.create(record.clone()).unwrap();
    assert_eq!(repository.create(record.clone()).unwrap(), record);
    let mut conflicting = record.clone();
    conflicting.name = "Different content".into();
    assert!(repository
        .create(conflicting)
        .unwrap_err()
        .contains("not overwritten"));
    assert_eq!(repository.open(&record.id).unwrap(), record);
    assert_eq!(repository.list().unwrap().records.len(), 1);
    assert_eq!(fs::read_dir(isolated.path()).unwrap().count(), 1);
}

#[test]
fn directory_failures_are_not_empty_libraries_and_creation_cannot_appear_successful() {
    let isolated = tempfile::tempdir().unwrap();
    let root = isolated.path().join("blocked");
    fs::write(&root, b"preserve me").unwrap();
    let repository = ResumeRepository::new(root.clone());
    assert!(repository.list().is_err());
    assert!(repository
        .create(sample("00000000-0000-4000-8000-000000000001", "Resume"))
        .is_err());
    assert_eq!(fs::read(root).unwrap(), b"preserve me");
}

#[test]
fn missing_files_and_invalid_identities_fail_without_touching_other_files() {
    let isolated = tempfile::tempdir().unwrap();
    let repository = ResumeRepository::new(isolated.path().join("resumes"));
    let record = sample("00000000-0000-4000-8000-000000000001", "Resume");
    repository.create(record.clone()).unwrap();
    assert!(repository.open("../outside").is_err());
    assert!(repository.create(sample("../outside", "Resume")).is_err());
    fs::remove_file(isolated.path().join(format!("resumes/{}.json", record.id))).unwrap();
    assert!(repository.open(&record.id).is_err());
    assert!(repository.list().unwrap().records.is_empty());
}

#[test]
fn resumes_can_be_created_opened_and_reopened_after_restart() {
    let isolated = tempfile::tempdir().unwrap();
    let root = isolated.path().join("resumes");
    let repository = ResumeRepository::new(root.clone());
    assert!(repository.list().unwrap().records.is_empty());
    let first = sample("00000000-0000-4000-8000-000000000001", "Avery's resume");
    let second = sample("00000000-0000-4000-8000-000000000002", "Jordan's resume");
    assert_eq!(repository.create(first.clone()).unwrap(), first);
    assert_eq!(repository.open(&first.id).unwrap(), first);
    repository.create(second.clone()).unwrap();
    drop(repository);
    let restarted = ResumeRepository::new(root);
    assert_eq!(restarted.list().unwrap().records.len(), 2);
    assert_eq!(restarted.open(&first.id).unwrap(), first);
    assert_eq!(restarted.open(&second.id).unwrap(), second);
}

#[test]
fn pdfkit_presentation_survives_creation_retries_and_reopening() {
    for template in ["single-column", "classic-serif"] {
        let isolated = tempfile::tempdir().unwrap();
        let repository = ResumeRepository::new(isolated.path().into());
        let mut value = serde_json::to_value(sample(
            "00000000-0000-4000-8000-000000000008",
            "Profile resume",
        ))
        .unwrap();
        value["presentation"] =
            serde_json::json!({"renderer":"pdfkit","template":template,"version":1});
        let record: ResumeRecord = serde_json::from_value(value.clone()).unwrap();
        repository.create(record.clone()).unwrap();
        repository.create(record.clone()).unwrap();
        let reopened = ResumeRepository::new(isolated.path().into())
            .open(&record.id)
            .unwrap();
        assert_eq!(serde_json::to_value(reopened).unwrap(), value);
        assert_eq!(repository.list().unwrap().records.len(), 1);
    }
}

#[test]
fn unsupported_presentation_is_rejected_and_legacy_records_stay_unchanged() {
    let isolated = tempfile::tempdir().unwrap();
    let repository = ResumeRepository::new(isolated.path().into());
    let legacy = sample("00000000-0000-4000-8000-000000000009", "Existing resume");
    repository.create(legacy.clone()).unwrap();
    let before = fs::read(isolated.path().join(format!("{}.json", legacy.id))).unwrap();
    assert!(serde_json::to_value(repository.open(&legacy.id).unwrap())
        .unwrap()
        .get("presentation")
        .is_none());
    assert_eq!(
        fs::read(isolated.path().join(format!("{}.json", legacy.id))).unwrap(),
        before
    );
    let mut invalid = legacy.clone();
    invalid.presentation =
        Some(serde_json::json!({"renderer":"pdfkit","template":"single-column","version":99}));
    assert!(repository
        .save(invalid, legacy.clone(), false)
        .unwrap_err()
        .contains("unsupported presentation"));
    assert_eq!(repository.open(&legacy.id).unwrap(), legacy);
}

#[test]
fn legacy_migration_preserves_original_bytes_and_reopens_after_restart() {
    let isolated = tempfile::tempdir().unwrap();
    let repository = ResumeRepository::new(isolated.path().into());
    let converted = sample("00000000-0000-4000-8000-000000000001", "Resume");
    let mut legacy = converted.clone();
    legacy.version = 1;
    legacy.data =
        serde_json::from_str(include_str!("../../tests/fixtures/legacy-sample.json")).unwrap();
    let bytes = serde_json::to_vec_pretty(&legacy).unwrap();
    let path = isolated.path().join(format!("{}.json", legacy.id));
    fs::write(&path, &bytes).unwrap();
    assert_eq!(repository.open(&legacy.id).unwrap(), legacy);
    assert_eq!(
        repository
            .save(converted.clone(), legacy.clone(), true)
            .unwrap(),
        converted
    );
    let backup = isolated
        .path()
        .join("backups-v1")
        .join(format!("{}.json", legacy.id));
    assert_eq!(fs::read(&backup).unwrap(), bytes);
    assert_eq!(
        repository.save(converted.clone(), legacy, true).unwrap(),
        converted
    );
    let restarted = ResumeRepository::new(isolated.path().into());
    assert_eq!(restarted.open(&converted.id).unwrap(), converted);
    assert_eq!(restarted.list().unwrap().records.len(), 1);
}

#[test]
fn save_rejects_stale_edits_and_legacy_bodies_without_replacing_saved_content() {
    let isolated = tempfile::tempdir().unwrap();
    let repository = ResumeRepository::new(isolated.path().into());
    let original = sample("00000000-0000-4000-8000-000000000001", "Resume");
    repository.create(original.clone()).unwrap();
    let mut updated = original.clone();
    updated.name = "Updated".into();
    repository
        .save(updated.clone(), original.clone(), false)
        .unwrap();
    let mut stale = original.clone();
    stale.name = "Stale".into();
    assert!(repository
        .save(stale, original, false)
        .unwrap_err()
        .contains("changed elsewhere"));
    let mut invalid = updated.clone();
    invalid.data["sections"]["experience"]["items"][0]["description"] =
        serde_json::json!("Free text");
    assert!(repository.save(invalid, updated.clone(), false).is_err());
    assert_eq!(repository.open(&updated.id).unwrap(), updated);
}
