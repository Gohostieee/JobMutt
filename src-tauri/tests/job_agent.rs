use jobmutt_lib::{
    job_agent::RetrievalTools,
    job_imports::{validate_details_sources, Progress},
    job_source::{Source, SourceProvider},
};
use serde_json::{json, Value};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};

struct Pages;
impl SourceProvider for Pages {
    fn fetch(&self, url: &str, _: &AtomicBool) -> Result<Source, String> {
        if url.ends_with("blocked") {
            return Err("HTTP 403; try the employer's posting.".into());
        }
        let text = if url.ends_with("large") {
            format!("{}\nActual role: Release Engineer at Example Studio. Required: maintain reliable builds.", "Unrelated page context and repeated navigation text, not a qualification.\n".repeat(700))
        } else if url.ends_with("employer") {
            "Example Studio. Maintain reliable builds. Benefits include paid leave and health coverage.".into()
        } else {
            "Release Engineer at Example Studio. A full-time role focused on build infrastructure and deployment.".into()
        };
        Source::pasted(url, &text)
    }
}
fn details(primary: &Source, employer: &Source) -> Value {
    let fact = |value: &str, source: &Source| json!({"value":value,"kind":"stated","evidence":[{"sourceId":source.id,"quote":value}]});
    json!({"title":fact("Release Engineer",primary),"company":fact("Example Studio",employer),"overview":fact("Maintain reliable builds.",employer),"facts":[],"compensation":[],"postedDate":null,"availability":"unknown","warnings":[],
        "requirementAnalysis":{"version":2,"items":[{"id":"r1","category":"responsibility","text":"Maintain reliable builds.","evidence":[{"sourceId":employer.id,"quote":"Maintain reliable builds."}]}],"review":{"sourceIds":[primary.id,employer.id],"notes":[]}}})
}

#[test]
fn agent_reads_large_pages_and_finds_relevant_content_without_a_passage_gate() {
    let cancel = AtomicBool::new(false);
    let captured = Mutex::new(Vec::new());
    let report = |progress| {
        if let Progress::Source(source) = progress {
            captured.lock().unwrap().push(source);
        }
        Ok(())
    };
    let mut tools = RetrievalTools::new(&Pages, &report, &cancel, None).unwrap();
    let first = tools
        .call(
            "jobmutt_fetch_page",
            json!({"url":"https://example.com/large"}),
        )
        .unwrap();
    assert!(first["nextOffset"].is_number());
    assert!(!first["text"].as_str().unwrap().contains("Actual role"));
    let found = tools
        .call(
            "jobmutt_read_source",
            json!({"sourceId":first["sourceId"],"offset":0,"query":"Actual role"}),
        )
        .unwrap();
    assert!(found["text"]
        .as_str()
        .unwrap()
        .contains("maintain reliable builds"));
    assert_eq!(found["queryFound"], true);
    assert_eq!(captured.lock().unwrap().len(), 1);
    assert!(tools
        .call(
            "jobmutt_read_source",
            json!({"sourceId":"invented","offset":0,"query":null})
        )
        .is_err());
}

#[test]
fn retrieval_failures_are_recoverable_and_private_urls_remain_unavailable() {
    let cancel = AtomicBool::new(false);
    let report = |_| Ok(());
    let mut tools = RetrievalTools::new(&Pages, &report, &cancel, None).unwrap();
    assert!(tools
        .call(
            "jobmutt_fetch_page",
            json!({"url":"https://example.com/blocked"})
        )
        .is_err());
    assert!(tools
        .call(
            "jobmutt_fetch_page",
            json!({"url":"http://127.0.0.1/secret"})
        )
        .is_err());
    assert!(tools
        .call(
            "jobmutt_fetch_page",
            json!({"url":"https://example.com/employer"})
        )
        .is_ok());
    assert_eq!(tools.sources.len(), 1);
    cancel.store(true, Ordering::SeqCst);
    assert!(tools
        .call(
            "jobmutt_fetch_page",
            json!({"url":"https://example.com/another"})
        )
        .is_err());
}

#[test]
fn draft_validation_accepts_multiple_captured_sources_and_rejects_forged_references() {
    let cancel = AtomicBool::new(false);
    let report = |_| Ok(());
    let mut tools = RetrievalTools::new(&Pages, &report, &cancel, None).unwrap();
    tools
        .call(
            "jobmutt_fetch_page",
            json!({"url":"https://example.com/board"}),
        )
        .unwrap();
    tools
        .call(
            "jobmutt_fetch_page",
            json!({"url":"https://example.com/employer"}),
        )
        .unwrap();
    let mut job = details(&tools.sources[0], &tools.sources[1]);
    assert_eq!(
        tools.call("jobmutt_check_job", json!({"job":job})).unwrap()["valid"],
        true
    );
    let mut paraphrase = job.clone();
    paraphrase["overview"]["value"] = json!("Keep builds reliable.");
    let feedback = tools
        .call("jobmutt_check_job", json!({"job":paraphrase}))
        .unwrap_err();
    assert!(feedback.contains("/overview/value"), "{feedback}");
    assert!(feedback.contains("stated"));
    paraphrase["overview"]["kind"] = json!("summary");
    assert_eq!(
        tools
            .call("jobmutt_check_job", json!({"job":paraphrase}))
            .unwrap()["valid"],
        true
    );
    job["requirementAnalysis"]["items"][0]["evidence"][0]["sourceId"] = json!(tools.sources[0].id);
    assert!(validate_details_sources(&job, &tools.sources).is_err());
    job["requirementAnalysis"]["review"]["sourceIds"] = json!(["uncaptured"]);
    assert!(tools.call("jobmutt_check_job", json!({"job":job})).is_err());
}

struct Researcher;
impl jobmutt_lib::job_imports::ImportProvider for Researcher {
    fn capabilities(&self) -> Result<jobmutt_lib::job_imports::Capabilities, String> {
        use jobmutt_lib::job_imports::*;
        Ok(Capabilities {
            status: "ready".into(),
            message: "Fixture".into(),
            models: vec![ModelOption {
                id: "fixture".into(),
                model: "fixture".into(),
                display_name: "Fixture".into(),
                is_default: true,
                default_reasoning_effort: "".into(),
                supported_reasoning_efforts: vec![],
            }],
        })
    }
    fn extract(
        &self,
        _: &Source,
        _: &jobmutt_lib::job_imports::Settings,
        _: &dyn Fn(Progress) -> Result<(), String>,
        _: &AtomicBool,
    ) -> Result<Value, String> {
        panic!("URL imports must be handed to the agent, not prefetched for the old extractor")
    }
    fn import(
        &self,
        _: &str,
        _: Option<&Source>,
        _: &jobmutt_lib::job_imports::Settings,
        retrieval: &dyn SourceProvider,
        report: &dyn Fn(Progress) -> Result<(), String>,
        cancel: &AtomicBool,
    ) -> Result<jobmutt_lib::job_imports::ImportOutput, String> {
        let board = retrieval.fetch("https://example.com/board", cancel)?;
        report(Progress::Source(board.clone()))?;
        let employer = retrieval.fetch("https://example.com/employer", cancel)?;
        report(Progress::Source(employer.clone()))?;
        Ok(jobmutt_lib::job_imports::ImportOutput {
            details: Some(details(&board, &employer)),
            sources: vec![board, employer],
            needs_source: None,
        })
    }
}
#[test]
fn agent_owns_retrieval_before_any_prefetch_and_all_sources_survive_reopening() {
    use jobmutt_lib::job_imports::{ImportService, SubmitImport};
    use std::sync::Arc;
    let root = tempfile::tempdir().unwrap();
    let service =
        ImportService::new(root.path().into(), Arc::new(Researcher), Arc::new(Pages)).unwrap();
    // The requested URL fails in Pages. A prefetch gate would prevent the agent from finding the employer.
    let run = service
        .submit(SubmitImport {
            id: uuid::Uuid::new_v4().to_string(),
            url: "https://example.com/blocked".into(),
            model: "fixture".into(),
            effort: "".into(),
            text: None,
        })
        .unwrap();
    service.process_next().unwrap();
    let history = service.read(&run.id, 0).unwrap();
    assert_eq!(history.status, "succeeded");
    let sources = history.attempts[0].sources.clone();
    assert_eq!(sources.len(), 2);
    drop(service);
    let restored =
        ImportService::new(root.path().into(), Arc::new(Researcher), Arc::new(Pages)).unwrap();
    assert_eq!(restored.snapshot().unwrap().jobs.len(), 1);
    for source in sources {
        assert_eq!(
            restored.read_source(&run.id, &source.id).unwrap().url,
            source.url
        );
    }
}
