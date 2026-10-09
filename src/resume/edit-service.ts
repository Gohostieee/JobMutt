import { invoke, isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { ResumeRecord, ResumeRepository } from "./repository";

export type EditTarget = {
  sectionId: string;
  itemId?: string | null;
  roleId?: string | null;
  field?: string | null;
  bullet?: number | null;
  richPath?: number[] | null;
};
export type EditJob = {
  id: string; resumeId: string; target: EditTarget; instruction: string;
  status: string; createdAt: string; updatedAt: string; error: string | null;
  previous: ResumeRecord; result: ResumeRecord | null; undone: boolean; retryOf?: string | null;
};
export type Connection = { status: string; message: string; model: string | null };
export type SubmitEdit = { id: string; previous: ResumeRecord; target: EditTarget; instruction: string };
export interface EditService {
  connection(): Promise<Connection>;
  login(): Promise<void>;
  list(): Promise<EditJob[]>;
  submit(request: SubmitEdit): Promise<EditJob>;
  cancel(id: string): Promise<EditJob>;
  retry(id: string, operationId: string): Promise<EditJob>;
  undo(id: string): Promise<EditJob>;
}
export const isPending = (job: EditJob) => ["queued", "running", "validating", "saving"].includes(job.status);
export const jobLabel = (job: EditJob) => job.undone ? "Change undone" : ({
  queued: "Queued", running: "Making changes", validating: "Checking changes", saving: "Saving changes",
  succeeded: "Change saved", failed: "Change failed", conflicted: "Resume changed", interrupted: "Change interrupted", cancelled: "Cancelled",
} as Record<string, string>)[job.status] ?? job.status;

export function createNativeEditService(): EditService {
  return {
    connection: () => invoke("codex_connection"),
    async login() {
      const url = await invoke<string>("codex_login");
      if (new URL(url).protocol !== "https:") throw new Error("Codex returned an invalid sign-in link.");
      await openUrl(url);
    },
    list: () => invoke("list_edit_jobs"),
    submit: (request) => invoke("submit_edit", { request }),
    cancel: (id) => invoke("cancel_edit", { id }),
    retry: (id, operationId) => invoke("retry_edit", { id, operationId }),
    undo: (id) => invoke("undo_edit", { id }),
  };
}

export function createDefaultEditService(): EditService {
  if (isTauri()) return createNativeEditService();
  return createPreviewEditService();
}

/** UI-only adapter. The browser has no access to the local native Codex process. */
export function createPreviewEditService(): EditService {
  const unavailable = async (): Promise<never> => { throw new Error("Open the desktop app to run Codex edits."); };
  return {
    connection: async () => ({ status: "preview", model: null, message: "Codex edits are available in the desktop app" }),
    login: unavailable, list: async () => [], submit: unavailable, cancel: unavailable, retry: unavailable, undo: unavailable,
  };
}

// Kept at the public application boundary for deterministic provider testing and explicit UI simulation.
export function createSimulatedEditService(repository: ResumeRepository,
  generate: (request: SubmitEdit, signal: AbortSignal) => Promise<ResumeRecord>): EditService {
  const jobs = new Map<string, EditJob>();
  const controllers = new Map<string, AbortController>();
  let queue = Promise.resolve();
  const list = async () => structuredClone([...jobs.values()]);
  const requireJob = (id: string) => { const job = jobs.get(id); if (!job) throw new Error("Change not found."); return job; };
  const service: EditService = {
    connection: async () => ({ status: "ready", model: "simulation", message: "Simulated Codex connection" }),
    login: async () => {}, list,
    async submit(request) {
      const existing = jobs.get(request.id);
      if (existing) {
        if (JSON.stringify(existing.previous) !== JSON.stringify(request.previous) || JSON.stringify(existing.target) !== JSON.stringify(request.target) || existing.instruction !== request.instruction.trim()) throw new Error("Operation already belongs to another change.");
        return structuredClone(existing);
      }
      if (!request.instruction.trim()) throw new Error("Describe the change first.");
      const now = new Date().toISOString();
      const job: EditJob = { ...request, instruction: request.instruction.trim(), resumeId: request.previous.id,
        status: "queued", createdAt: now, updatedAt: now, error: null, result: null, undone: false };
      jobs.set(job.id, job);
      queue = queue.then(async () => {
        if (job.status === "cancelled") return;
        const controller = new AbortController(); controllers.set(job.id, controller);
        job.status = "running";
        try {
          const candidate = await generate(request, controller.signal);
          if (controller.signal.aborted) return;
          job.status = "saving";
          job.result = await repository.save(candidate, job.previous);
          job.status = "succeeded";
        } catch (error) {
          if (!controller.signal.aborted) { job.status = "failed"; job.error = error instanceof Error ? error.message : String(error); }
        } finally { controllers.delete(job.id); job.updatedAt = new Date().toISOString(); }
      });
      return structuredClone(job);
    },
    async cancel(id) { const job = requireJob(id); if (isPending(job)) { controllers.get(id)?.abort(); job.status = "cancelled"; } return structuredClone(job); },
    async retry(id, operationId) {
      const job = requireJob(id);
      return service.submit({ id: operationId, previous: await repository.open(job.resumeId), target: job.target, instruction: job.instruction });
    },
    async undo(id) {
      const job = requireJob(id);
      if (!job.result || job.undone) throw new Error("This change cannot be undone.");
      await repository.save({ ...job.previous, updatedAt: new Date().toISOString() }, job.result);
      job.undone = true; return structuredClone(job);
    },
  };
  return service;
}
