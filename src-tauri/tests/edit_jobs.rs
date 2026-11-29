use jobmutt_lib::{
    codex::{Connection, GenerateRequest, Generator},
    edit_jobs::{EditJobService, SubmitEdit},
    edit_targets::EditTarget,
    resumes::{ResumeRecord, ResumeRepository},
};
use serde_json::{json, Value};
use std::sync::{atomic::AtomicBool, Arc};

struct Rewrite;
impl Generator for Rewrite {
    fn connection(&self) -> Result<Connection, String> {
        Ok(Connection::ready("test"))
    }
    fn login(&self) -> Result<String, String> {
        Err("Not needed".into())
    }
    fn generate(&self, _: GenerateRequest, _: &AtomicBool) -> Result<Value, String> {
        Ok(json!({"replacement": "Designed accessible tools with engineering partners."}))
    }
}

struct DateRewrite;
impl Generator for DateRewrite {
    fn connection(&self) -> Result<Connection, String> {
        Ok(Connection::ready("test"))
    }
    fn login(&self) -> Result<String, String> {
        Err("Not needed".into())
    }
    fn generate(&self, _: GenerateRequest, _: &AtomicBool) -> Result<Value, String> {
        Ok(json!({"replacement": {"start":"2020-01", "end":null, "present":true}}))
    }
}

#[test]
fn date_edits_preserve_the_canonical_derived_period_on_native_reopen() {
    let folder = tempfile::tempdir().unwrap();
    let resumes = Arc::new(ResumeRepository::new(folder.path().join("resumes")));
    let mut initial = record();
    initial.data["sections"]["experience"]["items"][0]["dates"] =
        json!({"start":"2022-01","end":null,"present":true});
    let original = resumes.create(initial).unwrap();
    let item = original.data["sections"]["experience"]["items"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let service = EditJobService::new(
        folder.path().join("jobs"),
        resumes.clone(),
        Arc::new(DateRewrite),
    )
    .unwrap();
    service
        .submit(SubmitEdit {
            id: uuid::Uuid::new_v4().to_string(),
            previous: original.clone(),
            instruction: "Started January 2020".into(),
            target: EditTarget {
                section_id: "experience".into(),
                item_id: Some(item),
                field: Some("dates".into()),
                ..Default::default()
            },
        })
        .unwrap();
    service.process_next().unwrap();
    assert_eq!(service.list().unwrap()[0].status, "succeeded");
    assert_eq!(
        resumes.open(&original.id).unwrap().data["sections"]["experience"]["items"][0]["period"],
        "Jan 2020 – Present"
    );
}

fn record() -> ResumeRecord {
    let data =
        serde_json::from_str(include_str!("../../tests/fixtures/upstream-sample.json")).unwrap();
    ResumeRecord {
        presentation: None,
        version: 2,
        id: "12345678-1234-4234-8234-123456789abc".into(),
        name: "Test resume".into(),
        created_at: "2026-10-08T12:00:00.000Z".into(),
        updated_at: "2026-10-08T12:00:00.000Z".into(),
        data,
    }
}

#[test]
fn accepted_bullet_edit_is_saved_once_and_restored_after_service_recreation() {
    let folder = tempfile::tempdir().unwrap();
    let resumes = Arc::new(ResumeRepository::new(folder.path().join("resumes")));
    let mut source = record();
    source.presentation = Some(json!({"renderer":"pdfkit","template":"single-column","version":1}));
    let original = resumes.create(source).unwrap();
    let item = original.data["sections"]["experience"]["items"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let service = EditJobService::new(
        folder.path().join("jobs"),
        resumes.clone(),
        Arc::new(Rewrite),
    )
    .unwrap();
    let request = SubmitEdit {
        id: "12345678-1234-4234-8234-123456789abd".into(),
        previous: original.clone(),
        instruction: "Make this concise".into(),
        target: EditTarget {
            section_id: "experience".into(),
            item_id: Some(item),
            bullet: Some(0),
            ..Default::default()
        },
    };
    let accepted = service.submit(request.clone()).unwrap();
    assert_eq!(accepted.status, "queued");
    assert_eq!(service.submit(request).unwrap().id, accepted.id);
    service.process_next().unwrap();
    let finished = service.list().unwrap().remove(0);
    assert_eq!(finished.status, "succeeded");
    let saved = resumes.open(&original.id).unwrap();
    assert_eq!(
        saved.data["sections"]["experience"]["items"][0]["bullets"][0],
        "Designed accessible tools with engineering partners."
    );
    let mut expected = original.data.clone();
    expected["sections"]["experience"]["items"][0]["bullets"][0] =
        json!("Designed accessible tools with engineering partners.");
    assert_eq!(saved.data, expected);
    assert_eq!(saved.presentation, original.presentation);
    drop(service);
    let restored = EditJobService::new(
        folder.path().join("jobs"),
        resumes.clone(),
        Arc::new(Rewrite),
    )
    .unwrap();
    assert_eq!(restored.list().unwrap()[0].status, "succeeded");
    assert!(!restored.process_next().unwrap());
    restored.undo(&accepted.id).unwrap();
    assert_eq!(resumes.open(&original.id).unwrap().data, original.data);
    assert_eq!(
        resumes.open(&original.id).unwrap().presentation,
        original.presentation
    );
}

#[test]
fn queued_edits_and_undo_do_not_overwrite_newer_manual_changes() {
    let folder = tempfile::tempdir().unwrap();
    let resumes = Arc::new(ResumeRepository::new(folder.path().join("resumes")));
    let original = resumes.create(record()).unwrap();
    let service = EditJobService::new(
        folder.path().join("jobs"),
        resumes.clone(),
        Arc::new(Rewrite),
    )
    .unwrap();
    let target = EditTarget {
        section_id: "experience".into(),
        item_id: original.data["sections"]["experience"]["items"][0]["id"]
            .as_str()
            .map(str::to_owned),
        bullet: Some(0),
        ..Default::default()
    };
    let request = SubmitEdit {
        id: uuid::Uuid::new_v4().to_string(),
        previous: original.clone(),
        instruction: "Make concise".into(),
        target: target.clone(),
    };
    service.submit(request).unwrap();
    let mut manual = original.clone();
    manual.name = "Manual change".into();
    let manual = resumes.save(manual, original.clone(), false).unwrap();
    service.process_next().unwrap();
    assert_eq!(service.list().unwrap()[0].status, "conflicted");
    assert_eq!(resumes.open(&original.id).unwrap(), manual);
    let accepted = service
        .submit(SubmitEdit {
            id: uuid::Uuid::new_v4().to_string(),
            previous: manual.clone(),
            instruction: "Make concise".into(),
            target,
        })
        .unwrap();
    service.process_next().unwrap();
    let generated = resumes.open(&manual.id).unwrap();
    let mut newer = generated.clone();
    newer.name = "Newer manual change".into();
    let newer = resumes.save(newer, generated, false).unwrap();
    assert!(service
        .undo(&accepted.id)
        .unwrap_err()
        .contains("changed elsewhere"));
    assert_eq!(resumes.open(&manual.id).unwrap(), newer);
}

struct Controlled {
    started: std::sync::Mutex<Option<std::sync::mpsc::Sender<()>>>,
    released: std::sync::Mutex<std::sync::mpsc::Receiver<()>>,
}
impl Generator for Controlled {
    fn connection(&self) -> Result<Connection, String> {
        Ok(Connection::ready("test"))
    }
    fn login(&self) -> Result<String, String> {
        Err("Not needed".into())
    }
    fn generate(&self, _: GenerateRequest, _: &AtomicBool) -> Result<Value, String> {
        self.started
            .lock()
            .unwrap()
            .take()
            .unwrap()
            .send(())
            .unwrap();
        self.released.lock().unwrap().recv().unwrap();
        Ok(json!({"replacement":"A late result must never be saved."}))
    }
}

#[test]
fn cancellation_acknowledged_during_inference_prevents_late_publication() {
    let folder = tempfile::tempdir().unwrap();
    let resumes = Arc::new(ResumeRepository::new(folder.path().join("resumes")));
    let original = resumes.create(record()).unwrap();
    let (started_tx, started_rx) = std::sync::mpsc::channel();
    let (released_tx, released_rx) = std::sync::mpsc::channel();
    let generator = Arc::new(Controlled {
        started: std::sync::Mutex::new(Some(started_tx)),
        released: std::sync::Mutex::new(released_rx),
    });
    let service = Arc::new(
        EditJobService::new(folder.path().join("jobs"), resumes.clone(), generator).unwrap(),
    );
    let accepted = service
        .submit(SubmitEdit {
            id: uuid::Uuid::new_v4().to_string(),
            previous: original.clone(),
            instruction: "Make concise".into(),
            target: EditTarget {
                section_id: "experience".into(),
                item_id: original.data["sections"]["experience"]["items"][0]["id"]
                    .as_str()
                    .map(str::to_owned),
                bullet: Some(0),
                ..Default::default()
            },
        })
        .unwrap();
    let worker = service.clone();
    let handle = std::thread::spawn(move || worker.process_next().unwrap());
    started_rx
        .recv_timeout(std::time::Duration::from_secs(5))
        .unwrap();
    assert_eq!(service.cancel(&accepted.id).unwrap().status, "cancelled");
    released_tx.send(()).unwrap();
    handle.join().unwrap();
    assert_eq!(service.list().unwrap()[0].status, "cancelled");
    assert_eq!(resumes.open(&original.id).unwrap(), original);
}

struct Invalid;
impl Generator for Invalid {
    fn connection(&self) -> Result<Connection, String> {
        Ok(Connection::ready("test"))
    }
    fn login(&self) -> Result<String, String> {
        Err("Not needed".into())
    }
    fn generate(&self, _: GenerateRequest, _: &AtomicBool) -> Result<Value, String> {
        Ok(json!({"replacement":"<b>Injected markup</b>"}))
    }
}
#[test]
fn invalid_bullet_output_fails_without_mutating_the_document() {
    let folder = tempfile::tempdir().unwrap();
    let resumes = Arc::new(ResumeRepository::new(folder.path().join("resumes")));
    let original = resumes.create(record()).unwrap();
    let service = EditJobService::new(
        folder.path().join("jobs"),
        resumes.clone(),
        Arc::new(Invalid),
    )
    .unwrap();
    service
        .submit(SubmitEdit {
            id: uuid::Uuid::new_v4().to_string(),
            previous: original.clone(),
            instruction: "Make concise".into(),
            target: EditTarget {
                section_id: "experience".into(),
                item_id: original.data["sections"]["experience"]["items"][0]["id"]
                    .as_str()
                    .map(str::to_owned),
                bullet: Some(0),
                ..Default::default()
            },
        })
        .unwrap();
    service.process_next().unwrap();
    assert_eq!(service.list().unwrap()[0].status, "failed");
    assert_eq!(resumes.open(&original.id).unwrap(), original);
}

#[test]
fn restart_reconciles_a_published_journal_without_reapplying_the_change() {
    let folder = tempfile::tempdir().unwrap();
    let resumes = Arc::new(ResumeRepository::new(folder.path().join("resumes")));
    let original = resumes.create(record()).unwrap();
    let root = folder.path().join("jobs");
    let service = EditJobService::new(root.clone(), resumes.clone(), Arc::new(Rewrite)).unwrap();
    let accepted = service
        .submit(SubmitEdit {
            id: uuid::Uuid::new_v4().to_string(),
            previous: original.clone(),
            instruction: "Make concise".into(),
            target: EditTarget {
                section_id: "experience".into(),
                item_id: original.data["sections"]["experience"]["items"][0]["id"]
                    .as_str()
                    .map(str::to_owned),
                bullet: Some(0),
                ..Default::default()
            },
        })
        .unwrap();
    service.process_next().unwrap();
    let saved = resumes.open(&original.id).unwrap();
    let mut journal = service.list().unwrap().remove(0);
    journal.status = "saving".into();
    std::fs::write(
        root.join(format!("{}.json", accepted.id)),
        serde_json::to_vec(&journal).unwrap(),
    )
    .unwrap();
    drop(service);
    let restored = EditJobService::new(root, resumes.clone(), Arc::new(Rewrite)).unwrap();
    assert_eq!(restored.list().unwrap()[0].status, "succeeded");
    assert!(!restored.process_next().unwrap());
    assert_eq!(resumes.open(&original.id).unwrap(), saved);
}

struct ScopedRewrite;
impl Generator for ScopedRewrite {
    fn connection(&self) -> Result<Connection, String> {
        Ok(Connection::ready("test"))
    }
    fn login(&self) -> Result<String, String> {
        Err("Not needed".into())
    }
    fn generate(&self, request: GenerateRequest, _: &AtomicBool) -> Result<Value, String> {
        let mut content = request.content;
        if content.is_string() {
            content = json!("Revised selected text & preserved siblings.");
        } else if content.get("items").is_some() {
            content["items"][0]["bullets"][0] = json!("Revised selected achievement.");
        } else {
            content["bullets"][0] = json!("Revised selected achievement.");
        }
        Ok(json!({"replacement":content}))
    }
}
#[test]
fn entry_section_role_custom_section_and_rich_units_preserve_sibling_data() {
    let mut source = record();
    let parent = source.data["sections"]["experience"]["items"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    source.data["sections"]["experience"]["items"][0]["roles"] = json!([
        {"id":"role-one","position":"Designer","period":"2020","bullets":["Original first role."]},
        {"id":"role-two","position":"Engineer","period":"2021","bullets":["Original second role."]}]);
    let mut custom = source.data["sections"]["experience"].clone();
    custom["id"] = json!("custom-work");
    custom["type"] = json!("experience");
    source.data["customSections"]
        .as_array_mut()
        .unwrap()
        .push(custom);
    let custom_pointer = format!(
        "/customSections/{}/items/0/bullets/0",
        source.data["customSections"].as_array().unwrap().len() - 1
    );
    let cases = [
        (
            EditTarget {
                section_id: "experience".into(),
                item_id: Some(parent.clone()),
                ..Default::default()
            },
            "/sections/experience/items/0/bullets/0",
        ),
        (
            EditTarget {
                section_id: "experience".into(),
                ..Default::default()
            },
            "/sections/experience/items/0/bullets/0",
        ),
        (
            EditTarget {
                section_id: "experience".into(),
                item_id: Some(parent.clone()),
                role_id: Some("role-one".into()),
                ..Default::default()
            },
            "/sections/experience/items/0/roles/0/bullets/0",
        ),
        (
            EditTarget {
                section_id: "custom-work".into(),
                item_id: Some(parent),
                ..Default::default()
            },
            custom_pointer.as_str(),
        ),
        (
            EditTarget {
                section_id: "summary".into(),
                field: Some("content".into()),
                rich_path: Some(vec![0]),
                ..Default::default()
            },
            "/summary/content",
        ),
    ];
    for (target, pointer) in cases {
        let folder = tempfile::tempdir().unwrap();
        let resumes = Arc::new(ResumeRepository::new(folder.path().join("resumes")));
        let original = resumes.create(source.clone()).unwrap();
        let service = EditJobService::new(
            folder.path().join("jobs"),
            resumes.clone(),
            Arc::new(ScopedRewrite),
        )
        .unwrap();
        service
            .submit(SubmitEdit {
                id: uuid::Uuid::new_v4().to_string(),
                previous: original.clone(),
                instruction: "Improve wording".into(),
                target,
            })
            .unwrap();
        service.process_next().unwrap();
        let job = service.list().unwrap().remove(0);
        assert_eq!(job.status, "succeeded", "{:?}", job.error);
        let saved = resumes.open(&original.id).unwrap();
        let mut expected = original.data.clone();
        *expected.pointer_mut(pointer).unwrap() = saved.data.pointer(pointer).unwrap().clone();
        assert_ne!(saved.data.pointer(pointer), original.data.pointer(pointer));
        assert_eq!(saved.data, expected);
    }
}

struct WhitespaceRewrite;
impl Generator for WhitespaceRewrite {
    fn connection(&self) -> Result<Connection, String> {
        Ok(Connection::ready("test"))
    }
    fn login(&self) -> Result<String, String> {
        Err("Not needed".into())
    }
    fn generate(&self, _: GenerateRequest, _: &AtomicBool) -> Result<Value, String> {
        Ok(json!({"replacement":"  Canonical bullet text.  "}))
    }
}
#[test]
fn changed_bullets_are_canonical_and_retries_have_atomic_linked_identity() {
    let folder = tempfile::tempdir().unwrap();
    let resumes = Arc::new(ResumeRepository::new(folder.path().join("resumes")));
    let original = resumes.create(record()).unwrap();
    let service = EditJobService::new(
        folder.path().join("jobs"),
        resumes.clone(),
        Arc::new(WhitespaceRewrite),
    )
    .unwrap();
    let request = SubmitEdit {
        id: uuid::Uuid::new_v4().to_string(),
        previous: original.clone(),
        instruction: "Improve wording".into(),
        target: EditTarget {
            section_id: "experience".into(),
            item_id: original.data["sections"]["experience"]["items"][0]["id"]
                .as_str()
                .map(str::to_owned),
            bullet: Some(0),
            ..Default::default()
        },
    };
    let first = service.submit(request.clone()).unwrap();
    service.cancel(&first.id).unwrap();
    let retry_id = uuid::Uuid::new_v4().to_string();
    let retry = service.retry(&first.id, retry_id.clone()).unwrap();
    assert_eq!(retry.retry_of.as_deref(), Some(first.id.as_str()));
    assert_eq!(service.retry(&first.id, retry_id).unwrap().id, retry.id);
    assert!(retry.sequence > first.sequence);
    service.process_next().unwrap();
    let saved = resumes.open(&original.id).unwrap();
    assert_eq!(
        saved.data["sections"]["experience"]["items"][0]["bullets"][0],
        "Canonical bullet text."
    );
    assert_eq!(service.list().unwrap()[0].status, "cancelled");
    service
        .submit(SubmitEdit {
            id: uuid::Uuid::new_v4().to_string(),
            previous: saved,
            ..request
        })
        .unwrap();
}

#[test]
fn equal_timestamps_execute_in_acceptance_order_and_interrupted_runs_are_not_replayed() {
    let folder = tempfile::tempdir().unwrap();
    let resumes = Arc::new(ResumeRepository::new(folder.path().join("resumes")));
    let original = resumes.create(record()).unwrap();
    let root = folder.path().join("jobs");
    let service = EditJobService::new(root.clone(), resumes.clone(), Arc::new(Rewrite)).unwrap();
    let target = EditTarget {
        section_id: "experience".into(),
        item_id: original.data["sections"]["experience"]["items"][0]["id"]
            .as_str()
            .map(str::to_owned),
        bullet: Some(0),
        ..Default::default()
    };
    let mut first = service
        .submit(SubmitEdit {
            id: "ffffffff-ffff-4fff-8fff-ffffffffffff".into(),
            previous: original.clone(),
            target: target.clone(),
            instruction: "First edit".into(),
        })
        .unwrap();
    let mut second = service
        .submit(SubmitEdit {
            id: "00000000-0000-4000-8000-000000000000".into(),
            previous: original.clone(),
            target,
            instruction: "Second edit".into(),
        })
        .unwrap();
    first.created_at = "2026-10-08T12:00:00.000Z".into();
    second.created_at = first.created_at.clone();
    for job in [&first, &second] {
        std::fs::write(
            root.join(format!("{}.json", job.id)),
            serde_json::to_vec(job).unwrap(),
        )
        .unwrap();
    }
    drop(service);
    let restored = EditJobService::new(root.clone(), resumes.clone(), Arc::new(Rewrite)).unwrap();
    restored.process_next().unwrap();
    restored.process_next().unwrap();
    let jobs = restored.list().unwrap();
    assert_eq!(jobs[0].id, first.id);
    assert_eq!(jobs[0].status, "succeeded");
    assert_eq!(jobs[1].status, "conflicted");
    drop(restored);
    let saved = resumes.open(&original.id).unwrap();
    second.previous = saved.clone();
    second.status = "running".into();
    std::fs::write(
        root.join(format!("{}.json", second.id)),
        serde_json::to_vec(&second).unwrap(),
    )
    .unwrap();
    let interrupted = EditJobService::new(root, resumes.clone(), Arc::new(Rewrite)).unwrap();
    assert_eq!(interrupted.list().unwrap()[1].status, "interrupted");
    assert!(!interrupted.process_next().unwrap());
    assert_eq!(resumes.open(&original.id).unwrap(), saved);
}

struct ArrayRewrite;
impl Generator for ArrayRewrite {
    fn connection(&self) -> Result<Connection, String> {
        Ok(Connection::ready("test"))
    }
    fn login(&self) -> Result<String, String> {
        Err("Not needed".into())
    }
    fn generate(&self, request: GenerateRequest, _: &AtomicBool) -> Result<Value, String> {
        let mut content = request.content;
        if let Some(bullets) = content.as_array_mut() {
            bullets[0] = json!("\u{feff}  Canonical whole-array bullet.  \u{feff}");
        } else if request.instruction.starts_with("Remove") {
            let mut added = content["items"][0].clone();
            added["id"] = json!("");
            content["items"].as_array_mut().unwrap().push(added);
        } else {
            content["items"].as_array_mut().unwrap().clear();
        }
        Ok(json!({"replacement":content}))
    }
}
#[test]
fn whole_bullet_arrays_normalize_and_bullet_requests_cannot_delete_entries_or_design() {
    let folder = tempfile::tempdir().unwrap();
    let resumes = Arc::new(ResumeRepository::new(folder.path().join("resumes")));
    let original = resumes.create(record()).unwrap();
    let service = EditJobService::new(
        folder.path().join("jobs"),
        resumes.clone(),
        Arc::new(ArrayRewrite),
    )
    .unwrap();
    let item = original.data["sections"]["experience"]["items"][0]["id"]
        .as_str()
        .map(str::to_owned);
    service
        .submit(SubmitEdit {
            id: uuid::Uuid::new_v4().to_string(),
            previous: original.clone(),
            instruction: "Rewrite these bullets".into(),
            target: EditTarget {
                section_id: "experience".into(),
                item_id: item,
                field: Some("bullets".into()),
                ..Default::default()
            },
        })
        .unwrap();
    service.process_next().unwrap();
    let saved = resumes.open(&original.id).unwrap();
    assert_eq!(
        service.list().unwrap().last().unwrap().status,
        "succeeded",
        "{:?}",
        service.list().unwrap().last().unwrap().error
    );
    assert_eq!(
        saved.data["sections"]["experience"]["items"][0]["bullets"][0],
        "Canonical whole-array bullet."
    );
    for instruction in ["Add a bullet", "Add a job", "Remove a job"] {
        service
            .submit(SubmitEdit {
                id: uuid::Uuid::new_v4().to_string(),
                previous: saved.clone(),
                instruction: instruction.into(),
                target: EditTarget {
                    section_id: "experience".into(),
                    ..Default::default()
                },
            })
            .unwrap();
        service.process_next().unwrap();
        assert_eq!(service.list().unwrap().last().unwrap().status, "failed");
        assert_eq!(resumes.open(&saved.id).unwrap(), saved);
    }
    for (section, field) in [
        ("summary", "startOnNewPage"),
        ("skills", "layout"),
        ("skills", "keywordLayout"),
    ] {
        assert!(service
            .submit(SubmitEdit {
                id: uuid::Uuid::new_v4().to_string(),
                previous: saved.clone(),
                instruction: "Change design".into(),
                target: EditTarget {
                    section_id: section.into(),
                    field: Some(field.into()),
                    ..Default::default()
                }
            })
            .is_err());
    }
}
