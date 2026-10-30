import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Clock3, FileText, LoaderCircle } from "lucide-react";
import Markdown from "react-markdown";
import { Button } from "@/components/ui/button";
import {
  importLabel,
  importPending,
  type Activity,
  type ImportRun,
  type Source,
} from "./model";
import type { ImportService } from "./service";
import { dateText, errorText } from "./presentation";
export type ActivityView = {
  following: boolean;
  scrollTop: number;
  expanded: Record<string, boolean>;
};

export function ImportActivity({
  run,
  view,
  service,
  onCancel,
  onRetry,
}: {
  run: ImportRun;
  view: ActivityView;
  service: ImportService;
  onCancel: () => void;
  onRetry: () => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const following = useRef(view.following);
  const [paused, setPaused] = useState(!view.following);
  const [historicalSource, setHistoricalSource] = useState<Source | null>(null);
  const [sourceError, setSourceError] = useState("");
  const [tick, setTick] = useState(Date.now);
  const attempt = run.attempts.at(-1);
  const active = importPending(run);
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = view.scrollTop;
  }, [view]);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  const elapsed = Math.max(
    0,
    Math.floor(
      ((active ? tick : new Date(run.updatedAt).getTime()) -
        new Date(attempt?.createdAt ?? run.createdAt).getTime()) /
        1000,
    ),
  );
  useEffect(() => {
    if (following.current && list.current)
      list.current.scrollTop = list.current.scrollHeight;
  }, [run.sequence]);
  return (
    <aside className="job-activity" aria-label="Import activity">
      <h2>Import activity</h2>
      <div className="job-activity-state">
        {importPending(run) ? (
          <LoaderCircle size={19} className="animate-spin" />
        ) : run.status === "succeeded" ? (
          <Check size={19} />
        ) : (
          <Clock3 size={19} />
        )}
        <div>
          <strong>{importLabel(run.status)}</strong>
          <span>
            {attempt?.modelName ?? attempt?.model} ·{" "}
            {attempt?.effort || "default"} thinking
          </span>
          <span>
            {attempt?.effectiveModel
              ? `Reported: ${attempt.effectiveModel} · ${attempt.effectiveEffort ?? "runtime default"}`
              : "Effective settings not reported"}
          </span>
        </div>
      </div>
      <p className="job-activity-time">
        {Math.floor(elapsed / 60)}m {elapsed % 60}s elapsed ·{" "}
        {run.attempts.length}{" "}
        {run.attempts.length === 1 ? "attempt" : "attempts"}
        <br />
        Updated {dateText(run.updatedAt)}
      </p>
      <div
        className="job-trace"
        ref={list}
        onScroll={() => {
          const element = list.current!;
          following.current =
            element.scrollHeight - element.scrollTop - element.clientHeight <
            35;
          view.following = following.current;
          view.scrollTop = element.scrollTop;
          setPaused(!following.current);
        }}
      >
        {run.events.map((event) => (
          <TraceItem key={event.id} event={event} view={view} />
        ))}
      </div>
      {paused && (
        <button
          className="job-jump"
          onClick={() => {
            following.current = true;
            setPaused(false);
            list.current?.scrollTo({
              top: list.current.scrollHeight,
              behavior: "instant",
            });
          }}
        >
          Jump to latest
        </button>
      )}
      {!run.events.some((event) => event.kind === "reasoning") && (
        <p className="job-help">
          Reasoning summaries appear here when Codex supplies them.
        </p>
      )}
      {run.error && (
        <p className="jobs-inline-error" role="alert">
          {run.error}
        </p>
      )}
      {run.source && (
        <details className="job-captured-source">
          <summary>
            <FileText size={15} />
            Captured source ·{" "}
            {run.source.kind === "paste" ? "supplied text" : "webpage"}
          </summary>
          <p className="job-help">
            Captured {dateText(run.source.capturedAt)} · {run.source.finalUrl}
          </p>
          {run.source.warnings.map((warning) => (
            <p className="job-help" key={warning}>
              {warning}
            </p>
          ))}
          <pre>{run.source.text}</pre>
        </details>
      )}
      <details className="job-captured-source">
        <summary>Attempt history</summary>
        {run.attempts.map((attempt, index) => (
          <div className="job-attempt" key={attempt.id}>
            <p className="job-help">
              Attempt {index + 1} · {attempt.modelName} ·{" "}
              {attempt.effort || "default"} thinking
              <br />
              {dateText(attempt.createdAt)}
            </p>
            {(attempt.sources?.length ? attempt.sources : attempt.sourceId ? [{ id: attempt.sourceId, finalUrl: "View this source" }] : []).map((capture) => (
              <button
                key={capture.id}
                onClick={async () => {
                  try {
                    setHistoricalSource(
                      await service.source(run.id, capture.id),
                    );
                    setSourceError("");
                  } catch (failure) {
                    setSourceError(errorText(failure));
                  }
                }}
              >
                {capture.finalUrl}
              </button>
            ))}
          </div>
        ))}
      </details>
      {sourceError && (
        <p className="jobs-inline-error" role="alert">
          {sourceError}
        </p>
      )}
      {historicalSource && (
        <details open className="job-captured-source">
          <summary>Source from attempt · {historicalSource.kind}</summary>
          <p className="job-help">
            Captured {dateText(historicalSource.capturedAt)} · {historicalSource.finalUrl}
          </p>
          <pre>{historicalSource.text}</pre>
        </details>
      )}
      <div className="job-activity-actions">
        {importPending(run) && (
          <Button
            variant="outline"
            onClick={onCancel}
            disabled={run.status === "cancelling"}
          >
            Cancel import
          </Button>
        )}
        {["failed", "interrupted", "cancelled", "needs_source"].includes(
          run.status,
        ) && (
          <Button variant="outline" onClick={onRetry}>
            {run.status === "needs_source"
              ? "Change import settings"
              : "Retry import"}
          </Button>
        )}
      </div>
    </aside>
  );
}

function TraceItem({ event, view }: { event: Activity; view: ActivityView }) {
  const [open, setOpen] = useState(
    view.expanded[event.id] ??
      (event.kind === "reasoning" || event.kind === "error"),
  );
  return (
    <details
      className={`job-trace-item trace-${event.kind}`}
      open={open}
      onToggle={(toggle) => {
        view.expanded[event.id] = toggle.currentTarget.open;
        setOpen(toggle.currentTarget.open);
      }}
    >
      <summary>
        <span className="job-trace-dot">
          {event.status === "completed" ? <Check size={11} /> : <span />}
        </span>
        <span>{event.title}</span>
      </summary>
      {event.text && (
        <div
          className={`job-trace-body ${["reasoning", "message"].includes(event.kind) ? "job-trace-markdown" : ""}`}
        >
          {["reasoning", "message"].includes(event.kind) ? (
            <Markdown
              skipHtml
              unwrapDisallowed
              allowedElements={[
                "p",
                "strong",
                "em",
                "ul",
                "ol",
                "li",
                "code",
                "pre",
                "blockquote",
                "br",
                "h1",
                "h2",
                "h3",
                "h4",
                "hr",
              ]}
            >
              {event.text}
            </Markdown>
          ) : (
            event.text
          )}
        </div>
      )}
    </details>
  );
}
