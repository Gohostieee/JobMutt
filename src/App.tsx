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
  Plus,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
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
}: { repository?: ResumeRepository } = {}) {
  const [repository] = useState(
    () => suppliedRepository ?? createDefaultRepository(),
  );
  const [library, setLibrary] = useState<Library | null>(null);
  const [libraryError, setLibraryError] = useState("");
  const [screen, setScreen] = useState<Screen>({ kind: "library" });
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
    restoreFocus.current = true;
    selectionRequest.current++;
    setScreen({ kind: "library" });
    void refresh();
  }

  return (
    <div
      className={`app-shell ${screen.kind === "library" ? "" : "app-shell-viewer"}`}
    >
      <header className="app-header">
        <a
          className="brand"
          href="#"
          onClick={(event) => {
            event.preventDefault();
            back();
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
      </header>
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
          <div className="document-heading">
            <Button variant="ghost" className="back-button" onClick={back}>
              <ArrowLeft /> My resumes
            </Button>
            {screen.kind === "viewer" && (
              <>
                <h1>{screen.record.name}</h1>
                <span className="sample-badge">Sample details</span>
              </>
            )}
          </div>
          {screen.kind === "viewer" ? (
            <Suspense
              fallback={
                <div className="state-panel" role="status">
                  <LoaderCircle className="animate-spin" />
                  <p>Preparing the viewer…</p>
                </div>
              }
            >
              <ResumeViewer key={screen.record.id} record={screen.record} />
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
