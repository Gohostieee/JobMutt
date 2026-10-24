use jobmutt_lib::profile::{ProfileRecord, ProfileRepository};
use serde_json::json;

fn profile() -> ProfileRecord {
    ProfileRecord {
        version: 1,
        id: "00000000-0000-4000-8000-000000000004".into(),
        created_at: "2026-10-24T12:00:00.000Z".into(),
        updated_at: "2026-10-24T12:00:00.000Z".into(),
        section_order: vec!["experience".into()],
        data: serde_json::from_str(include_str!("../../tests/fixtures/upstream-sample.json"))
            .unwrap(),
    }
}

#[test]
fn profile_survives_repository_restart_and_rejects_stale_writes() {
    let root = tempfile::tempdir().unwrap();
    let repository = ProfileRepository::new(root.path().into());
    assert_eq!(repository.load().unwrap(), None);
    let first = profile();
    assert_eq!(repository.save(first.clone(), None).unwrap(), first);
    let restarted = ProfileRepository::new(root.path().into());
    assert_eq!(restarted.load().unwrap(), Some(first.clone()));
    let mut next = first.clone();
    next.data["basics"]["name"] = json!("Updated name");
    restarted.save(next.clone(), Some(first.clone())).unwrap();
    assert_eq!(
        restarted.save(next.clone(), Some(first.clone())).unwrap(),
        next
    );
    let mut stale = first.clone();
    stale.data["basics"]["name"] = json!("Stale name");
    assert!(repository
        .save(stale, Some(first))
        .unwrap_err()
        .contains("changed elsewhere"));
    assert_eq!(restarted.load().unwrap(), Some(next));
}

#[test]
fn malformed_and_unsupported_records_are_never_replaced_with_a_new_profile() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("profile.json");
    let repository = ProfileRepository::new(root.path().into());
    for bytes in [b"{broken".to_vec(), {
        let mut future = profile();
        future.version = 99;
        serde_json::to_vec(&future).unwrap()
    }] {
        std::fs::write(&path, &bytes).unwrap();
        assert!(repository.load().is_err());
        assert!(repository.save(profile(), None).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), bytes);
    }
}

#[test]
fn native_validation_rejects_bodies_invalid_dates_and_unrelated_malformed_fields() {
    let root = tempfile::tempdir().unwrap();
    let repository = ProfileRepository::new(root.path().into());
    let good = profile();
    repository.save(good.clone(), None).unwrap();
    let mut body = good.clone();
    body.data["sections"]["experience"]["items"][0]["description"] = json!("Not a bullet array");
    let mut bad_bullet = good.clone();
    bad_bullet.data["sections"]["experience"]["items"][0]["bullets"] = json!(["<b>HTML</b>"]);
    let mut date = good.clone();
    date.data["sections"]["education"]["items"][0]["dates"] =
        json!({"start":"2024-99","end":null,"present":false});
    let mut malformed = good.clone();
    malformed.data["basics"]["email"] = json!(42);
    let mut unknown_section = good.clone();
    unknown_section.section_order.push("does-not-exist".into());
    for invalid in [body, bad_bullet, date, malformed, unknown_section] {
        assert!(repository.save(invalid, Some(good.clone())).is_err());
        assert_eq!(repository.load().unwrap(), Some(good.clone()));
    }
}

#[test]
fn creation_is_idempotent_and_concurrent_app_instances_cannot_both_overwrite_a_snapshot() {
    use std::sync::{Arc, Barrier};
    let root = tempfile::tempdir().unwrap();
    let original = profile();
    let repository = ProfileRepository::new(root.path().into());
    repository.save(original.clone(), None).unwrap();
    assert_eq!(repository.save(original.clone(), None).unwrap(), original);
    let barrier = Arc::new(Barrier::new(2));
    let tasks: Vec<_> = ["First writer", "Second writer"]
        .into_iter()
        .map(|name| {
            let path = root.path().to_path_buf();
            let previous = original.clone();
            let barrier = barrier.clone();
            std::thread::spawn(move || {
                let repository = ProfileRepository::new(path);
                let mut candidate = previous.clone();
                candidate.data["basics"]["name"] = json!(name);
                barrier.wait();
                repository.save(candidate, Some(previous))
            })
        })
        .collect();
    let results: Vec<_> = tasks.into_iter().map(|task| task.join().unwrap()).collect();
    assert_eq!(results.iter().filter(|result| result.is_ok()).count(), 1);
    let winner = results.into_iter().find_map(Result::ok).unwrap();
    assert_eq!(repository.load().unwrap(), Some(winner));
}

#[test]
fn storage_directory_failures_and_identity_changes_preserve_saved_data() {
    let root = tempfile::tempdir().unwrap();
    let blocked = root.path().join("blocked");
    std::fs::write(&blocked, b"leave this file intact").unwrap();
    let repository = ProfileRepository::new(blocked.clone());
    assert!(repository.load().is_err());
    assert!(repository.save(profile(), None).is_err());
    assert_eq!(std::fs::read(blocked).unwrap(), b"leave this file intact");
    let repository = ProfileRepository::new(root.path().join("normal"));
    let original = profile();
    repository.save(original.clone(), None).unwrap();
    let mut changed = original.clone();
    changed.id = uuid::Uuid::new_v4().to_string();
    assert!(repository.save(changed, Some(original.clone())).is_err());
    assert_eq!(repository.load().unwrap(), Some(original));
}

#[cfg(windows)]
#[test]
fn atomic_replacement_failure_preserves_previous_bytes_and_retry_succeeds() {
    use std::os::windows::fs::OpenOptionsExt;
    let root = tempfile::tempdir().unwrap();
    let repository = ProfileRepository::new(root.path().into());
    let original = profile();
    repository.save(original.clone(), None).unwrap();
    let path = root.path().join("profile.json");
    let bytes = std::fs::read(&path).unwrap();
    // Permit reads/writes, but deny replacement until this real Windows handle closes.
    let held = std::fs::OpenOptions::new()
        .read(true)
        .share_mode(3)
        .open(&path)
        .unwrap();
    let mut next = original.clone();
    next.data["basics"]["name"] = json!("A later edit");
    assert!(repository
        .save(next.clone(), Some(original.clone()))
        .unwrap_err()
        .contains("replace"));
    assert_eq!(std::fs::read(&path).unwrap(), bytes);
    drop(held);
    assert_eq!(repository.save(next.clone(), Some(original)).unwrap(), next);
}
