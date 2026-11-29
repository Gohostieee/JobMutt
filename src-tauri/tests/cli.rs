use jobmutt_lib::{
    cli::{
        api::{Workspace, WorkspaceChange},
        bridge::{self, AppBridge},
        documents::DocumentEngine,
    },
    codex::{Connection, GenerateRequest, Generator},
    edit_jobs::EditJobService,
    job_imports::{
        Capabilities, EffortOption, ImportProvider, ImportService, ModelOption, Progress, Settings,
    },
    job_source::{Source, SourceProvider},
    profile::ProfileRepository,
    profile_imports::{ResumeImportProvider, ResumeImportService},
    resumes::ResumeRepository,
};
use serde_json::{json, Value};
use std::{
    fs,
    io::Write,
    path::Path,
    process::{Command, Stdio},
    sync::{atomic::AtomicBool, Arc, Mutex},
};

struct Agent;
impl DocumentEngine for Agent {
    fn execute(&self, task: Value) -> Result<Value, String> {
        if task["kind"] == "fromProfile" {
            let mut data = task["profile"]["data"].clone();
            data["metadata"]["notes"] = json!("");
            data["metadata"]["page"]["format"] = task["format"].clone();
            return Ok(json!({"version":2,"id":task["id"],"name":task["name"],"createdAt":task["createdAt"],"updatedAt":task["updatedAt"],"data":data,
                "presentation":{"renderer":"pdfkit","template":"classic-serif","version":1}}));
        }
        Ok(json!({"pdf":b"%PDF-1.7\nfixture document".to_vec(),"previews":[b"\x89PNG\r\n\x1a\nfixture page".to_vec()],
            "report":{"passed":task["record"]["name"] != "Invalid layout","pageCount":1,"pages":[{"number":1,"text":"Fixture"}],"errors":[],"warnings":[],"reviewRequired":["Visual review"]}}))
    }
}
impl Generator for Agent {
    fn connection(&self) -> Result<Connection, String> {
        Ok(Connection::ready("fixture"))
    }
    fn login(&self) -> Result<String, String> {
        Err("Not used".into())
    }
    fn generate(&self, _: GenerateRequest, _: &AtomicBool) -> Result<Value, String> {
        Ok(json!({"replacement":"Built accessible tools with engineering partners."}))
    }
}
impl ImportProvider for Agent {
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
        _: &dyn Fn(Progress) -> Result<(), String>,
        _: &AtomicBool,
    ) -> Result<Value, String> {
        let fact = |text: &str, kind: &str| json!({"value":text,"kind":kind,"evidence":[{"sourceId":source.id,"quote":text}]});
        Ok(json!({
            "title":fact("Product Designer","stated"),"company":fact("Example Studio","stated"),
            "overview":fact("Design accessible tools.","summary"),"facts":[],"compensation":[],
            "postedDate":null,"availability":"unknown","warnings":[],
            "requirementAnalysis":{"version":2,"items":[{"id":"r1","category":"responsibility","text":"Design accessible tools.","evidence":[{"sourceId":source.id,"quote":"Design accessible tools."}]}],"review":{"sourceIds":[source.id],"notes":[]}}
        }))
    }
}
impl ResumeImportProvider for Agent {
    fn capabilities(&self) -> Result<Capabilities, String> {
        ImportProvider::capabilities(self)
    }
    fn extract_resume(
        &self,
        _: &str,
        _: &Settings,
        _: &dyn Fn(Progress) -> Result<(), String>,
        _: &AtomicBool,
    ) -> Result<Value, String> {
        let data: Value =
            serde_json::from_str(include_str!("../../tests/fixtures/upstream-sample.json"))
                .unwrap();
        let sections: serde_json::Map<String, Value> = data["sections"]
            .as_object()
            .unwrap()
            .iter()
            .map(|(name, section)| (name.clone(), section["items"].clone()))
            .collect();
        Ok(
            json!({"basics":data["basics"],"summary":data["summary"]["content"],"sections":sections,"customSections":data["customSections"],"warnings":[]}),
        )
    }
}
impl SourceProvider for Agent {
    fn fetch(&self, url: &str, _: &AtomicBool) -> Result<Source, String> {
        Source::pasted(
            url,
            "Product Designer at Example Studio. Design accessible tools.",
        )
    }
}

struct App {
    folder: tempfile::TempDir,
    resumes: Arc<ResumeRepository>,
    profiles: Arc<ProfileRepository>,
    imports: Arc<ImportService>,
    resume_imports: Arc<ResumeImportService>,
    edits: Arc<EditJobService>,
    changes: Arc<Mutex<Vec<WorkspaceChange>>>,
    server: Option<AppBridge>,
}
impl App {
    fn new() -> Self {
        Self::open(tempfile::tempdir().unwrap())
    }
    fn open(folder: tempfile::TempDir) -> Self {
        let resumes = Arc::new(ResumeRepository::new(folder.path().join("resumes")));
        let profiles = Arc::new(ProfileRepository::new(folder.path().join("profile")));
        let imports = Arc::new(
            ImportService::new(folder.path().join("job-imports"), Arc::new(Agent), Arc::new(Agent))
                .unwrap(),
        );
        let resume_imports = Arc::new(
            ResumeImportService::new(folder.path().join("profile/imports"), Arc::new(Agent))
                .unwrap(),
        );
        let edits = Arc::new(
            EditJobService::new(
                folder.path().join("resumes/.edit-jobs"),
                resumes.clone(),
                Arc::new(Agent),
            )
            .unwrap(),
        );
        let changes = Arc::new(Mutex::new(Vec::new()));
        let notify = changes.clone();
        let server = AppBridge::start(
            folder.path(),
            Workspace {
                resumes: resumes.clone(),
                profiles: profiles.clone(),
                imports: Ok(imports.clone()),
                resume_imports: Ok(resume_imports.clone()),
                edits: Ok(edits.clone()),
                generator: Arc::new(Agent),
                documents: Arc::new(Agent),
                changed: Arc::new(move |change| notify.lock().unwrap().push(change)),
            },
        )
        .unwrap();
        Self {
            folder,
            resumes,
            profiles,
            imports,
            resume_imports,
            edits,
            changes,
            server: Some(server),
        }
    }
    fn call(&self, operation: &str, arguments: Value) -> Value {
        tauri::async_runtime::block_on(bridge::call(self.folder.path(), operation, arguments))
            .unwrap()
    }
    fn error(&self, operation: &str, arguments: Value) -> String {
        tauri::async_runtime::block_on(bridge::call(self.folder.path(), operation, arguments))
            .unwrap_err()
    }
    fn process(&self, args: &[&str], input: &str) -> std::process::Output {
        let mut child = cli_at(self.folder.path())
            .args(args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        child
            .stdin
            .take()
            .unwrap()
            .write_all(input.as_bytes())
            .unwrap();
        child.wait_with_output().unwrap()
    }
    fn workspace(&self) -> Workspace {
        Workspace {
            resumes: self.resumes.clone(),
            profiles: self.profiles.clone(),
            imports: Ok(self.imports.clone()),
            resume_imports: Ok(self.resume_imports.clone()),
            edits: Ok(self.edits.clone()),
            generator: Arc::new(Agent),
            documents: Arc::new(Agent),
            changed: Arc::new(|_| {}),
        }
    }
    fn close(mut self) -> tempfile::TempDir {
        drop(self.server.take());
        self.folder
    }
    fn resume(&self) -> Value {
        resume_fixture()
    }
}

fn resume_fixture() -> Value {
    let data: Value =
        serde_json::from_str(include_str!("../../tests/fixtures/upstream-sample.json")).unwrap();
    json!({"version":2,"id":uuid::Uuid::new_v4().to_string(),"name":"CLI resume","createdAt":"2026-11-04T12:00:00.000Z","updatedAt":"2026-11-04T12:00:00.000Z","data":data,
        "presentation":{"renderer":"pdfkit","template":"classic-serif","version":1}})
}

fn cli() -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_jobmutt-cli"));
    for name in [
        "JOBMUTT_DATA_DIR",
        "JOBMUTT_TEST_IMPORT_DIR",
        "JOBMUTT_TEST_PROFILE_DIR",
        "JOBMUTT_TEST_RESUME_DIR",
        "DISPLAY",
        "WAYLAND_DISPLAY",
    ] {
        command.env_remove(name);
    }
    command
}

fn cli_at(root: &Path) -> Command {
    let mut command = cli();
    command.current_dir(root).arg("--data-dir").arg(root);
    command
}

fn cli_result(root: &Path, args: &[&str], payload: Option<Value>) -> Value {
    let mut command = cli_at(root);
    command.args(args);
    if let Some(payload) = payload {
        let input = tempfile::NamedTempFile::new_in(root).unwrap();
        serde_json::to_writer(input.as_file(), &payload).unwrap();
        cli_json(command.arg("--input").arg(input.path()).output().unwrap(), 0)["result"].clone()
    } else {
        cli_json(command.output().unwrap(), 0)["result"].clone()
    }
}

fn cli_json(output: std::process::Output, code: i32) -> Value {
    assert_eq!(
        output.status.code(),
        Some(code),
        "stdout: {}, stderr: {}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    let response: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(response["ok"], code == 0);
    response
}

#[test]
fn cli_builds_an_independent_resume_from_a_profile_and_reconciles_retries() {
    let app = App::new();
    let schema = app.call("get_workspace_schema", json!({}));
    let profile = json!({"version":1,"id":uuid::Uuid::new_v4().to_string(),"name":"Source career","createdAt":"2026-11-04T12:00:00.000Z","updatedAt":"2026-11-04T12:00:00.000Z","sectionOrder":[],"data":schema["defaultData"]});
    app.call("create_profile", json!({"candidate":profile}));
    let id = uuid::Uuid::new_v4().to_string();
    let args = ["resumes", "from-profile", profile["id"].as_str().unwrap(), "--id", &id, "--name", "Application resume", "--format", "letter"];
    let output = app.process(&args, "");
    assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stdout));
    let result: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(result["result"]["id"], id);
    assert_eq!(result["result"]["data"]["metadata"]["page"]["format"], "letter");
    assert!(app.process(&args, "").status.success());
    assert_eq!(app.resumes.list().unwrap().records.len(), 1);
    assert_eq!(app.call("open_profile", json!({"id":profile["id"]})), profile);
    let output = app.process(&["resumes", "from-profile", profile["id"].as_str().unwrap(), "--id", &id, "--name", "Different application"], "");
    assert!(!output.status.success());
    assert_eq!(app.resumes.open(&id).unwrap().name, "Application resume");
}

#[test]
fn cli_checks_and_exports_revision_bound_artifacts_and_protects_existing_files() {
    let app = App::new();
    let resume = app.resume();
    app.call("create_resume", json!({"record":resume}));
    let id = resume["id"].as_str().unwrap();
    let output = app.process(&["resumes", "check", id], "");
    assert!(output.status.success());
    let report: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(report["result"]["resumeId"], id);
    assert_eq!(report["result"]["updatedAt"], resume["updatedAt"]);
    let output = app.process(&["resumes", "export", id, "application.pdf"], "");
    assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stdout));
    let pdf_path = app.folder.path().join("application.pdf");
    let bytes = std::fs::read(&pdf_path).unwrap();
    assert!(bytes.starts_with(b"%PDF-"));
    assert!(!app.process(&["resumes", "export", id, "application.pdf"], "").status.success());
    assert_eq!(std::fs::read(&pdf_path).unwrap(), bytes);
    assert!(app.process(&["resumes", "export", id, "application.pdf", "--overwrite"], "").status.success());
    assert!(!app.process(&["resumes", "export", id, "application.txt"], "").status.success());
    let output = app.process(&["resumes", "preview", id, "preview"], "");
    assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stdout));
    assert!(app.folder.path().join("preview/page-001.png").is_file());
    assert!(app.folder.path().join("preview/report.json").is_file());
    assert_eq!(std::fs::read(app.folder.path().join("preview/resume.pdf")).unwrap(), bytes);
    assert!(!app.process(&["resumes", "preview", id, "preview"], "").status.success());
    let mut changed = resume.clone();
    changed["name"] = json!("Invalid layout");
    app.call("save_resume", json!({"record":changed,"previous":resume}));
    assert_eq!(app.process(&["resumes", "check", id], "").status.code(), Some(2));
    assert_eq!(app.process(&["resumes", "preview", id, "failed-preview"], "").status.code(), Some(2));
    assert!(app.folder.path().join("failed-preview/page-001.png").is_file());
    assert!(!app.process(&["resumes", "export", id, "failed.pdf"], "").status.success());
    assert!(!app.folder.path().join("failed.pdf").exists());
}

#[test]
fn document_bridge_delivers_each_request_once_and_returns_renderer_errors() {
    use jobmutt_lib::cli::documents::DocumentBridge;
    let (notify, notifications) = std::sync::mpsc::channel();
    let engine = Arc::new(DocumentBridge::new(move || { notify.send(()).unwrap(); }));
    let worker_engine = engine.clone();
    let worker = std::thread::spawn(move || worker_engine.execute(json!({"kind":"render"})));
    notifications.recv_timeout(std::time::Duration::from_secs(2)).unwrap();
    let tasks = engine.take_tasks();
    assert_eq!(tasks.len(), 1);
    assert!(engine.take_tasks().is_empty());
    engine.complete(&tasks[0].id, Err("The font cannot render this character.".into())).unwrap();
    assert!(worker.join().unwrap().unwrap_err().contains("font cannot render"));
    assert!(engine.complete(&tasks[0].id, Ok(json!({}))).is_err());
}

#[test]
fn cli_never_exports_a_resume_that_changed_during_rendering() {
    struct ConcurrentEdit(Arc<ResumeRepository>);
    impl DocumentEngine for ConcurrentEdit {
        fn execute(&self, task: Value) -> Result<Value, String> {
            let previous = self.0.open(task["record"]["id"].as_str().unwrap())?;
            let mut changed = previous.clone();
            changed.name = "Changed during rendering".into();
            self.0.save(changed, previous, false)?;
            Agent.execute(task)
        }
    }
    let app = App::new();
    let record = app.resume();
    app.call("create_resume", json!({"record":record}));
    let mut workspace = app.workspace();
    workspace.documents = Arc::new(ConcurrentEdit(app.resumes.clone()));
    let api = jobmutt_lib::cli::api::Api::new(workspace).unwrap();
    let output = app.folder.path().join("stale.pdf");
    assert!(api.execute("export_resume", json!({"id":record["id"],"output":output})).unwrap_err().contains("changed while rendering"));
    assert!(!output.exists());
}

#[test]
fn cli_discovers_the_running_app_and_protects_its_private_connection() {
    let app = App::new();
    assert_eq!(app.call("status", json!({}))["connected"], true);
    let output = app.process(&["status"], "");
    assert!(output.status.success());
    assert!(output.stderr.is_empty());
    let output: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(output["result"]["connected"], true);
    assert!(app
        .error("open_resume", json!({"id":"../../outside"}))
        .contains("Invalid command arguments"));
    assert!(app
        .error("list_profiles", json!({"unexpected":true}))
        .contains("Invalid command arguments"));
    assert!(app
        .error("not_a_command", json!({}))
        .contains("Unknown command"));
    let path = app.folder.path().join("cli/connection.json");
    let original = std::fs::read(&path).unwrap();
    let mut damaged: Value = serde_json::from_slice(&original).unwrap();
    damaged["token"] = json!("invalid");
    std::fs::write(&path, damaged.to_string()).unwrap();
    assert!(app
        .error("list_profiles", json!({}))
        .contains("no longer valid"));
    assert!(cli_json(app.process(&["profiles", "list"], ""), 1)["error"]
        .as_str()
        .unwrap()
        .contains("no longer valid"));
    std::fs::write(&path, original).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            std::fs::metadata(path).unwrap().permissions().mode() & 0o777,
            0o600
        );
        assert_eq!(
            std::fs::metadata(app.folder.path().join("cli"))
                .unwrap()
                .permissions()
                .mode()
                & 0o777,
            0o700
        );
    }
}

#[test]
fn cli_reconnects_after_restart_and_only_one_app_can_own_a_workspace() {
    let mut app = App::new();
    assert!(AppBridge::start(app.folder.path(), app.workspace())
        .err()
        .unwrap()
        .contains("Another JobMutt app"));
    assert_eq!(app.call("status", json!({}))["connected"], true);
    drop(app.server.take());
    assert!(!app.folder.path().join("cli/connection.json").exists());
    assert!(app
        .error("list_profiles", json!({}))
        .contains("Open the JobMutt"));
    app.server = Some(AppBridge::start(app.folder.path(), app.workspace()).unwrap());
    assert_eq!(app.call("status", json!({}))["connected"], true);
}

#[cfg(unix)]
#[test]
fn cli_releases_workspace_lock_before_inherited_child_descriptors_close() {
    use std::{io::Read, os::unix::{net::UnixStream, process::CommandExt}};
    let mut app = App::new();
    let (mut parent, mut gate) = UnixStream::pair().unwrap();
    let mut command = Command::new(env!("CARGO_BIN_EXE_jobmutt-cli"));
    command.arg("--version").stdout(Stdio::null());
    // Hold the forked child before exec closes its inherited file descriptors.
    unsafe { command.pre_exec(move || {
        gate.write_all(&[1])?;
        let mut ready = [0];
        gate.read_exact(&mut ready)?;
        Ok(())
    }); }
    let child = std::thread::spawn(move || command.spawn().unwrap().wait().unwrap());
    let mut ready = [0];
    parent.read_exact(&mut ready).unwrap();
    drop(app.server.take());
    let restarted = AppBridge::start(app.folder.path(), app.workspace());
    parent.write_all(&[1]).unwrap();
    assert!(child.join().unwrap().success());
    app.server = Some(restarted.expect("Closing the bridge must release its lock even while a forked child still holds the descriptor"));
}

#[test]
fn cli_help_and_schemas_work_offline_and_errors_are_machine_readable() {
    let folder = tempfile::tempdir().unwrap();
    let isolated = folder.path().join("missing-app");
    let run = |args: &[&str]| {
        Command::new(env!("CARGO_BIN_EXE_jobmutt-cli"))
            .arg("--data-dir")
            .arg(&isolated)
            .args(args)
            .output()
            .unwrap()
    };
    let output = run(&["--help"]);
    assert!(output.status.success());
    assert!(String::from_utf8(output.stdout)
        .unwrap()
        .contains("profiles save"));
    let output = run(&["commands"]);
    let commands: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert!(output.status.success());
    assert!(commands["result"].as_array().unwrap().len() >= 30);
    assert!(commands["result"]
        .as_array()
        .unwrap()
        .iter()
        .any(|definition| definition["command"] == "profiles save"));
    let output = run(&["schema"]);
    assert!(output.status.success());
    let schema: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert!(schema["result"]["defaultData"]["sections"].is_object());
    for args in [
        vec!["unknown"],
        vec!["resumes", "get"],
        vec!["profiles", "list", "extra"],
        vec!["profiles", "list", "--json", "[]"],
    ] {
        let output = run(&args);
        assert_eq!(output.status.code(), Some(1));
        assert!(output.stderr.is_empty());
        assert_eq!(
            serde_json::from_slice::<Value>(&output.stdout).unwrap()["ok"],
            false
        );
    }
    assert!(!isolated.exists());
}

#[test]
fn standalone_cli_persists_and_reopens_the_desktop_workspace() {
    let folder = tempfile::tempdir().unwrap();
    let root = folder.path();
    let schema = cli_result(root, &["schema"], None);
    let profile = json!({
        "version":1,"id":uuid::Uuid::new_v4().to_string(),"name":"Local career",
        "createdAt":"2026-11-04T12:00:00.000Z","updatedAt":"2026-11-04T12:00:00.000Z",
        "sectionOrder":[],"data":schema["defaultData"]
    });
    let status = cli_result(root, &["status"], None);
    assert_eq!(status["connected"], false);
    assert_eq!(cli_result(root, &["profiles", "list"], None)["profiles"], json!([]));
    assert_eq!(
        cli_result(root, &["profiles", "create"], Some(json!({"candidate":profile})))["activeProfileId"],
        profile["id"]
    );
    assert_eq!(cli_result(root, &["profiles", "active"], None), profile);
    let resume = resume_fixture();
    let id = resume["id"].as_str().unwrap();
    assert_eq!(
        cli_result(root, &["resumes", "create"], Some(json!({"record":resume}))),
        resume
    );
    assert_eq!(cli_result(root, &["resumes", "get", id], None), resume);

    let mut updated = resume.clone();
    updated["name"] = json!("Updated locally");
    updated["updatedAt"] = json!("2026-11-04T13:00:00.000Z");
    assert_eq!(
        cli_result(root, &["resumes", "save"], Some(json!({"record":updated,"previous":resume}))),
        updated
    );
    assert!(!root.join("cli/connection.json").exists());
    assert!(!root.join("job-imports").exists());
    assert!(!root.join("resumes/.edit-jobs").exists());

    let app = App::open(folder);
    assert_eq!(app.call("open_profile", json!({"id":profile["id"]})), profile);
    assert_eq!(app.call("open_resume", json!({"id":id})), updated);
    let mut via_app = updated.clone();
    via_app["name"] = json!("Updated through IPC");
    via_app["updatedAt"] = json!("2026-11-04T14:00:00.000Z");
    let payload = json!({"record":via_app,"previous":updated}).to_string();
    assert_eq!(
        cli_json(app.process(&["resumes", "save", "--input", "-"], &payload), 0)["result"],
        via_app
    );
    assert_eq!(app.changes.lock().unwrap().last().unwrap().domain, "resumes");
    let folder = app.close();
    assert_eq!(cli_result(folder.path(), &["resumes", "get", id], None), via_app);
}

#[test]
fn standalone_cli_migrates_the_existing_resume_and_keeps_its_backup() {
    let folder = tempfile::tempdir().unwrap();
    let root = folder.path();
    let resume = resume_fixture();
    let id = resume["id"].as_str().unwrap();
    let mut legacy = resume.clone();
    legacy["version"] = json!(1);
    legacy["data"] =
        serde_json::from_str(include_str!("../../tests/fixtures/legacy-sample.json")).unwrap();
    let previous_bytes = serde_json::to_vec_pretty(&legacy).unwrap();
    fs::create_dir(root.join("resumes")).unwrap();
    fs::write(root.join(format!("resumes/{id}.json")), &previous_bytes).unwrap();
    assert_eq!(cli_result(root, &["resumes", "get", id], None), legacy);
    assert_eq!(
        cli_result(root, &["resumes", "migrate"], Some(json!({"record":resume,"previous":legacy}))),
        resume
    );
    assert_eq!(
        fs::read(root.join(format!("resumes/backups-v1/{id}.json"))).unwrap(),
        previous_bytes
    );
    assert_eq!(cli_result(root, &["resumes", "get", id], None), resume);
    assert!(!root.join("cli/connection.json").exists());
}

#[test]
fn standalone_cli_serializes_checked_resume_saves() {
    let folder = tempfile::tempdir().unwrap();
    let root = folder.path();
    let resume = resume_fixture();
    let id = resume["id"].as_str().unwrap();
    cli_result(root, &["resumes", "create"], Some(json!({"record":resume})));
    let start_save = |name: &str| {
        let mut changed = resume.clone();
        changed["name"] = json!(name);
        changed["updatedAt"] = json!("2026-11-04T13:00:00.000Z");
        let input = root.join(format!("{name}.json"));
        fs::write(&input, json!({"record":changed,"previous":resume}).to_string()).unwrap();
        cli_at(root)
            .args(["resumes", "save", "--input"])
            .arg(input)
            .stdout(Stdio::piped())
            .spawn()
            .unwrap()
    };
    let first = start_save("first");
    let second = start_save("second");
    let mut records = [first.wait_with_output().unwrap(), second.wait_with_output().unwrap()];
    records.sort_by_key(|output| output.status.code());
    let [success, conflict] = records;
    assert!(cli_json(conflict, 1)["error"]
        .as_str()
        .unwrap()
        .contains("changed elsewhere"));
    assert_eq!(
        cli_result(root, &["resumes", "get", id], None),
        cli_json(success, 0)["result"]
    );
}

#[test]
fn closed_app_ignores_stale_connection_but_rejects_desktop_only_operations() {
    let folder = tempfile::tempdir().unwrap();
    let root = folder.path();
    let connection = root.join("cli/connection.json");
    fs::create_dir(root.join("cli")).unwrap();
    fs::write(&connection, b"stale metadata").unwrap();
    let id = "00000000-0000-4000-8000-000000000001";
    assert_eq!(cli_result(root, &["jobs", "list"], None)["jobs"], json!([]));
    for (args, reason) in [
        (vec!["resumes", "check", id], "desktop webview"),
        (vec!["edits", "retry", id, id], "background worker"),
    ] {
        let result = cli_json(cli_at(root).args(args).output().unwrap(), 1);
        let error = result["error"].as_str().unwrap();
        assert!(error.contains("Open the JobMutt desktop app"));
        assert!(error.contains(reason));
    }
    assert_eq!(fs::read(connection).unwrap(), b"stale metadata");
    assert!(!root.join("resumes").exists());
}

#[test]
fn standalone_never_opens_stores_during_desktop_startup_without_a_listener() {
    let folder = tempfile::tempdir().unwrap();
    let root = folder.path();
    let owner = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create_new(true)
        .open(root.join(".workspace.lock"))
        .unwrap();
    owner.lock_shared().unwrap();
    let output = cli_at(root).args(["jobs", "list"]).output().unwrap();
    assert!(cli_json(output, 1)["error"]
        .as_str()
        .unwrap()
        .contains("workspace is in use"));
    assert!(!root.join("job-imports").exists());
    owner.unlock().unwrap();
    assert_eq!(cli_result(root, &["jobs", "list"], None)["jobs"], json!([]));
}

#[cfg(target_os = "linux")]
#[test]
fn standalone_resolves_the_normal_linux_data_path_without_an_override() {
    let folder = tempfile::tempdir().unwrap();
    let root = folder.path();
    let profiles = ProfileRepository::new(root.join("com.jobmutt.app/profile"));
    let schema = cli_result(root, &["schema"], None);
    let profile = json!({
        "version":1,"id":uuid::Uuid::new_v4().to_string(),"name":"Default workspace",
        "createdAt":"2026-11-04T12:00:00.000Z","updatedAt":"2026-11-04T12:00:00.000Z",
        "sectionOrder":[],"data":schema["defaultData"]
    });
    profiles.create(serde_json::from_value(profile.clone()).unwrap()).unwrap();
    let output = cli()
        .env("XDG_DATA_HOME", root)
        .args(["profiles", "active"])
        .output()
        .unwrap();
    assert_eq!(cli_json(output, 0)["result"], profile);
    assert!(!root.join("com.jobmutt.app/cli/connection.json").exists());
}

#[test]
fn cli_reads_json_files_stdin_and_inline_input_and_round_trips_a_resume() {
    let app = App::new();
    let resume = app.resume();
    let payload = json!({"record":resume}).to_string();
    let output = app.process(&["resumes", "create", "--input", "-"], &payload);
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stdout)
    );
    let output = app.process(&["resumes", "get", resume["id"].as_str().unwrap()], "");
    assert!(output.status.success());
    assert_eq!(
        serde_json::from_slice::<Value>(&output.stdout).unwrap()["result"],
        resume
    );
    let mut updated = resume.clone();
    updated["name"] = json!("CLI resume update");
    let file = app.folder.path().join("changes.json");
    std::fs::write(
        &file,
        json!({"record":updated,"previous":resume}).to_string(),
    )
    .unwrap();
    let output = app.process(
        &[
            "resumes",
            "save",
            "--input",
            file.to_str().unwrap(),
            "--pretty",
        ],
        "",
    );
    assert!(output.status.success());
    let output = app.process(
        &[
            "call",
            "open_resume",
            "--json",
            &json!({"id":resume["id"]}).to_string(),
        ],
        "",
    );
    assert_eq!(
        serde_json::from_slice::<Value>(&output.stdout).unwrap()["result"],
        updated
    );
    let output = app.process(
        &[
            "resumes",
            "save",
            "--json",
            &json!({"record":resume,"previous":resume}).to_string(),
        ],
        "",
    );
    assert_eq!(output.status.code(), Some(1));
    assert!(
        serde_json::from_slice::<Value>(&output.stdout).unwrap()["error"]
            .as_str()
            .unwrap()
            .contains("changed elsewhere")
    );
}

#[test]
fn cli_edits_every_resume_and_profile_field_and_rejects_stale_or_invalid_saves() {
    let app = App::new();
    let schema = app.call("get_workspace_schema", json!({}));
    let mut profile = json!({"version":1,"id":uuid::Uuid::new_v4().to_string(),"name":"Career","createdAt":"2026-11-04T12:00:00.000Z","updatedAt":"2026-11-04T12:00:00.000Z","sectionOrder":[],"data":schema["defaultData"]});
    app.call("create_profile", json!({"candidate":profile}));
    assert_eq!(app.call("load_profile", json!({})), profile);
    let original = app.call("open_profile", json!({"id":profile["id"]}));
    profile["name"] = json!("Updated career");
    profile["data"]["basics"]["name"] = json!("Avery Example");
    profile["data"]["summary"]["content"] = json!("<p>Updated by a local agent.</p>");
    profile["sectionOrder"] = json!(["summary", "experience"]);
    app.call(
        "save_profile",
        json!({"candidate":profile,"previous":original}),
    );
    assert_eq!(
        serde_json::to_value(app.profiles.load().unwrap().unwrap()).unwrap(),
        profile
    );
    let mut stale = original.clone();
    stale["name"] = json!("Stale writer");
    assert!(app
        .error(
            "save_profile",
            json!({"candidate":stale,"previous":original})
        )
        .contains("changed elsewhere"));
    let mut bad = profile.clone();
    bad["sectionOrder"] = json!(["missing-section"]);
    assert!(app
        .error("save_profile", json!({"candidate":bad,"previous":profile}))
        .contains("section order"));

    let resume = app.resume();
    assert_eq!(app.call("create_resume", json!({"record":resume})), resume);
    assert_eq!(app.call("create_resume", json!({"record":resume})), resume);
    let mut updated = resume.clone();
    updated["name"] = json!("Targeted resume");
    updated["data"]["basics"]["headline"] = json!("Senior product designer");
    updated["data"]["summary"]["content"] = json!("<p>Changed entire summary.</p>");
    updated["data"]["sections"]["experience"]["items"][0]["bullets"] =
        json!(["Shipped accessible tools."]);
    app.call("save_resume", json!({"record":updated,"previous":resume}));
    assert_eq!(
        serde_json::to_value(app.resumes.open(updated["id"].as_str().unwrap()).unwrap()).unwrap(),
        updated
    );
    let mut stale = resume.clone();
    stale["name"] = json!("Concurrent writer");
    assert!(app
        .error("save_resume", json!({"record":stale,"previous":resume}))
        .contains("changed elsewhere"));
    assert!(app
        .error("delete_resume", json!({"previous":resume}))
        .contains("changed elsewhere"));
    let mut bad = updated.clone();
    bad["data"]["basics"]["name"] = json!(123);
    assert!(app
        .error("save_resume", json!({"record":bad,"previous":updated}))
        .contains("resume contract"));
    let mut bad = app.resume();
    bad["data"] = json!({});
    assert!(app
        .error("create_resume", json!({"record":bad}))
        .contains("resume contract"));
    let mut bad = app.resume();
    bad["createdAt"] = json!("2026-11-04T12:00:00+00:00");
    assert!(app
        .error("create_resume", json!({"record":bad}))
        .contains("Invalid command arguments"));
    let mut bad = app.resume();
    bad["id"] = json!("11111111-1111-1111-1111-111111111111");
    assert!(app
        .error("create_resume", json!({"record":bad}))
        .contains("Invalid command arguments"));
    assert_eq!(
        app.call("open_resume", json!({"id":updated["id"]})),
        updated
    );
    assert_eq!(
        app.call("list_resumes", json!({}))["records"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    app.call("delete_resume", json!({"previous":updated}));
    assert!(app.resumes.list().unwrap().records.is_empty());

    let mut second = profile.clone();
    second["id"] = json!(uuid::Uuid::new_v4().to_string());
    app.call("create_profile", json!({"candidate":second}));
    app.call("activate_profile", json!({"id":profile["id"]}));
    assert!(app
        .error("delete_profile", json!({"previous":original}))
        .contains("changed elsewhere"));
    let remaining = app.call("delete_profile", json!({"previous":profile}));
    assert_eq!(remaining["activeProfileId"], second["id"]);
    app.call("delete_profile", json!({"previous":second}));
    assert!(app.profiles.list().unwrap().profiles.is_empty());
    assert!(app.call("load_profile", json!({})).is_null());
    assert!(app
        .changes
        .lock()
        .unwrap()
        .iter()
        .any(|change| change.domain == "resumes"));
    assert!(app
        .changes
        .lock()
        .unwrap()
        .iter()
        .any(|change| change.domain == "profiles"));
}

#[test]
fn cli_defaults_new_resumes_to_the_reference_presentation() {
    let app = App::new();
    let mut record = app.resume();
    record.as_object_mut().unwrap().remove("presentation");
    let created = app.call("create_resume", json!({"record":record}));
    assert_eq!(created["presentation"], json!({"renderer":"pdfkit","template":"classic-serif","version":1}));
    assert_eq!(app.call("create_resume", json!({"record":record})), created);
    assert_eq!(app.call("open_resume", json!({"id":record["id"]})), created);
    assert_eq!(created["data"], record["data"]);

    let mut explicit = app.resume();
    explicit["presentation"]["template"] = json!("single-column");
    assert_eq!(app.call("create_resume", json!({"record":explicit})), explicit);

    let mut legacy = app.resume();
    legacy.as_object_mut().unwrap().remove("presentation");
    app.resumes.create(serde_json::from_value(legacy.clone()).unwrap()).unwrap();
    assert_eq!(app.call("open_resume", json!({"id":legacy["id"]})), legacy);
    let mut edited = legacy.clone();
    edited["name"] = json!("Edited legacy resume");
    assert_eq!(app.call("save_resume", json!({"record":edited,"previous":legacy})), edited);
}

#[test]
fn cli_round_trips_pdfkit_presentation_and_rejects_unknown_template_versions() {
    let app = App::new();
    let mut record = app.resume();
    record["presentation"] = json!({"renderer":"pdfkit","template":"classic-serif","version":1});
    let saved = app.call("create_resume", json!({"record":record}));
    assert_eq!(saved["presentation"], record["presentation"]);
    let mut changed = saved.clone();
    changed["name"] = json!("Updated PDFKit resume");
    app.call("save_resume", json!({"record":changed,"previous":saved}));
    assert_eq!(app.call("open_resume", json!({"id":record["id"]}))["presentation"], record["presentation"]);
    let mut invalid = changed.clone();
    invalid["presentation"]["version"] = json!(2);
    assert!(!app.error("save_resume", json!({"record":invalid,"previous":changed})).is_empty());
    assert_eq!(app.call("open_resume", json!({"id":record["id"]}))["name"], "Updated PDFKit resume");
}

#[test]
fn cli_shares_job_sources_background_imports_and_edit_history_with_the_app() {
    let app = App::new();
    assert_eq!(
        app.call("import_capabilities", json!({}))["status"],
        "ready"
    );
    let request = json!({"id":uuid::Uuid::new_v4().to_string(),"url":"https://example.com/jobs/designer","model":"fixture","effort":"medium"});
    let run = app.call("submit_import", json!({"request":request}));
    assert_eq!(run["status"], "queued");
    app.imports.process_next().unwrap();
    let run = app.call("read_import", json!({"id":run["id"]}));
    assert_eq!(run["status"], "succeeded");
    assert!(!run["events"].as_array().unwrap().is_empty());
    let jobs = app.call("list_jobs", json!({}));
    let job = &jobs["jobs"][0];
    assert_eq!(app.call("open_job", json!({"id":job["id"]})), *job);
    let source = app.call(
        "read_import_source",
        json!({"id":run["id"],"sourceId":run["source"]["id"]}),
    );
    assert!(source.to_string().contains("Design accessible tools."));
    assert!(app
        .error(
            "read_import_source",
            json!({"id":run["id"],"sourceId":"outside"})
        )
        .contains("does not belong"));
    assert!(app.call(
        "read_import",
        json!({"id":run["id"],"after":run["sequence"]})
    )["events"]
        .as_array()
        .unwrap()
        .is_empty());

    let request = json!({"id":uuid::Uuid::new_v4().to_string(),"name":"Extracted profile","sourceName":"resume.txt","text":"Synthetic resume with a complete career history and readable source text.","model":"fixture","effort":"medium"});
    app.call("submit_resume_import", json!({"request":request}));
    app.resume_imports.process_next().unwrap();
    let extracted = app.call("list_resume_imports", json!({}));
    assert_eq!(extracted[0]["status"], "succeeded");
    app.call(
        "create_profile",
        json!({"candidate":extracted[0]["result"]}),
    );
    assert_eq!(app.profiles.list().unwrap().profiles.len(), 1);

    let resume = app.resume();
    app.call("create_resume", json!({"record":resume}));
    let edit = app.call("submit_edit", json!({"request":{"id":uuid::Uuid::new_v4().to_string(),"previous":resume,"target":{"sectionId":"experience","itemId":resume["data"]["sections"]["experience"]["items"][0]["id"],"bullet":0},"instruction":"Make this concise"}}));
    app.edits.process_next().unwrap();
    let edits = app.call("list_edit_jobs", json!({}));
    assert_eq!(edits[0]["status"], "succeeded");
    let undone = app.call("undo_edit", json!({"id":edit["id"]}));
    assert_eq!(undone["undone"], true);
    assert_eq!(
        app.call("open_resume", json!({"id":resume["id"]}))["data"],
        resume["data"]
    );

    let folder = app.close();
    let root = folder.path();
    assert!(!root.join("cli/connection.json").exists());
    assert_eq!(
        cli_result(root, &["jobs", "get", job["id"].as_str().unwrap()], None),
        *job
    );
    assert_eq!(
        cli_result(
            root,
            &["imports", "source", run["id"].as_str().unwrap(), run["source"]["id"].as_str().unwrap()],
            None,
        ),
        source
    );
    assert_eq!(cli_result(root, &["resume-imports", "list"], None), extracted);
    assert_eq!(cli_result(root, &["edits", "list"], None)[0], undone);
}
