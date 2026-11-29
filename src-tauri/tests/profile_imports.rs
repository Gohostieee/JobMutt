use jobmutt_lib::{
    job_imports::{Capabilities, EffortOption, ModelOption, Progress, Settings},
    profile::ProfileRepository,
    profile_imports::{
        profile_from_output, ResumeImportProvider, ResumeImportService, SubmitResumeImport,
    },
};
use serde_json::{json, Value};
use std::sync::{
    atomic::{AtomicBool, AtomicUsize, Ordering},
    Arc, Barrier,
};

fn output() -> Value {
    let data: Value =
        serde_json::from_str(include_str!("../../tests/fixtures/upstream-sample.json")).unwrap();
    let sections: serde_json::Map<String, Value> = data["sections"]
        .as_object()
        .unwrap()
        .iter()
        .map(|(key, value)| (key.clone(), value["items"].clone()))
        .collect();
    json!({"basics":data["basics"],"summary":data["summary"]["content"],"sections":sections,"customSections":data["customSections"],"warnings":["Review the original resume for visual content."]})
}
struct Agent {
    calls: AtomicUsize,
    barrier: Option<Arc<Barrier>>,
    invalid: bool,
}
impl ResumeImportProvider for Agent {
    fn capabilities(&self) -> Result<Capabilities, String> {
        Ok(Capabilities {
            status: "ready".into(),
            message: "Connected".into(),
            models: vec![ModelOption {
                id: "test".into(),
                model: "test".into(),
                display_name: "Test model".into(),
                is_default: true,
                default_reasoning_effort: "high".into(),
                supported_reasoning_efforts: vec![EffortOption {
                    reasoning_effort: "high".into(),
                    description: "Test thinking".into(),
                }],
            }],
        })
    }
    fn extract_resume(
        &self,
        text: &str,
        settings: &Settings,
        report: &dyn Fn(Progress) -> Result<(), String>,
        _: &AtomicBool,
    ) -> Result<Value, String> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        assert!(text.contains("Synthetic resume"));
        assert_eq!(settings.effort, "high");
        report(Progress::Provider {
            thread_id: "thread".into(),
            turn_id: "turn-1".into(),
        })?;
        report(Progress::Settings {
            model: Some("test".into()),
            effort: Some("high".into()),
        })?;
        report(Progress::item(
            "read",
            "message",
            "Reading career history",
            "Extracting all supported fields.",
            "running",
        ))?;
        if let Some(barrier) = &self.barrier {
            barrier.wait();
            barrier.wait();
        }
        Ok(if self.invalid {
            json!({"basics":{}})
        } else {
            output()
        })
    }
}
fn agent() -> Arc<Agent> {
    Arc::new(Agent {
        calls: AtomicUsize::new(0),
        barrier: None,
        invalid: false,
    })
}
fn request() -> SubmitResumeImport {
    SubmitResumeImport {
        id: uuid::Uuid::new_v4().to_string(),
        name: "Imported career".into(),
        source_name: "resume.pdf".into(),
        text: "Synthetic resume with a complete career history and readable source text.".into(),
        model: "test".into(),
        effort: "high".into(),
        retry_of: None,
    }
}
#[test]
fn imports_all_sections_durably_without_overwriting_existing_profiles() {
    let root = tempfile::tempdir().unwrap();
    let profiles = ProfileRepository::new(root.path().join("profiles"));
    let original =
        profile_from_output(&output(), "Original", &uuid::Uuid::new_v4().to_string()).unwrap();
    profiles.create(original.clone()).unwrap();
    let provider = agent();
    let service = ResumeImportService::new(root.path().join("imports"), provider.clone()).unwrap();
    let request = request();
    service.submit(request.clone()).unwrap();
    assert!(service.process_next().unwrap());
    let run = service.list().unwrap().remove(0);
    assert_eq!(run.status, "succeeded", "{:?}", run.error);
    assert_eq!(run.provider_turn_ids, vec!["turn-1"]);
    assert_eq!(run.effective_effort.as_deref(), Some("high"));
    assert_eq!(run.warnings.len(), 1);
    let result = run.result.unwrap();
    for (key, items) in output()["sections"].as_object().unwrap() {
        assert_eq!(&result.data["sections"][key]["items"], items);
        assert!(result.section_order.contains(key));
    }
    assert_eq!(result.data["customSections"], output()["customSections"]);
    assert_eq!(profiles.load().unwrap(), Some(original.clone()));
    assert_eq!(service.submit(request.clone()).unwrap().status, "succeeded");
    assert_eq!(provider.calls.load(Ordering::SeqCst), 1);
    drop(service);
    let restarted = ResumeImportService::new(root.path().join("imports"), provider).unwrap();
    assert_eq!(restarted.list().unwrap()[0].result.as_ref(), Some(&result));
    assert!(!restarted.process_next().unwrap());
    profiles.create(result.clone()).unwrap();
    assert_eq!(profiles.list().unwrap().profiles, vec![original, result]);
}
#[test]
fn cancellation_wins_over_a_late_successful_agent_response() {
    let root = tempfile::tempdir().unwrap();
    let barrier = Arc::new(Barrier::new(2));
    let provider = Arc::new(Agent {
        calls: AtomicUsize::new(0),
        barrier: Some(barrier.clone()),
        invalid: false,
    });
    let service = Arc::new(ResumeImportService::new(root.path().into(), provider).unwrap());
    let run = service.submit(request()).unwrap();
    let worker = service.clone();
    let thread = std::thread::spawn(move || worker.process_next());
    barrier.wait();
    service.cancel(&run.id).unwrap();
    barrier.wait();
    thread.join().unwrap().unwrap();
    let run = service.list().unwrap().remove(0);
    assert_eq!(run.status, "cancelled");
    assert!(run.result.is_none());
}
#[test]
fn restart_requires_explicit_retry_and_preserves_the_source_and_prior_attempt() {
    let root = tempfile::tempdir().unwrap();
    let provider = agent();
    let service = ResumeImportService::new(root.path().into(), provider.clone()).unwrap();
    let first = service.submit(request()).unwrap();
    drop(service);
    let service = ResumeImportService::new(root.path().into(), provider.clone()).unwrap();
    assert_eq!(service.list().unwrap()[0].status, "interrupted");
    assert!(!service.process_next().unwrap());
    assert_eq!(provider.calls.load(Ordering::SeqCst), 0);
    let mut retry = first.request.clone();
    retry.id = uuid::Uuid::new_v4().to_string();
    retry.retry_of = Some(first.id.clone());
    service.submit(retry).unwrap();
    service.process_next().unwrap();
    assert_eq!(service.list().unwrap().len(), 2);
    assert!(service.list().unwrap().iter().any(|r| r.id == first.id
        && r.status == "interrupted"
        && r.request.text == first.request.text));
}
#[test]
fn invalid_content_and_settings_never_publish_a_profile() {
    let root = tempfile::tempdir().unwrap();
    let service = ResumeImportService::new(
        root.path().into(),
        Arc::new(Agent {
            calls: AtomicUsize::new(0),
            barrier: None,
            invalid: true,
        }),
    )
    .unwrap();
    let mut invalid = request();
    invalid.effort = "unavailable".into();
    assert!(service.submit(invalid).is_err());
    let request = request();
    service.submit(request.clone()).unwrap();
    let mut changed = request.clone();
    changed.text.push_str("changed");
    assert!(service
        .submit(changed)
        .unwrap_err()
        .contains("different submission"));
    service.process_next().unwrap();
    assert_eq!(service.list().unwrap()[0].status, "failed");
    assert!(service.list().unwrap()[0].result.is_none());
    let mut invalid = output();
    invalid["sections"]["experience"][0]["bullets"] = json!(["<b>Invalid</b>"]);
    assert!(profile_from_output(&invalid, "Test", &uuid::Uuid::new_v4().to_string()).is_err());
}

#[test]
fn accepts_optional_wire_nulls_but_rejects_missing_required_content_and_duplicate_ids() {
    let id = uuid::Uuid::new_v4().to_string();
    let mut wire = output();
    wire["sections"]["experience"][0]["dates"] =
        json!({"start":"2022-03","end":null,"present":true,"raw":null});
    let profile = profile_from_output(&wire, "Wire profile", &id).unwrap();
    assert!(profile.data["sections"]["experience"]["items"][0]["dates"]
        .get("raw")
        .is_none());
    assert!(profile.data["sections"]["experience"]["items"][0]["dates"]["end"].is_null());
    wire["basics"]["name"] = Value::Null;
    assert!(profile_from_output(&wire, "Invalid profile", &id).is_err());
    let mut duplicate = output();
    duplicate["sections"]["education"][0]["id"] =
        duplicate["sections"]["experience"][0]["id"].clone();
    assert!(profile_from_output(&duplicate, "Invalid identities", &id)
        .unwrap_err()
        .contains("Duplicate"));
}

#[test]
fn generated_provider_schema_closes_every_object_and_requires_all_its_properties() {
    fn check(value: &Value) {
        if let Some(properties) = value.get("properties").and_then(Value::as_object) {
            assert_eq!(value["additionalProperties"], false);
            let required = value["required"].as_array().unwrap();
            assert_eq!(required.len(), properties.len());
            for key in properties.keys() {
                assert!(required.contains(&json!(key)));
            }
        }
        match value {
            Value::Object(fields) => {
                for child in fields.values() {
                    check(child);
                }
            }
            Value::Array(items) => {
                for child in items {
                    check(child);
                }
            }
            _ => (),
        }
    }
    let schema: Value =
        serde_json::from_str(include_str!("../src/profile-import-output-schema.json")).unwrap();
    check(&schema);
}
