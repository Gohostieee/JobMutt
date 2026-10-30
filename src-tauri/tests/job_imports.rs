use jobmutt_lib::job_imports::{
    Capabilities, EffortOption, ImportProvider, ImportService, ModelOption, Progress, Settings,
    SubmitImport,
};
use jobmutt_lib::job_source::{Source, SourceProvider};
use serde_json::{json, Value};
use std::sync::{atomic::AtomicBool, Arc};

struct FixtureSource;
impl SourceProvider for FixtureSource {
    fn fetch(&self, url: &str, _: &AtomicBool) -> Result<Source, String> {
        Ok(Source::pasted(url, "Product Designer at Example Studio. Design accessible tools. Annual base salary USD 120000 to 150000.")?)
    }
}
struct FixtureProvider;
impl ImportProvider for FixtureProvider {
    fn capabilities(&self) -> Result<Capabilities, String> {
        Ok(Capabilities {
            status: "ready".into(),
            message: "Fixture".into(),
            models: vec![ModelOption {
                id: "fixture".into(),
                model: "fixture".into(),
                display_name: "Fixture model".into(),
                is_default: true,
                default_reasoning_effort: "medium".into(),
                supported_reasoning_efforts: vec![EffortOption {
                    reasoning_effort: "medium".into(),
                    description: "Fixture effort".into(),
                }],
            }],
        })
    }
    fn extract(
        &self,
        source: &Source,
        _: &Settings,
        report: &dyn Fn(Progress) -> Result<(), String>,
        _: &AtomicBool,
    ) -> Result<Value, String> {
        report(Progress::item(
            "reasoning-1",
            "reasoning",
            "Reasoning summary",
            "The posting explicitly names the company.",
            "completed",
        ))?;
        let fact = |text: &str, kind: &str| json!({"value":text,"kind":kind,"evidence":[{"sourceId":source.id,"quote":text}]});
        let analysis = json!({"version":2,
            "items":[{"id":"r1","category":"responsibility","text":"Design accessible tools.","evidence":[{"sourceId":source.id,"quote":"Design accessible tools."}]}],
            "review":{"sourceIds":[source.id],"notes":["Reviewed the supplied role description."]}});
        Ok(
            json!({"title":fact("Product Designer","stated"),"company":fact("Example Studio","stated"),"overview":fact("Design accessible tools.","summary"),"facts":[],"compensation":[],"postedDate":null,"availability":"unknown","warnings":[],"requirementAnalysis":analysis}),
        )
    }
}

#[test]
fn accepted_import_publishes_once_and_reopens_with_source_and_activity() {
    let folder = tempfile::tempdir().unwrap();
    let service = ImportService::new(
        folder.path().into(),
        Arc::new(FixtureProvider),
        Arc::new(FixtureSource),
    )
    .unwrap();
    let request = SubmitImport {
        id: uuid::Uuid::new_v4().to_string(),
        url: "https://example.com/jobs/designer".into(),
        model: "fixture".into(),
        effort: "medium".into(),
        text: None,
    };
    let accepted = service.submit(request.clone()).unwrap();
    assert_eq!(service.submit(request).unwrap().id, accepted.id);
    assert!(service.process_next().unwrap());
    assert!(!service.process_next().unwrap());
    let saved = service.snapshot().unwrap();
    assert_eq!(saved.jobs.len(), 1);
    assert_eq!(
        saved.jobs[0].details["requirementAnalysis"]["items"][0]["category"],
        "responsibility"
    );
    assert_eq!(saved.jobs[0].details["company"]["value"], "Example Studio");
    let history = service.read(&accepted.id, 0).unwrap();
    assert_eq!(history.status, "succeeded");
    assert!(history.events.iter().any(|event| event.kind == "reasoning"));
    assert!(history.source.is_some());
    drop(service);
    let reopened = ImportService::new(
        folder.path().into(),
        Arc::new(FixtureProvider),
        Arc::new(FixtureSource),
    )
    .unwrap();
    assert_eq!(reopened.snapshot().unwrap().jobs[0].id, accepted.job_id);
    assert_eq!(reopened.read(&accepted.id, 0).unwrap().status, "succeeded");
}

#[test]
fn old_saved_jobs_remain_readable_without_a_breakdown_and_are_not_rewritten() {
    let folder = tempfile::tempdir().unwrap();
    let service = ImportService::new(
        folder.path().into(),
        Arc::new(FixtureProvider),
        Arc::new(FixtureSource),
    )
    .unwrap();
    let accepted = service
        .submit(request("https://example.com/legacy"))
        .unwrap();
    service.process_next().unwrap();
    let saved = service.snapshot().unwrap().jobs[0].clone();
    drop(service);
    let path = folder
        .path()
        .join("jobs")
        .join(format!("{}.json", saved.id));
    let mut legacy = serde_json::to_value(saved).unwrap();
    legacy["details"]
        .as_object_mut()
        .unwrap()
        .remove("requirementAnalysis");
    let bytes = serde_json::to_vec(&legacy).unwrap();
    std::fs::write(&path, &bytes).unwrap();
    let restored = ImportService::new(
        folder.path().into(),
        Arc::new(FixtureProvider),
        Arc::new(FixtureSource),
    )
    .unwrap();
    assert_eq!(restored.snapshot().unwrap().jobs[0].import_id, accepted.id);
    assert_eq!(std::fs::read(path).unwrap(), bytes);
}

struct MissingBreakdown;
impl ImportProvider for MissingBreakdown {
    fn capabilities(&self) -> Result<Capabilities, String> {
        FixtureProvider.capabilities()
    }
    fn extract(
        &self,
        source: &Source,
        settings: &Settings,
        report: &dyn Fn(Progress) -> Result<(), String>,
        cancel: &AtomicBool,
    ) -> Result<Value, String> {
        let mut result = FixtureProvider.extract(source, settings, report, cancel)?;
        result
            .as_object_mut()
            .unwrap()
            .remove("requirementAnalysis");
        Ok(result)
    }
}
#[test]
fn new_imports_cannot_publish_without_the_requirement_breakdown() {
    let folder = tempfile::tempdir().unwrap();
    let service = ImportService::new(
        folder.path().into(),
        Arc::new(MissingBreakdown),
        Arc::new(FixtureSource),
    )
    .unwrap();
    let accepted = service
        .submit(request("https://example.com/missing-breakdown"))
        .unwrap();
    service.process_next().unwrap();
    assert_eq!(service.read(&accepted.id, 0).unwrap().status, "failed");
    assert!(service.snapshot().unwrap().jobs.is_empty());
}

struct UnsupportedFact;
impl ImportProvider for UnsupportedFact {
    fn capabilities(&self) -> Result<Capabilities, String> {
        FixtureProvider.capabilities()
    }
    fn extract(
        &self,
        source: &Source,
        settings: &Settings,
        report: &dyn Fn(Progress) -> Result<(), String>,
        cancel: &AtomicBool,
    ) -> Result<Value, String> {
        let mut result = FixtureProvider.extract(source, settings, report, cancel)?;
        result["company"]["value"] = json!("Invented Corporation");
        Ok(result)
    }
}
#[test]
fn an_unstated_company_cannot_publish_using_an_unrelated_valid_quote() {
    let folder = tempfile::tempdir().unwrap();
    let service = ImportService::new(
        folder.path().into(),
        Arc::new(UnsupportedFact),
        Arc::new(FixtureSource),
    )
    .unwrap();
    let run = service
        .submit(SubmitImport {
            id: uuid::Uuid::new_v4().to_string(),
            url: "https://example.com/job".into(),
            model: "fixture".into(),
            effort: "medium".into(),
            text: None,
        })
        .unwrap();
    service.process_next().unwrap();
    assert_eq!(service.read(&run.id, 0).unwrap().status, "failed");
    assert!(service.snapshot().unwrap().jobs.is_empty());
}

struct PausedProvider {
    entered: std::sync::mpsc::Sender<()>,
    finish: std::sync::Mutex<std::sync::mpsc::Receiver<()>>,
}
impl ImportProvider for PausedProvider {
    fn capabilities(&self) -> Result<Capabilities, String> {
        FixtureProvider.capabilities()
    }
    fn extract(
        &self,
        source: &Source,
        settings: &Settings,
        report: &dyn Fn(Progress) -> Result<(), String>,
        cancel: &AtomicBool,
    ) -> Result<Value, String> {
        self.entered.send(()).unwrap();
        self.finish
            .lock()
            .unwrap()
            .recv_timeout(std::time::Duration::from_secs(10))
            .unwrap();
        FixtureProvider.extract(source, settings, report, cancel)
    }
}
fn request(url: &str) -> SubmitImport {
    SubmitImport {
        id: uuid::Uuid::new_v4().to_string(),
        url: url.into(),
        model: "fixture".into(),
        effort: "medium".into(),
        text: None,
    }
}

#[test]
fn cancellation_fences_a_late_provider_result_and_survives_reopening() {
    let folder = tempfile::tempdir().unwrap();
    let (entered_tx, entered_rx) = std::sync::mpsc::channel();
    let (finish_tx, finish_rx) = std::sync::mpsc::channel();
    let service = Arc::new(
        ImportService::new(
            folder.path().into(),
            Arc::new(PausedProvider {
                entered: entered_tx,
                finish: std::sync::Mutex::new(finish_rx),
            }),
            Arc::new(FixtureSource),
        )
        .unwrap(),
    );
    let run = service
        .submit(request("https://example.com/cancel"))
        .unwrap();
    let worker = service.clone();
    let handle = std::thread::spawn(move || worker.process_next());
    entered_rx
        .recv_timeout(std::time::Duration::from_secs(5))
        .unwrap();
    assert_eq!(service.cancel(&run.id).unwrap().status, "cancelled");
    finish_tx.send(()).unwrap();
    handle.join().unwrap().unwrap();
    assert!(service.snapshot().unwrap().jobs.is_empty());
    drop(service);
    let reopened = ImportService::new(
        folder.path().into(),
        Arc::new(FixtureProvider),
        Arc::new(FixtureSource),
    )
    .unwrap();
    assert_eq!(reopened.read(&run.id, 0).unwrap().status, "cancelled");
    assert!(!reopened.process_next().unwrap());
}

struct BlockedSource;
impl SourceProvider for BlockedSource {
    fn fetch(&self, _: &str, _: &AtomicBool) -> Result<Source, String> {
        Err("The posting returned HTTP 403.".into())
    }
}
#[test]
fn blocked_page_can_continue_from_explicit_pasted_evidence_without_a_second_job() {
    let folder = tempfile::tempdir().unwrap();
    let service = ImportService::new(
        folder.path().into(),
        Arc::new(FixtureProvider),
        Arc::new(BlockedSource),
    )
    .unwrap();
    let original = service
        .submit(request("https://example.com/blocked"))
        .unwrap();
    service.process_next().unwrap();
    assert_eq!(
        service.read(&original.id, 0).unwrap().status,
        "needs_source"
    );
    let mut retry = request(&original.url);
    retry.text = Some("Product Designer at Example Studio. Design accessible tools. This is the complete fictional posting used for source recovery.".into());
    let accepted = service.retry(&original.id, retry.clone()).unwrap();
    assert_eq!(
        service.retry(&original.id, retry).unwrap().attempts.len(),
        2
    );
    assert_eq!(accepted.job_id, original.job_id);
    service.process_next().unwrap();
    let completed = service.read(&original.id, 0).unwrap();
    assert_eq!(completed.status, "succeeded", "{:?}", completed.error);
    assert_eq!(completed.source.unwrap().kind, "paste");
    assert_eq!(service.snapshot().unwrap().jobs.len(), 1);
    assert_eq!(service.cancel(&original.id).unwrap().status, "succeeded");
}

#[test]
fn restart_reconciles_a_saved_job_whose_success_acknowledgment_was_lost() {
    let folder = tempfile::tempdir().unwrap();
    let service = ImportService::new(
        folder.path().into(),
        Arc::new(FixtureProvider),
        Arc::new(FixtureSource),
    )
    .unwrap();
    let run = service
        .submit(request("https://example.com/lost-ack"))
        .unwrap();
    service.process_next().unwrap();
    let mut lost_ack = service.read(&run.id, 0).unwrap();
    lost_ack.status = "saving".into();
    // Fault injection at the filesystem boundary: the committed Job survived, the last run receipt did not.
    std::fs::write(
        folder.path().join("runs").join(format!("{}.json", run.id)),
        serde_json::to_vec(&lost_ack).unwrap(),
    )
    .unwrap();
    drop(service);
    let reopened = ImportService::new(
        folder.path().into(),
        Arc::new(FixtureProvider),
        Arc::new(FixtureSource),
    )
    .unwrap();
    assert_eq!(reopened.read(&run.id, 0).unwrap().status, "succeeded");
    assert_eq!(reopened.snapshot().unwrap().jobs.len(), 1);
    assert!(!reopened.process_next().unwrap());
}

#[test]
fn one_native_owner_prevents_two_workers_using_the_same_persistent_store() {
    let folder = tempfile::tempdir().unwrap();
    let first = ImportService::new(
        folder.path().into(),
        Arc::new(FixtureProvider),
        Arc::new(FixtureSource),
    )
    .unwrap();
    assert!(ImportService::new(
        folder.path().into(),
        Arc::new(FixtureProvider),
        Arc::new(FixtureSource)
    )
    .is_err());
    drop(first);
    assert!(ImportService::new(
        folder.path().into(),
        Arc::new(FixtureProvider),
        Arc::new(FixtureSource)
    )
    .is_ok());
}

#[test]
fn a_retried_import_keeps_earlier_source_evidence_available_by_attempt() {
    let folder = tempfile::tempdir().unwrap();
    let service = ImportService::new(
        folder.path().into(),
        Arc::new(UnsupportedFact),
        Arc::new(FixtureSource),
    )
    .unwrap();
    let accepted = service
        .submit(request("https://example.com/source-history"))
        .unwrap();
    service.process_next().unwrap();
    let original = service.read(&accepted.id, 0).unwrap().source.unwrap();
    let mut retry = request(&accepted.url);
    retry.text = Some("An updated Product Designer position at Example Studio. Design accessible tools. A new source with different salary and benefits.".into());
    service.retry(&accepted.id, retry).unwrap();
    assert_eq!(
        service
            .read_source(&accepted.id, &original.id)
            .unwrap()
            .text,
        original.text
    );
}

#[test]
fn reopening_active_work_marks_it_interrupted_without_starting_another_request() {
    let original_folder = tempfile::tempdir().unwrap();
    let crash_folder = tempfile::tempdir().unwrap();
    let (entered_tx, entered_rx) = std::sync::mpsc::channel();
    let (finish_tx, finish_rx) = std::sync::mpsc::channel();
    let service = Arc::new(
        ImportService::new(
            original_folder.path().into(),
            Arc::new(PausedProvider {
                entered: entered_tx,
                finish: std::sync::Mutex::new(finish_rx),
            }),
            Arc::new(FixtureSource),
        )
        .unwrap(),
    );
    let run = service
        .submit(request("https://example.com/crash"))
        .unwrap();
    let worker = service.clone();
    let handle = std::thread::spawn(move || worker.process_next());
    entered_rx
        .recv_timeout(std::time::Duration::from_secs(5))
        .unwrap();
    let active = service.read(&run.id, 0).unwrap();
    assert_eq!(active.status, "extracting");
    std::fs::create_dir(crash_folder.path().join("runs")).unwrap();
    std::fs::write(
        crash_folder
            .path()
            .join("runs")
            .join(format!("{}.json", run.id)),
        serde_json::to_vec(&active).unwrap(),
    )
    .unwrap();
    let recovered = ImportService::new(
        crash_folder.path().into(),
        Arc::new(FixtureProvider),
        Arc::new(FixtureSource),
    )
    .unwrap();
    assert_eq!(recovered.read(&run.id, 0).unwrap().status, "interrupted");
    assert!(!recovered.process_next().unwrap());
    assert!(recovered.snapshot().unwrap().jobs.is_empty());
    finish_tx.send(()).unwrap();
    handle.join().unwrap().unwrap();
}

#[test]
fn a_damaged_run_does_not_hide_its_healthy_saved_job_or_source() {
    let folder = tempfile::tempdir().unwrap();
    let service = ImportService::new(
        folder.path().into(),
        Arc::new(FixtureProvider),
        Arc::new(FixtureSource),
    )
    .unwrap();
    let accepted = service
        .submit(request("https://example.com/damaged-history"))
        .unwrap();
    service.process_next().unwrap();
    let source = service.read(&accepted.id, 0).unwrap().source.unwrap();
    drop(service);
    let damaged = folder
        .path()
        .join("runs")
        .join(format!("{}.json", accepted.id));
    std::fs::write(&damaged, b"[damaged record]").unwrap();
    let recovered = ImportService::new(
        folder.path().into(),
        Arc::new(FixtureProvider),
        Arc::new(FixtureSource),
    )
    .unwrap();
    assert_eq!(recovered.snapshot().unwrap().jobs.len(), 1);
    assert_eq!(recovered.snapshot().unwrap().runs.len(), 1);
    assert!(!recovered.snapshot().unwrap().warnings.is_empty());
    assert_eq!(
        recovered.read(&accepted.id, 0).unwrap().details.unwrap()["title"]["value"],
        "Product Designer"
    );
    assert_eq!(
        recovered
            .read_source(&accepted.id, &source.id)
            .unwrap()
            .text,
        source.text
    );
    assert_eq!(std::fs::read(&damaged).unwrap(), b"[damaged record]");
}

#[test]
fn duplicate_urls_and_changed_operation_payloads_do_not_create_another_job() {
    let folder = tempfile::tempdir().unwrap();
    let service = ImportService::new(
        folder.path().into(),
        Arc::new(FixtureProvider),
        Arc::new(FixtureSource),
    )
    .unwrap();
    let original = request("https://example.com/identity#section");
    let accepted = service.submit(original.clone()).unwrap();
    let duplicate = request("https://example.com/identity");
    assert_eq!(service.submit(duplicate.clone()).unwrap().id, accepted.id);
    let mut changed = duplicate;
    changed.url = "https://example.com/different".into();
    assert!(service.submit(changed).is_err());
    service.process_next().unwrap();
    assert_eq!(service.snapshot().unwrap().jobs.len(), 1);
}

struct ForgedStructuredFields;
impl ImportProvider for ForgedStructuredFields {
    fn capabilities(&self) -> Result<Capabilities, String> {
        FixtureProvider.capabilities()
    }
    fn extract(
        &self,
        source: &Source,
        settings: &Settings,
        report: &dyn Fn(Progress) -> Result<(), String>,
        cancel: &AtomicBool,
    ) -> Result<Value, String> {
        let mut result = FixtureProvider.extract(source, settings, report, cancel)?;
        result["compensation"] = json!([{"raw":"Annual base salary USD 120000 to 150000.","amount":null,"min":"999999","max":null,"currency":"USD","period":"year","component":"base","appliesTo":null,"evidence":[{"sourceId":source.id,"quote":"Annual base salary USD 120000 to 150000."}]}]);
        Ok(result)
    }
}
#[test]
fn salary_numbers_must_be_supported_even_when_the_quote_and_raw_text_are_real() {
    let folder = tempfile::tempdir().unwrap();
    let service = ImportService::new(
        folder.path().into(),
        Arc::new(ForgedStructuredFields),
        Arc::new(FixtureSource),
    )
    .unwrap();
    let run = service
        .submit(request("https://example.com/forged-salary"))
        .unwrap();
    service.process_next().unwrap();
    assert_eq!(service.read(&run.id, 0).unwrap().status, "failed");
    assert!(service.snapshot().unwrap().jobs.is_empty());
}

struct DateSource;
impl SourceProvider for DateSource {
    fn fetch(&self, url: &str, _: &AtomicBool) -> Result<Source, String> {
        Source::pasted(url,"Product Designer at Example Studio. Design accessible tools. Date posted: 2026-10-21. A complete fictional listing.")
    }
}
struct ForgedDate;
impl ImportProvider for ForgedDate {
    fn capabilities(&self) -> Result<Capabilities, String> {
        FixtureProvider.capabilities()
    }
    fn extract(
        &self,
        source: &Source,
        settings: &Settings,
        report: &dyn Fn(Progress) -> Result<(), String>,
        cancel: &AtomicBool,
    ) -> Result<Value, String> {
        let mut result = FixtureProvider.extract(source, settings, report, cancel)?;
        result["postedDate"] = json!({"raw":"2026-10-21","normalized":"2026-01-01","precision":"date","derived":false,"anchor":null,"evidence":[{"sourceId":source.id,"quote":"Date posted: 2026-10-21."}]});
        Ok(result)
    }
}
#[test]
fn normalized_dates_cannot_disagree_with_real_source_wording() {
    let folder = tempfile::tempdir().unwrap();
    let service = ImportService::new(
        folder.path().into(),
        Arc::new(ForgedDate),
        Arc::new(DateSource),
    )
    .unwrap();
    let accepted = service
        .submit(request("https://example.com/forged-date"))
        .unwrap();
    service.process_next().unwrap();
    assert_eq!(service.read(&accepted.id, 0).unwrap().status, "failed");
    assert!(service.snapshot().unwrap().jobs.is_empty());
}

#[test]
fn repeated_identical_text_retains_each_attempts_capture_metadata() {
    let folder = tempfile::tempdir().unwrap();
    let service = ImportService::new(
        folder.path().into(),
        Arc::new(UnsupportedFact),
        Arc::new(FixtureSource),
    )
    .unwrap();
    let accepted = service
        .submit(request("https://example.com/identical-text"))
        .unwrap();
    service.process_next().unwrap();
    let original = service.read(&accepted.id, 0).unwrap().source.unwrap();
    let mut retry = request(&accepted.url);
    retry.text = Some(original.text.clone());
    service.retry(&accepted.id, retry).unwrap();
    let current = service.read(&accepted.id, 0).unwrap().source.unwrap();
    assert_ne!(current.id, original.id);
    assert_eq!(current.content_hash, original.content_hash);
    assert_eq!(
        service
            .read_source(&accepted.id, &original.id)
            .unwrap()
            .captured_at,
        original.captured_at
    );
    assert_eq!(
        service
            .read_source(&accepted.id, &current.id)
            .unwrap()
            .captured_at,
        current.captured_at
    );
}

#[test]
fn damaged_source_archives_do_not_disable_readable_saved_jobs() {
    let folder = tempfile::tempdir().unwrap();
    let service = ImportService::new(
        folder.path().into(),
        Arc::new(FixtureProvider),
        Arc::new(FixtureSource),
    )
    .unwrap();
    let accepted = service
        .submit(request("https://example.com/damaged-source"))
        .unwrap();
    service.process_next().unwrap();
    let source = service.read(&accepted.id, 0).unwrap().source.unwrap();
    drop(service);
    let source_file = folder.path().join("sources").join(format!(
        "{}.json",
        source.id.strip_prefix("sha256:").unwrap()
    ));
    std::fs::write(&source_file, b"[damaged source]").unwrap();
    let recovered = ImportService::new(
        folder.path().into(),
        Arc::new(FixtureProvider),
        Arc::new(FixtureSource),
    )
    .unwrap();
    assert_eq!(recovered.snapshot().unwrap().jobs.len(), 1);
    assert!(!recovered.snapshot().unwrap().warnings.is_empty());
    assert_eq!(recovered.read(&accepted.id, 0).unwrap().status, "succeeded");
    assert_eq!(std::fs::read(source_file).unwrap(), b"[damaged source]");
}

struct AliasSource;
impl SourceProvider for AliasSource {
    fn fetch(&self, url: &str, _: &AtomicBool) -> Result<Source, String> {
        Source::from_html(
            url,
            url,
            r#"<link rel="canonical" href="https://example.com/jobs/designer"><script type="application/ld+json">{"@type":"JobPosting","title":"Product Designer","hiringOrganization":{"name":"Example Studio"},"identifier":{"value":"REQ-104"},"description":"Design accessible tools."}</script><h1>Product Designer</h1><p>Example Studio. Design accessible tools. An employer-stated full-time role with a specific requisition identifier.</p>"#,
        )
    }
}
#[test]
fn canonical_aliases_and_matching_publisher_requisitions_open_one_saved_job() {
    let folder = tempfile::tempdir().unwrap();
    let service = ImportService::new(
        folder.path().into(),
        Arc::new(FixtureProvider),
        Arc::new(AliasSource),
    )
    .unwrap();
    let original = service
        .submit(request("https://example.com/listing-a"))
        .unwrap();
    service.process_next().unwrap();
    let alias = service
        .submit(request("https://example.com/listing-b"))
        .unwrap();
    service.process_next().unwrap();
    assert_eq!(service.snapshot().unwrap().jobs.len(), 1);
    let duplicate = service.read(&alias.id, 0).unwrap();
    assert_eq!(duplicate.status, "succeeded");
    assert_eq!(
        duplicate.duplicate_of.as_deref(),
        Some(original.id.as_str())
    );
}
