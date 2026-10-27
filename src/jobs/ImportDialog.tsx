import { useEffect, useRef, useState } from "react";
import { Dialog } from "radix-ui";
import { Clock3, Link, LoaderCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createDefaultEditService } from "@/resume/edit-service";
import { publicJobUrl, type ImportCapabilities, type ImportRun } from "./model";
import type { ImportService } from "./service";
import { errorText, preference, remember } from "./presentation";
export function ImportDialog({
  open,
  retryRun,
  onOpenChange,
  capabilities,
  onCheck,
  service,
  onAccepted,
}: {
  open: boolean;
  retryRun: ImportRun | null;
  onOpenChange: (value: boolean) => void;
  capabilities: ImportCapabilities;
  onCheck: () => Promise<void>;
  service: ImportService;
  onAccepted: (run: ImportRun) => void;
}) {
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [paste, setPaste] = useState(false);
  const [model, setModel] = useState("");
  const [effort, setEffort] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [duplicate, setDuplicate] = useState<ImportRun | null>(null);
  const operation = useRef(crypto.randomUUID());
  const selected = capabilities.models.find((entry) => entry.model === model);
  useEffect(() => {
    if (open) {
      setError("");
      setDuplicate(null);
      operation.current = crypto.randomUUID();
      if (retryRun) {
        setUrl(retryRun.url);
        const previous = retryRun.attempts.at(-1)!;
        setModel(previous.model);
        setEffort(previous.effort);
      }
    }
  }, [open, retryRun]);
  useEffect(() => {
    if (!capabilities.models.length) return;
    const preferred = preference("jobmutt.import.model");
    if (
      preferred &&
      !capabilities.models.some((entry) => entry.model === preferred)
    ) {
      setModel("");
      setEffort("");
      setError(
        "Your previous model is no longer available. Choose a model from this catalog.",
      );
      return;
    }
    const option =
      capabilities.models.find((entry) => entry.model === preferred) ??
      capabilities.models.find((entry) => entry.isDefault) ??
      capabilities.models[0];
    setModel(option.model);
    const savedEffort = preference("jobmutt.import.effort");
    setEffort(
      option.supportedReasoningEfforts.some(
        (entry) => entry.reasoningEffort === savedEffort,
      )
        ? savedEffort!
        : option.defaultReasoningEffort,
    );
  }, [capabilities.models]);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    try {
      const canonical = publicJobUrl(url);
      if (
        !selected ||
        (selected.supportedReasoningEfforts.length
          ? !selected.supportedReasoningEfforts.some(
              (entry) => entry.reasoningEffort === effort,
            )
          : effort !== "")
      )
        throw new Error("Choose an available model and thinking level.");
      setBusy(true);
      const existing =
        !retryRun &&
        (await service.snapshot()).runs.find((run) => run.url === canonical);
      if (existing) {
        setDuplicate(existing);
        return;
      }
      const request = {
        id: operation.current,
        url: canonical,
        model,
        effort,
        text: paste ? text : null,
      };
      const accepted = retryRun
        ? await service.retry(retryRun.id, request)
        : await service.submit(request);
      if (!retryRun && accepted.id !== request.id) {
        setDuplicate(accepted);
        return;
      }
      remember("jobmutt.import.model", model);
      remember("jobmutt.import.effort", effort);
      operation.current = crypto.randomUUID();
      setUrl("");
      setText("");
      setPaste(false);
      onAccepted(accepted);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(value) => {
        if (!busy) onOpenChange(value);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="job-dialog-overlay" />
        <Dialog.Content className="job-dialog">
          <Dialog.Title>
            {retryRun ? "Retry job import" : "Import a job"}
          </Dialog.Title>
          <Dialog.Description>
            {retryRun?.source
              ? "Choose the settings for a new attempt. Your saved source will be reused unless you supply new text."
              : "Give Codex a posting to read. We’ll organize the facts and save the opportunity on this device."}
          </Dialog.Description>
          <Dialog.Close
            className="job-dialog-close"
            aria-label="Close import dialog"
          >
            <X size={18} />
          </Dialog.Close>
          <form onSubmit={(event) => void submit(event)}>
            <label htmlFor="job-url">Job posting URL</label>
            <input
              id="job-url"
              type="url"
              required
              value={url}
              disabled={busy || !!retryRun}
              placeholder="https://company.com/careers/the-role"
              onChange={(event) => {
                setUrl(event.target.value);
                setDuplicate(null);
                operation.current = crypto.randomUUID();
              }}
            />
            <div className="job-model-row">
              <div>
                <label htmlFor="job-model">Model</label>
                <select
                  id="job-model"
                  disabled={busy || !capabilities.models.length}
                  value={model}
                  onChange={(event) => {
                    setModel(event.target.value);
                    setEffort(
                      capabilities.models.find(
                        (entry) => entry.model === event.target.value,
                      )?.defaultReasoningEffort ?? "",
                    );
                    operation.current = crypto.randomUUID();
                  }}
                >
                  {!selected && (
                    <option value="">
                      {capabilities.models.length
                        ? "Choose a model"
                        : "No models available"}
                    </option>
                  )}
                  {capabilities.models.map((entry) => (
                    <option key={entry.id} value={entry.model}>
                      {entry.displayName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="job-effort">Thinking level</label>
                <select
                  id="job-effort"
                  disabled={busy || !selected?.supportedReasoningEfforts.length}
                  value={effort}
                  onChange={(event) => {
                    setEffort(event.target.value);
                    operation.current = crypto.randomUUID();
                  }}
                >
                  {!selected?.supportedReasoningEfforts.length && (
                    <option value="">
                      {selected ? "Not adjustable" : "Unavailable"}
                    </option>
                  )}
                  {selected?.supportedReasoningEfforts.map((entry) => (
                    <option
                      key={entry.reasoningEffort}
                      value={entry.reasoningEffort}
                    >
                      {entry.reasoningEffort}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <p className="job-help">
              {selected?.supportedReasoningEfforts.find(
                (entry) => entry.reasoningEffort === effort,
              )?.description ??
                "Available choices come from your connected Codex account."}
            </p>
            {capabilities.status !== "ready" && (
              <div className="job-setup" role="status">
                <p>{capabilities.message}</p>
                {capabilities.status === "signed_out" && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={async () => {
                      try {
                        await createDefaultEditService().login();
                      } catch (failure) {
                        setError(errorText(failure));
                      }
                    }}
                  >
                    Sign in to Codex
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void onCheck()}
                >
                  Check connection
                </Button>
              </div>
            )}
            <button
              className="job-paste-toggle"
              type="button"
              aria-expanded={paste}
              onClick={() => {
                setPaste(!paste);
                operation.current = crypto.randomUUID();
                setDuplicate(null);
              }}
            >
              {paste
                ? "Use the link only"
                : "Have the description? Paste it instead"}
            </button>
            {paste && (
              <>
                <label htmlFor="job-source-text">Job description text</label>
                <textarea
                  id="job-source-text"
                  required
                  maxLength={200000}
                  rows={7}
                  value={text}
                  onChange={(event) => {
                    setText(event.target.value);
                    operation.current = crypto.randomUUID();
                  }}
                />
                <p className="job-help">
                  Saved as text you supplied. The app will not claim it read the
                  linked page.
                </p>
              </>
            )}
            {error && (
              <p className="jobs-inline-error" role="alert">
                {error}
              </p>
            )}
            {duplicate && (
              <div className="job-setup" role="status">
                <p>This posting is already saved or importing.</p>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    onAccepted(duplicate);
                    setDuplicate(null);
                  }}
                >
                  Open existing job
                </Button>
              </div>
            )}
            <p className="job-help job-background-note">
              <Clock3 size={14} />
              Keep using the app while the import runs. Closing the app may
              interrupt it.
            </p>
            <Button
              type="submit"
              disabled={busy || capabilities.status !== "ready"}
            >
              {busy ? (
                <LoaderCircle size={15} className="animate-spin" />
              ) : (
                <Link size={15} />
              )}
              {retryRun ? "Start retry" : "Start import"}
            </Button>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function SourceFallback({
  run,
  service,
  onUpdate,
}: {
  run: ImportRun;
  service: ImportService;
  onUpdate: (run: ImportRun) => void;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const operation = useRef(crypto.randomUUID());
  return (
    <form
      className="job-source-fallback"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        try {
          const attempt = run.attempts.at(-1)!;
          onUpdate(
            await service.retry(run.id, {
              id: operation.current,
              url: run.url,
              model: attempt.model,
              effort: attempt.effort,
              text,
            }),
          );
        } catch (failure) {
          setError(errorText(failure));
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2>Paste the job description</h2>
      <p>
        The site could not provide a readable posting. Copy the description from
        the original page to continue.
      </p>
      <label className="sr-only" htmlFor="fallback-source">
        Job description text
      </label>
      <textarea
        id="fallback-source"
        rows={10}
        required
        minLength={40}
        maxLength={200000}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          operation.current = crypto.randomUUID();
        }}
      />
      <p className="job-help">This will be recorded as text you supplied.</p>
      {error && <p role="alert">{error}</p>}
      <Button disabled={busy}>Continue with this text</Button>
    </form>
  );
}
