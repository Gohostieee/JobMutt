import { useRef, useState } from "react";
import { LoaderCircle, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isPending, jobLabel, type EditJob, type EditService } from "./edit-service";
import { readableError, type ResumeRecord } from "./repository";
import { targetLabel } from "./edit-targets";

export function EditActivity({ jobs, record, service, onChange }: {
  jobs: EditJob[]; record: ResumeRecord; service: EditService; onChange: () => Promise<void>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const actionPending = useRef(false);
  const [expanded, setExpanded] = useState(false);
  async function action(id: string, run: () => Promise<EditJob>) {
    if (actionPending.current) return;
    actionPending.current = true;
    setBusy(id); setError("");
    try { await run(); await onChange(); }
    catch (error) { setError(readableError(error, "This change could not be updated.")); }
    finally { actionPending.current = false; setBusy(null); }
  }
  if (!jobs.length) return null;
  return <section className="edit-activity" aria-label="Resume changes">
    <div className="activity-list">
      {(expanded ? jobs : jobs.slice(-3)).slice().reverse().map((job) => <div className={`activity-row activity-${job.status}`} key={job.id}>
        <div className="activity-copy">
          <span className="activity-status" role="status">{isPending(job) && <LoaderCircle className="animate-spin" size={14} />}{jobLabel(job)}</span>
          <span className="activity-target">{targetLabel(record, job.target)}</span>
          <p>{job.instruction}</p>
          {job.error && <p className="activity-error" role="alert">{job.error}</p>}
        </div>
        {isPending(job) ? <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void action(job.id, () => service.cancel(job.id))}><X size={14} />Cancel change</Button>
          : job.status === "succeeded" && !job.undone ? <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void action(job.id, () => service.undo(job.id))}><RotateCcw size={14} />Undo change</Button>
          : ["failed", "interrupted", "conflicted", "cancelled"].includes(job.status) && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void action(job.id, () => service.retry(job.id, crypto.randomUUID()))}>Retry change</Button>}
        {busy === job.id && <LoaderCircle className="animate-spin" size={14} aria-label="Updating change" />}
      </div>)}
    </div>
    {jobs.length > 3 && <Button size="sm" variant="ghost" onClick={() => setExpanded((value) => !value)}>{expanded ? "Show recent changes" : "Show all changes"}</Button>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
