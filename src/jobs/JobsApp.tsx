import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  BriefcaseBusiness,
  Check,
  LoaderCircle,
  Moon,
  PawPrint,
  Plus,
  Sun,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import ProfileWorkspace from "@/profile/ProfileWorkspace";
import { createDefaultProfileRepository } from "@/profile/repository";
import {
  importLabel,
  importPending,
  type ImportCapabilities,
  type ImportRun,
  type ImportSnapshot,
} from "./model";
import { createDefaultImportService, type ImportService } from "./service";
import { ImportDialog, SourceFallback } from "./ImportDialog";
import { ImportActivity, type ActivityView } from "./ImportActivity";
import { JobOverview } from "./JobOverview";
import { errorText, preference, remember } from "./presentation";
import "./jobs.css";
const Resumes = lazy(() => import("@/App"));

export default function JobsApp({
  importService: supplied,
}: { importService?: ImportService } = {}) {
  const [service] = useState(() => supplied ?? createDefaultImportService());
  const [profileRepository] = useState(createDefaultProfileRepository);
  const [page, setPage] = useState("jobs");
  const [visitedResumes, setVisitedResumes] = useState(false);
  const [library, setLibrary] = useState<ImportSnapshot>({
    jobs: [],
    runs: [],
    warnings: [],
  });
  const [capabilities, setCapabilities] = useState<ImportCapabilities>({
    status: "checking",
    message: "Checking Codex",
    models: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [completion, setCompletion] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const knownStatuses = useRef(new Map<string, string>());
  const [selected, setSelected] = useState<string | null>(null);
  const [run, setRun] = useState<ImportRun | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [retryRun, setRetryRun] = useState<ImportRun | null>(null);
  const [query, setQuery] = useState("");
  const [dark, setDark] = useState(
    () =>
      preference("jobmutt.theme.v1") === "dark" ||
      (!preference("jobmutt.theme.v1") &&
        window.matchMedia?.("(prefers-color-scheme: dark)").matches),
  );
  const request = useRef(0);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const activityViews = useRef(new Map<string, ActivityView>());
  const activityView = (id: string) => {
    let view = activityViews.current.get(id);
    if (!view) {
      view = { following: true, scrollTop: 0, expanded: {} };
      activityViews.current.set(id, view);
    }
    return view;
  };
  const leaveGuard = useRef<((action: () => void) => void) | null>(null);
  const registerLeaveGuard = useCallback(
    (guard: ((action: () => void) => void) | null) => {
      leaveGuard.current = guard;
    },
    [],
  );
  const active = library.runs.filter(importPending);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", !!dark);
  }, [dark]);
  useEffect(() => {
    const observer = new MutationObserver(() =>
      setDark(document.documentElement.classList.contains("dark")),
    );
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    const system = window.matchMedia?.("(prefers-color-scheme: dark)");
    const followSystem = () => {
      if (!preference("jobmutt.theme.v1")) setDark(!!system?.matches);
    };
    system?.addEventListener("change", followSystem);
    return () => {
      observer.disconnect();
      system?.removeEventListener("change", followSystem);
    };
  }, []);
  const check = useCallback(async () => {
    try {
      setCapabilities(await service.capabilities());
    } catch (failure) {
      setCapabilities({
        status: "error",
        message: errorText(failure),
        models: [],
      });
    }
  }, [service]);
  useEffect(() => {
    void check();
  }, [check]);
  const refresh = useCallback(async () => {
    const token = ++request.current;
    try {
      const snapshot = await service.snapshot();
      if (token !== request.current) return;
      setLibrary(snapshot);
      setLoadError("");
      for (const item of snapshot.runs) {
        if (
          item.status === "succeeded" &&
          knownStatuses.current.has(item.id) &&
          knownStatuses.current.get(item.id) !== "succeeded"
        ) {
          const job = snapshot.jobs.find(
            (job) => job.importId === (item.duplicateOf ?? item.id),
          );
          setCompletion({
            id: item.duplicateOf ?? item.id,
            title: job?.details.title.value ?? "Imported job",
          });
        }
        knownStatuses.current.set(item.id, item.status);
      }
      setLoading(false);
      const id = selectedRef.current;
      if (id) {
        const current = await service.read(id);
        if (token === request.current && selectedRef.current === id)
          setRun(current);
      }
    } catch (failure) {
      if (token === request.current) {
        setLoadError(errorText(failure));
        setLoading(false);
      }
    }
  }, [service]);
  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      await refresh();
      if (!disposed) timer = setTimeout(() => void poll(), 750);
    }
    void poll();
    return () => {
      disposed = true;
      request.current++;
      clearTimeout(timer);
    };
  }, [refresh]);
  useEffect(() => {
    setRun(null);
    if (selected) void refresh();
  }, [selected, refresh]);
  const navigate = (destination: string, importId: string | null = null) => {
    const go = () => {
      setPage(destination);
      if (destination === "jobs") setSelected(importId);
      if (destination === "resumes") setVisitedResumes(true);
    };
    if (page === "profile" && leaveGuard.current) leaveGuard.current(go);
    else go();
  };
  const open = (id: string) => navigate("jobs", id);
  async function action(perform: () => Promise<ImportRun>) {
    try {
      const updated = await perform();
      setError("");
      setRun(updated);
      await refresh();
    } catch (failure) {
      setError(errorText(failure));
    }
  }
  const selectedJob = library.jobs.find((job) => job.importId === selected);
  const detail = selectedJob?.details ?? run?.details;
  const displayedRuns = library.runs
    .filter((item) => !item.duplicateOf)
    .filter((item) => {
      const job = library.jobs.find((job) => job.importId === item.id);
      return `${job?.details.title.value ?? ""} ${job?.details.company.value ?? ""} ${item.url}`
        .toLowerCase()
        .includes(query.toLowerCase());
    })
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <div className="jobs-shell">
      <header className="jobs-header">
        <button
          className="jobs-brand"
          onClick={() => navigate("jobs")}
          aria-label="JobMutt home"
        >
          <PawPrint size={27} />
          <span>
            JobMutt<span className="brand-dot">.</span>
          </span>
        </button>
        <nav aria-label="Main navigation">
          {[
            ["jobs", "My jobs"],
            ["profile", "Profile"],
            ["resumes", "Resumes"],
          ].map(([id, name]) => (
            <button
              key={id}
              aria-current={page === id ? "page" : undefined}
              onClick={() => navigate(id)}
            >
              {name}
            </button>
          ))}
        </nav>
        <div className="jobs-header-end">
          {completion && (
            <div className="jobs-completion" role="status">
              <button
                onClick={() => {
                  open(completion.id);
                  setCompletion(null);
                }}
              >
                Job saved: {completion.title}
              </button>
              <button
                aria-label="Dismiss saved job notification"
                onClick={() => setCompletion(null)}
              >
                <X size={13} />
              </button>
            </div>
          )}
          {active.length > 0 && (
            <button className="jobs-active" onClick={() => open(active[0].id)}>
              <LoaderCircle size={14} className="animate-spin" />
              {active.length} importing
            </button>
          )}
          <button
            className="jobs-connection"
            onClick={() => setImportOpen(true)}
          >
            <span
              className={
                capabilities.status === "ready"
                  ? "connection-dot ready"
                  : "connection-dot"
              }
            />
            {capabilities.status === "ready"
              ? "Codex connected"
              : "Connect Codex"}
          </button>
          <button
            className="jobs-theme"
            aria-label={dark ? "Use light theme" : "Use dark theme"}
            onClick={() => {
              remember("jobmutt.theme.v1", dark ? "light" : "dark");
              setDark(!dark);
            }}
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
      </header>
      <div className="sr-only" role="status">
        {run
          ? importLabel(run.status)
          : active.length
            ? `${active.length} imports in progress`
            : ""}
      </div>
      {page === "jobs" && (
        <main className="jobs-main">
          {(error || loadError) && (
            <div className="jobs-alert" role="alert">
              {error || loadError}
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setError("");
                  void refresh();
                }}
              >
                Try again
              </Button>
            </div>
          )}
          {library.warnings.map((warning) => (
            <p className="jobs-alert" role="status" key={warning}>
              {warning}
            </p>
          ))}
          <div className="jobs-heading">
            {selected ? (
              <button className="jobs-back" onClick={() => setSelected(null)}>
                <ArrowLeft size={17} />
                All jobs
              </button>
            ) : (
              <div>
                <p className="jobs-eyebrow">YOUR NEXT CHAPTER</p>
                <h1>My jobs</h1>
                <p className="jobs-subtitle">
                  Start with an opportunity. Keep the details that matter.
                </p>
              </div>
            )}
            <Button onClick={() => setImportOpen(true)}>
              <Plus size={16} />
              Import job
            </Button>
          </div>
          {selected ? (
            <div className="job-detail-grid">
              <article className="job-reading">
                {run?.duplicateOf ? (
                  <section className="job-pending">
                    <h1>Already in your jobs.</h1>
                    <p>
                      This posting matches a saved opportunity. Its existing
                      details are ready to open.
                    </p>
                    <Button onClick={() => open(run.duplicateOf!)}>
                      Open existing job
                    </Button>
                  </section>
                ) : detail ? (
                  <JobOverview
                    details={detail}
                    url={run?.url ?? selectedJob?.url ?? ""}
                    importedAt={selectedJob?.importedAt}
                    sources={run?.attempts.at(-1)?.sources ?? selectedJob?.sources}
                  />
                ) : (
                  <div className="job-pending">
                    <span className="jobs-eyebrow">JOB IMPORT</span>
                    <h1>
                      {run?.status === "needs_source"
                        ? "This posting needs a little help."
                        : "Getting to know the role."}
                    </h1>
                    <p>{run?.url ?? "Opening import…"}</p>
                    <p className="jobs-muted">
                      You can visit another part of JobMutt. Your accepted
                      import stays here.
                    </p>
                  </div>
                )}
                {run?.status === "needs_source" && (
                  <SourceFallback
                    run={run}
                    service={service}
                    onUpdate={(updated) => {
                      setRun(updated);
                      void refresh();
                    }}
                  />
                )}
              </article>
              {run ? (
                <ImportActivity
                  key={run.id}
                  run={run}
                  view={activityView(run.id)}
                  service={service}
                  onCancel={() => void action(() => service.cancel(run.id))}
                  onRetry={() => {
                    setRetryRun(run);
                    setImportOpen(true);
                  }}
                />
              ) : (
                <p role="status">Opening activity…</p>
              )}
            </div>
          ) : loading ? (
            <p role="status" className="jobs-loading">
              <LoaderCircle className="animate-spin" size={18} />
              Loading jobs…
            </p>
          ) : library.runs.length === 0 && !error ? (
            <section className="jobs-empty">
              <div className="jobs-empty-mark">
                <BriefcaseBusiness size={30} strokeWidth={1.4} />
              </div>
              <h2>A good opportunity starts here.</h2>
              <p>
                Import a job link to collect its overview, requirements, salary,
                and the details you need to decide what comes next.
              </p>
              <p className="jobs-local">
                <Check size={14} />
                Saved on this device. Ready when you are.
              </p>
            </section>
          ) : (
            <>
              <div className="jobs-list-tools">
                <label className="sr-only" htmlFor="job-search">
                  Search jobs
                </label>
                <input
                  id="job-search"
                  placeholder="Search by role, company, or link"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
                <span>
                  {displayedRuns.length}{" "}
                  {displayedRuns.length === 1 ? "opportunity" : "opportunities"}
                </span>
              </div>
              <div className="jobs-list">
                {displayedRuns.map((item) => {
                  const job = library.jobs.find(
                    (job) => job.importId === item.id,
                  );
                  const title = job?.details.title.value;
                  const company = job?.details.company.value;
                  return (
                    <button
                      key={item.id}
                      className="job-list-row"
                      aria-label={
                        title
                          ? `Open ${title} at ${company ?? "unknown company"}`
                          : `Open import from ${new URL(item.url).hostname}`
                      }
                      onClick={() => open(item.id)}
                    >
                      <span className="job-row-icon">
                        <BriefcaseBusiness size={20} strokeWidth={1.5} />
                      </span>
                      <span className="job-row-copy">
                        <strong>{title ?? new URL(item.url).hostname}</strong>
                        <span>{company ?? item.url}</span>
                      </span>
                      <span className={`job-state job-state-${item.status}`}>
                        {importPending(item) && (
                          <LoaderCircle size={13} className="animate-spin" />
                        )}
                        {importLabel(item.status)}
                      </span>
                      <ArrowUpRight size={17} />
                    </button>
                  );
                })}
              </div>
              {!displayedRuns.length && (
                <p className="jobs-muted">No jobs match this search.</p>
              )}
            </>
          )}
        </main>
      )}
      {page === "profile" && (
        <ProfileWorkspace
          repository={profileRepository}
          onLeave={() => setPage("jobs")}
          registerLeaveGuard={registerLeaveGuard}
          backLabel="Back to My jobs"
        />
      )}
      {visitedResumes && (
        <div className="jobs-resumes" hidden={page !== "resumes"}>
          <Suspense fallback={<p role="status">Opening resumes…</p>}>
            <Resumes />
          </Suspense>
        </div>
      )}
      <ImportDialog
        open={importOpen}
        retryRun={retryRun}
        onOpenChange={(value) => {
          setImportOpen(value);
          if (!value) setRetryRun(null);
        }}
        capabilities={capabilities}
        onCheck={check}
        service={service}
        onAccepted={(accepted) => {
          setImportOpen(false);
          setRetryRun(null);
          open(accepted.duplicateOf ?? accepted.id);
          void refresh();
        }}
      />
    </div>
  );
}
