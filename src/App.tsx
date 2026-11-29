import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { isTauri } from "@tauri-apps/api/core";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  FilePlus2,
  FileText,
  LoaderCircle,
  PawPrint,
  PencilLine,
  Plus,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import ProfileWorkspace from "@/profile/ProfileWorkspace";
import { createDefaultProfileRepository, type ProfileRepository } from "@/profile/repository";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useWorkspaceChanges } from "@/lib/workspace-events";
import ExperienceEditor from "@/resume/ExperienceEditor";
import { createDefaultEditService, jobLabel, type Connection, type EditJob, type EditService } from "@/resume/edit-service";
import { EditActivity } from "@/resume/EditActivity";
import {
  createDefaultRepository,
  createSampleResume,
  readableError,
  type Library,
  type ResumeRecord,
  type ResumeRepository,
} from "@/resume/repository";

const ResumeViewer = lazy(() => import("@/resume/ResumeViewer"));
type Screen =
  | { kind: "library" }
  | { kind: "loading"; id: string }
  | { kind: "viewer"; record: ResumeRecord }
  | { kind: "error"; id: string; message: string };

export default function App({
  repository: suppliedRepository,
  editService: suppliedEditService,
  profileRepository: suppliedProfileRepository,
}: { repository?: ResumeRepository; editService?: EditService; profileRepository?: ProfileRepository } = {}) {
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileRepository] = useState(() => suppliedProfileRepository ?? createDefaultProfileRepository());
  const [repository] = useState(
    () => suppliedRepository ?? createDefaultRepository(),
  );
  const [library, setLibrary] = useState<Library | null>(null);
  const [editService] = useState(() => suppliedEditService ?? createDefaultEditService());
  const [jobs, setJobs] = useState<EditJob[]>([]);
  const [jobsError, setJobsError] = useState("");
  const [connection, setConnection] = useState<Connection>({ status: "checking", model: null, message: "Checking Codex" });
  const [connectionOpen, setConnectionOpen] = useState(false);
  const [libraryError, setLibraryError] = useState("");
  const [screen, setScreen] = useState<Screen>({ kind: "library" });
  const [editing, setEditing] = useState(false);
  const currentScreen = useRef(screen);
  const manualEditing = useRef(editing);
  currentScreen.current = screen; manualEditing.current = editing;
  const knownJobs = useRef(new Map<string, string>());
  const jobsRequest = useRef(0);
  const [creating, setCreating] = useState(false);
  const [creationError, setCreationError] = useState("");
  const candidate = useRef<ResumeRecord | null>(null);
  const creationPending = useRef(false);
  const listRequest = useRef(0),
    selectionRequest = useRef(0);
  const newButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<string | null>(null);
  const restoreFocus = useRef(false);

  const refresh = useCallback(async () => {
    const request = ++listRequest.current;
    setLibraryError("");
    try {
      const next = await repository.list();
      if (request === listRequest.current) setLibrary(next);
    } catch (error) {
      if (request === listRequest.current)
        setLibraryError(
          readableError(error, "Your resume library could not be loaded."),
        );
    }
  }, [repository]);

  const loadSavedChange = useCallback(async (id: string) => {
    void refresh();
    const current = currentScreen.current;
    if (manualEditing.current || current.kind !== "viewer" || current.record.id !== id) return;
    const request = selectionRequest.current;
    try {
      const record = await repository.open(id);
      if (request === selectionRequest.current && !manualEditing.current && currentScreen.current.kind === "viewer" && currentScreen.current.record.id === id)
        setScreen({ kind: "viewer", record });
    } catch (error) {
      const message = readableError(error, "The saved change could not be reopened.");
      if (
        request === selectionRequest.current &&
        !manualEditing.current &&
        currentScreen.current.kind === "viewer" &&
        currentScreen.current.record.id === id
      ) setScreen({ kind: "error", id, message });
      setJobsError(message);
    }
  }, [repository, refresh]);

  useWorkspaceChanges(({ domain }) => {
    if (domain !== "resumes") return;
    const current = currentScreen.current;
    if (current.kind === "viewer") void loadSavedChange(current.record.id);
    else void refresh();
  });

  const refreshJobs = useCallback(async () => {
    const request = ++jobsRequest.current;
    try {
      const next = await editService.list();
      if (request !== jobsRequest.current) return;
      setJobs(next); setJobsError("");
      for (const job of next) {
        const revision = `${job.updatedAt}:${job.status}:${job.undone}`;
        if (job.status === "succeeded" && knownJobs.current.get(job.id) !== revision) void loadSavedChange(job.resumeId);
        knownJobs.current.set(job.id, revision);
      }
    } catch (error) { if (request === jobsRequest.current) setJobsError(readableError(error, "Resume changes could not be loaded.")); }
  }, [editService, loadSavedChange]);
  const checkConnection = useCallback(async () => {
    setConnection({ status: "checking", model: null, message: "Checking Codex" });
    try { setConnection(await editService.connection()); }
    catch (error) { setConnection({ status: "error", model: null, message: readableError(error, "Codex is unavailable.") }); }
  }, [editService]);
  useEffect(() => { void checkConnection(); }, [checkConnection]);
  useEffect(() => {
    let disposed = false;
    let timeout: ReturnType<typeof setTimeout>;
    const poll = async () => { if (disposed) return; await refreshJobs(); if (!disposed) timeout = setTimeout(() => void poll(), 500); };
    void poll();
    return () => { disposed = true; jobsRequest.current++; clearTimeout(timeout); };
  }, [refreshJobs]);

  useEffect(() => {
    void refresh();
    return () => {
      listRequest.current++;
      selectionRequest.current++;
    };
  }, [refresh]);
  useEffect(() => {
    if (screen.kind !== "library" || !restoreFocus.current) return;
    const frame = requestAnimationFrame(() => {
      const selected = returnFocus.current
        ? document.getElementById(`resume-${returnFocus.current}`)
        : null;
      (selected ?? newButton.current)?.focus();
      restoreFocus.current = false;
    });
    return () => cancelAnimationFrame(frame);
  }, [screen.kind, library]);

  async function open(id: string) {
    setEditing(false);
    const request = ++selectionRequest.current;
    returnFocus.current = id;
    setScreen({ kind: "loading", id });
    try {
      const record = await repository.open(id);
      if (request === selectionRequest.current)
        setScreen({ kind: "viewer", record });
    } catch (error) {
      if (request === selectionRequest.current)
        setScreen({
          kind: "error",
          id,
          message: readableError(error, "This resume could not be opened."),
        });
    }
  }
  async function create() {
    if (creationPending.current) return;
    creationPending.current = true;
    setCreating(true);
    setCreationError("");
    const request = ++selectionRequest.current;
    try {
      candidate.current ??= createSampleResume();
      const record = await repository.create(candidate.current);
      candidate.current = null;
      returnFocus.current = record.id;
      if (request === selectionRequest.current)
        setScreen({ kind: "viewer", record });
      void refresh();
    } catch (error) {
      setCreationError(
        readableError(
          error,
          "Your resume could not be saved. Please try again.",
        ),
      );
    } finally {
      creationPending.current = false;
      setCreating(false);
    }
  }
  function back() {
    setEditing(false);
    restoreFocus.current = true;
    selectionRequest.current++;
    setScreen({ kind: "library" });
    void refresh();
  }

  if (profileOpen) return <ProfileWorkspace repository={profileRepository} onLeave={() => setProfileOpen(false)} />;

  return (
    <div
      className={`app-shell ${screen.kind === "library" ? "" : "app-shell-viewer"}`}
    >
      <header className="app-header">
        {screen.kind === "library" ? (
          <>
            <a
              className="brand"
              href="#"
              onClick={(event) => {
                event.preventDefault();
                if (!editing) back();
              }}
              aria-label="JobMutt home"
            >
              <span className="brand-mark">
                <PawPrint size={21} aria-hidden="true" />
              </span>
              <span>
                JobMutt<span className="brand-dot">.</span>
              </span>
            </a>
            <div className="device-note">
              <span className="status-dot" />
              <span>
                {isTauri()
                  ? "Saved on this device"
                  : "Browser preview · separate library"}
              </span>
            </div>
          </>
        ) : (
          <>
            <Button
              variant="ghost"
              size="icon"
              className="back-button"
              aria-label="My resumes"
              title="Back to my resumes"
              onClick={back}
              disabled={editing}
            >
              <ArrowLeft />
            </Button>
            <h1
              className="document-title"
              title={screen.kind === "viewer" ? screen.record.name : undefined}
            >
              {screen.kind === "viewer"
                ? screen.record.name
                : screen.kind === "loading"
                  ? "Opening resume…"
                  : "Resume unavailable"}
            </h1>
            {screen.kind === "viewer" && !editing && (
              <Button
                className="document-edit"
                aria-label="Edit work experience"
                title="Edit work experience"
                onClick={() => setEditing(true)}
              >
                <PencilLine /> <span>Edit</span>
              </Button>
            )}
          </>
        )}
        <div className="header-actions">
          <ThemeToggle />
          <div className="codex-control">
            <Button size="sm" variant="outline" aria-expanded={connectionOpen} onClick={() => setConnectionOpen((open) => !open)}>
              {connection.status === "checking" && <LoaderCircle size={14} className="animate-spin" />}
              {connection.status === "ready" ? "Codex connected" : connection.status === "checking" ? "Checking Codex" : "Connect Codex"}
            </Button>
            {connectionOpen && <div className="codex-panel" role="region" aria-label="Codex connection">
              <strong>Codex connection</strong><p role="status">{connection.message}</p>
              <p>Selected resume text is sent to Codex when you request a change. Saved documents stay on this device.</p>
              {connection.status === "signed_out" && <Button size="sm" onClick={async () => {
                try { await editService.login(); setConnection({ ...connection, message: "Complete sign-in in your browser, then check connection." }); }
                catch (error) { setConnection({ ...connection, message: readableError(error, "Sign-in could not start.") }); }
              }}>Sign in to Codex</Button>}
              {connection.status === "missing" && <a href="https://developers.openai.com/codex/cli" target="_blank" rel="noreferrer">Install Codex CLI</a>}
              <Button size="sm" variant="outline" disabled={connection.status === "checking"} onClick={() => void checkConnection()}>Check connection</Button>
              <Button size="sm" variant="ghost" onClick={() => setConnectionOpen(false)}>Close</Button>
            </div>}
          </div>
        </div>
      </header>
      {jobsError && <div className="jobs-error" role="alert">{jobsError}<Button size="sm" variant="ghost" onClick={() => void refreshJobs()}>Retry loading changes</Button></div>}
      {screen.kind === "library" ? (
        <main className="library-main">
          <div className="library-heading">
            <div>
              <p className="eyebrow">YOUR NEXT OPPORTUNITY</p>
              <h1>My resumes</h1>
              <p className="library-subtitle">
                A home for every version of you.
              </p>
            </div>
            <div className="profile-library-actions">
            <Button variant="outline" onClick={() => setProfileOpen(true)}>Profile</Button>
            <Button
              ref={newButton}
              className="primary-action"
              onClick={() => void create()}
              disabled={creating}
            >
              {creating ? <LoaderCircle className="animate-spin" /> : <Plus />}
              {creating
                ? "Creating resume…"
                : creationError
                  ? "Retry creation"
                  : "New resume"}
            </Button>
            </div>
          </div>
          {creationError && (
            <div className="error-banner" role="alert">
              <div>
                <strong>Resume couldn’t be saved</strong>
                <p>{creationError}</p>
              </div>
            </div>
          )}
          {libraryError ? (
            <div className="state-panel error-panel" role="alert">
              <FileText size={30} />
              <h2>Couldn’t load your resumes</h2>
              <p>{libraryError}</p>
              <Button variant="outline" onClick={() => void refresh()}>
                <RefreshCw /> Try again
              </Button>
            </div>
          ) : !library ? (
            <div className="state-panel" role="status">
              <LoaderCircle className="animate-spin" />
              <p>Loading your resumes…</p>
            </div>
          ) : (
            <>
              {library.warnings.length > 0 && (
                <div className="warning-banner" role="status">
                  <strong>
                    {library.warnings.length}{" "}
                    {library.warnings.length === 1
                      ? "resume could"
                      : "resumes could"}{" "}
                    not be loaded.
                  </strong>
                  <p>
                    The original files are still safe. Your other resumes are
                    available below.
                  </p>
                  <details>
                    <summary>View details</summary>
                    <ul>
                      {library.warnings.map((warning, index) => (
                        <li key={`${warning.file}-${index}`}>
                          {warning.file}: {warning.message}
                        </li>
                      ))}
                    </ul>
                  </details>
                </div>
              )}
              {library.resumes.length === 0 ? (
                <section className="empty-library">
                  <div className="empty-illustration" aria-hidden="true">
                    <div className="paper-behind" />
                    <div className="paper-front">
                      <span className="paper-avatar" />
                      <span className="paper-title" />
                      <span className="paper-line" />
                      <span className="paper-line short" />
                      <span className="paper-divider" />
                      <span className="paper-line" />
                      <span className="paper-line" />
                      <span className="paper-line short" />
                      <span className="paper-check">
                        <Check size={18} />
                      </span>
                    </div>
                  </div>
                  <p className="eyebrow">A FRESH START</p>
                  <h2>Your next chapter starts here.</h2>
                  <p>
                    Create your first resume with sample details.
                    <br />
                    Open it, get a feel for the page, and start imagining what’s
                    next.
                  </p>
                  <Button
                    className="primary-action"
                    onClick={() => void create()}
                    disabled={creating}
                  >
                    <FilePlus2 /> Create your first resume
                  </Button>
                  <span className="empty-footnote">
                    No account needed. Just a place to begin.
                  </span>
                </section>
              ) : (
                <section className="resume-library" aria-label="Saved resumes">
                  <div className="list-caption">
                    <span>
                      {library.resumes.length}{" "}
                      {library.resumes.length === 1 ? "resume" : "resumes"}
                    </span>
                    <button
                      onClick={() => void refresh()}
                      aria-label="Refresh resumes"
                    >
                      <RefreshCw size={15} />
                    </button>
                  </div>
                  <div className="list-labels" aria-hidden="true">
                    <span>RESUME</span>
                    <span>LAST UPDATED</span>
                  </div>
                  <ul className="resume-list">
                    {library.resumes.map((resume) => (
                      <li key={resume.id}>
                        <button
                          id={`resume-${resume.id}`}
                          className="resume-row"
                          aria-label={`Open ${resume.name}`}
                          onClick={() => void open(resume.id)}
                          disabled={creating}
                        >
                          <span className="document-icon">
                            <FileText size={24} strokeWidth={1.5} />
                          </span>
                          <span className="resume-details">
                            <span className="resume-name">{resume.name}</span>
                            <span className="resume-description">
                              {resume.person}
                              {resume.headline && ` · ${resume.headline}`}
                            </span>
                          </span>
                          <span className="resume-date">
                            {jobs.filter((job) => job.resumeId === resume.id).at(-1) && <span className="resume-job-status" role="status">{jobLabel(jobs.filter((job) => job.resumeId === resume.id).at(-1)!)}</span>}
                            {new Date(resume.updatedAt).toLocaleDateString(
                              undefined,
                              {
                                month: "short",
                                day: "numeric",
                                year: "numeric",
                              },
                            )}
                          </span>
                          <ArrowUpRight className="row-arrow" size={19} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
          <footer className="library-footer">
            <ShieldCheck size={15} />
            <span>
              {isTauri()
                ? "Your resumes stay on your device. Ready whenever you are."
                : "Preview documents are saved in this browser, separately from the desktop app."}
            </span>
          </footer>
        </main>
      ) : (
        <main className="document-main">
          {screen.kind === "viewer" && <EditActivity record={screen.record} service={editService}
            jobs={jobs.filter((job) => job.resumeId === screen.record.id)} onChange={refreshJobs} />}
          {screen.kind === "viewer" && editing ? (
            <ExperienceEditor key={screen.record.id} record={screen.record}
              onCancel={() => setEditing(false)}
              onSave={async (draft) => {
                const saved = await repository.save(draft, screen.record);
                setScreen({ kind: "viewer", record: saved });
                setEditing(false);
                void refresh();
              }} />
          ) : screen.kind === "viewer" ? (
            <Suspense
              fallback={
                <div className="state-panel" role="status">
                  <LoaderCircle className="animate-spin" />
                  <p>Preparing the viewer…</p>
                </div>
              }
            >
              <ResumeViewer key={screen.record.id} record={screen.record} editService={editService} connection={connection}
                jobs={jobs.filter((job) => job.resumeId === screen.record.id)} onJobsChanged={refreshJobs} />
            </Suspense>
          ) : screen.kind === "loading" ? (
            <div className="state-panel" role="status">
              <LoaderCircle className="animate-spin" />
              <p>Opening your resume…</p>
            </div>
          ) : (
            <div className="state-panel error-panel" role="alert">
              <FileText size={30} />
              <h2>This resume couldn’t be opened</h2>
              <p>{screen.message}</p>
              <Button variant="outline" onClick={() => void open(screen.id)}>
                <RefreshCw /> Try again
              </Button>
            </div>
          )}
        </main>
      )}
    </div>
  );
}
