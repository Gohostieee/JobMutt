use jobmutt_lib::{
    codex::{CodexGenerator, Generator},
    edit_jobs::{EditJobService, SubmitEdit},
    edit_targets::EditTarget,
    resumes::{ResumeRecord, ResumeRepository},
};
use serde_json::Value;
use std::sync::Arc;

#[test]
#[ignore = "Uses the local Codex account for an isolated fictional resume edit"]
fn local_codex_saves_one_targeted_edit_and_restores_its_receipt() {
    let folder = tempfile::tempdir().unwrap();
    let generator = Arc::new(CodexGenerator::new(folder.path().join("work")));
    let connection = generator.connection().unwrap();
    assert_eq!(connection.status, "ready", "{}", connection.message);
    println!(
        "Codex connection ready; model={}",
        connection.model.unwrap_or_default()
    );
    let resumes = Arc::new(ResumeRepository::new(folder.path().join("resumes")));
    let original = resumes
        .create(ResumeRecord {
            presentation: None,
            version: 2,
            id: uuid::Uuid::new_v4().to_string(),
            name: "Fictional live test".into(),
            created_at: "2026-10-08T12:00:00.000Z".into(),
            updated_at: "2026-10-08T12:00:00.000Z".into(),
            data: serde_json::from_str::<Value>(include_str!(
                "../../tests/fixtures/upstream-sample.json"
            ))
            .unwrap(),
        })
        .unwrap();
    let target = EditTarget {
        section_id: "experience".into(),
        item_id: original.data["sections"]["experience"]["items"][0]["id"]
            .as_str()
            .map(str::to_owned),
        bullet: Some(0),
        ..Default::default()
    };
    let service = EditJobService::new(
        folder.path().join("jobs"),
        resumes.clone(),
        generator.clone(),
    )
    .unwrap();
    service.submit(SubmitEdit { id: uuid::Uuid::new_v4().to_string(), previous: original.clone(), target, instruction: "Replace this bullet with exactly: Collaborated with engineers to build accessible tools.".into() }).unwrap();
    service.process_next().unwrap();
    let job = service.list().unwrap().remove(0);
    assert_eq!(job.status, "succeeded", "{:?}", job.error);
    let mut expected = original.data.clone();
    expected["sections"]["experience"]["items"][0]["bullets"][0] =
        serde_json::json!("Collaborated with engineers to build accessible tools.");
    assert_eq!(resumes.open(&original.id).unwrap().data, expected);
    drop(service);
    let restored = EditJobService::new(folder.path().join("jobs"), resumes, generator).unwrap();
    assert_eq!(restored.list().unwrap()[0].status, "succeeded");
    println!("Live targeted edit, unrelated-content preservation, and restarted receipt passed.");
}

#[test]
#[ignore = "Uses the connected Codex CLI account for a synthetic resume import"]
fn local_codex_imports_a_resume_into_a_complete_profile() {
    use jobmutt_lib::profile_imports::{ResumeImportService, SubmitResumeImport};
    let folder = tempfile::tempdir().unwrap();
    let service = ResumeImportService::new(
        folder.path().join("imports"),
        Arc::new(CodexGenerator::new(folder.path().join("work"))),
    )
    .unwrap();
    let caps = service.capabilities().unwrap();
    assert_eq!(caps.status, "ready", "{}", caps.message);
    let selected = caps
        .models
        .iter()
        .find(|m| m.is_default)
        .or_else(|| caps.models.first())
        .unwrap();
    let run = service.submit(SubmitResumeImport {
        id: uuid::Uuid::new_v4().to_string(), name: "Synthetic live import".into(), source_name: "synthetic.txt".into(),
        text: "Alex Example\nSoftware Engineer\nalex@example.com\nBoston, MA\nPortfolio: https://example.com/alex\nSUMMARY\nBuilds accessible developer tools.\nEXPERIENCE\nExample Studio — Software Engineer — 2021–Present\n- Built accessible tools for 12 teams.\n- Reduced build times by 20%.\nEDUCATION\nExample University — BSc Computer Science — 2017–2021\nSKILLS\nRust, TypeScript\nLANGUAGES\nEnglish — Fluent\nCERTIFICATIONS\nExample Foundation — Example Certificate — 2023".into(),
        model: selected.model.clone(), effort: selected.default_reasoning_effort.clone(), retry_of: None,
    }).unwrap();
    service.process_next().unwrap();
    let completed = service
        .list()
        .unwrap()
        .into_iter()
        .find(|r| r.id == run.id)
        .unwrap();
    assert_eq!(
        completed.status, "succeeded",
        "{:?}; activity: {:?}",
        completed.error, completed.events
    );
    let profile = completed.result.unwrap();
    assert_eq!(profile.data["basics"]["name"], "Alex Example");
    assert_eq!(profile.data["basics"]["email"], "alex@example.com");
    assert_eq!(
        profile.data["sections"]["experience"]["items"][0]["bullets"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    for key in ["education", "skills", "languages", "certifications"] {
        assert!(
            !profile.data["sections"][key]["items"]
                .as_array()
                .unwrap()
                .is_empty(),
            "Missing {key}"
        );
    }
    assert!(!completed.provider_turn_ids.is_empty());
    println!(
        "Synthetic resume import passed with model {}; complete profile and activity persisted.",
        selected.model
    );
}
