import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { ProfileRecord } from "@/profile/model";
import { resumeFromProfile } from "./from-profile";
import { readRecord, type ResumeRecord } from "./repository";
import { createResumePdf } from "./render/pdf";
import { inspectResumeDocument } from "./document";

type DocumentTask = { id: string; task:
  | { kind: "fromProfile"; profile: ProfileRecord; id: string; name: string; format: "a4" | "letter"; createdAt: string; updatedAt: string }
  | { kind: "render"; record: ResumeRecord; preview: boolean }
};

export async function performDocumentTask(task: DocumentTask["task"], signal: AbortSignal): Promise<unknown> {
  signal.throwIfAborted();
  if (task.kind === "fromProfile") {
    const record = resumeFromProfile(task.profile, task.name, task.format);
    return readRecord({ ...record, id: task.id, createdAt: task.createdAt, updatedAt: task.updatedAt }, true);
  }
  const record = readRecord(task.record);
  const rendered = await createResumePdf(record, signal);
  return inspectResumeDocument(record, rendered, task.preview, signal);
}

export async function startDocumentBridge() {
  let stopped = false;
  let draining = false;
  let requested = true;
  const active = new Set<AbortController>();
  const drain = async () => {
    if (stopped || draining) return;
    draining = true;
    try {
      while (!stopped) {
        requested = false;
        const tasks = await invoke<DocumentTask[]>("take_document_tasks");
        if (!tasks.length && !requested) break;
        for (const { id, task } of tasks) {
          const controller = new AbortController();
          const timeout = window.setTimeout(() => controller.abort(), 110_000);
          active.add(controller);
          if (stopped) controller.abort();
          try {
            const result = await performDocumentTask(task, controller.signal);
            controller.signal.throwIfAborted();
            await invoke("complete_document_task", { id, result });
          } catch (error) {
            await invoke("complete_document_task", { id, error: error instanceof Error ? error.message : "The resume could not be prepared." }).catch(() => {});
          } finally {
            window.clearTimeout(timeout);
            active.delete(controller);
          }
        }
      }
    } finally { draining = false; }
  };
  const stop = await listen("jobmutt://document-requested", () => { requested = true; void drain().catch(console.error); });
  void drain().catch(console.error);
  return () => { stopped = true; stop(); for (const controller of active) controller.abort(); };
}
