import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  importStatusSchema,
  jobDetailsSchema,
  extractionSchema,
  publicJobUrl,
  type Activity,
  type ImportCapabilities,
  type ImportRun,
  type ImportSnapshot,
  type JobDetails,
  type SubmitImport,
  type Source,
} from "./model";

export interface ImportService {
  capabilities(): Promise<ImportCapabilities>;
  snapshot(): Promise<ImportSnapshot>;
  read(id: string, after?: number): Promise<ImportRun>;
  source(id: string, sourceId: string): Promise<Source>;
  submit(request: SubmitImport): Promise<ImportRun>;
  cancel(id: string): Promise<ImportRun>;
  retry(id: string, request: SubmitImport): Promise<ImportRun>;
}
export function createDefaultImportService(): ImportService {
  if (!isTauri()) return createSimulatedImportService(localStorage);
  return {
    capabilities: () => invoke("import_capabilities"),
    snapshot: () => invoke("list_imports"),
    read: (id, after = 0) => invoke("read_import", { id, after }),
    source: (id, sourceId) => invoke("read_import_source", { id, sourceId }),
    submit: (request) => invoke("submit_import", { request }),
    cancel: (id) => invoke("cancel_import", { id }),
    retry: (id, request) => invoke("retry_import", { id, request }),
  };
}

type Simulation = (
  request: SubmitImport,
  report: (event: Activity) => void,
  signal: AbortSignal,
) => Promise<JobDetails>;
/** Explicit simulation at the application's public service seam. Never runs a provider in a browser. */
export function createSimulatedImportService(
  storage: Storage,
  generate?: Simulation,
): ImportService {
  const key = "jobmutt.preview.job-imports.v1";
  const readStore = (): ImportSnapshot => {
    const raw = storage.getItem(key);
    if (!raw) return { jobs: [], runs: [], warnings: [] };
    const value = JSON.parse(raw) as ImportSnapshot;
    if (
      !Array.isArray(value.jobs) ||
      !Array.isArray(value.runs) ||
      !Array.isArray(value.warnings)
    )
      throw new Error(
        "The browser job store is damaged. Its data was preserved.",
      );
    for (const job of value.jobs) {
      jobDetailsSchema.parse(job.details);
      publicJobUrl(job.url);
    }
    for (const run of value.runs) {
      importStatusSchema.parse(run.status);
      publicJobUrl(run.url);
      if (
        !Array.isArray(run.attempts) ||
        !Array.isArray(run.events) ||
        typeof run.id !== "string"
      )
        throw new Error(
          "A browser import record is damaged. Its data was preserved.",
        );
    }
    return value;
  };
  const controllers = new Map<string, AbortController>();
  const persist = (data: ImportSnapshot) =>
    storage.setItem(key, JSON.stringify(data));
  const get = (id: string) => {
    const data = readStore();
    const run = data.runs.find((item) => item.id === id);
    if (!run) throw new Error("Import not found.");
    return { data, run };
  };
  const service: ImportService = {
    capabilities: async () =>
      generate
        ? {
            status: "ready",
            message: "Explicit test simulation",
            models: [
              {
                id: "simulation",
                model: "simulation",
                displayName: "Simulated model",
                isDefault: true,
                defaultReasoningEffort: "medium",
                supportedReasoningEfforts: [
                  { reasoningEffort: "medium", description: "Test fixture" },
                ],
              },
            ],
          }
        : {
            status: "preview",
            message:
              "Open the desktop app to import jobs with Codex. Saved browser examples use separate storage.",
            models: [],
          },
    snapshot: async () => readStore(),
    read: async (id, after = 0) => {
      const { run } = get(id);
      return {
        ...run,
        events: run.events.filter((event) => (event.sequence ?? 0) > after),
      };
    },
    source: async (id, sourceId) => {
      const { run } = get(id);
      if (run.source?.id !== sourceId) throw new Error("Source not found.");
      return run.source;
    },
    async submit(request) {
      if (!generate)
        throw new Error("Open the desktop app to import jobs with Codex.");
      const data = readStore();
      const old = data.runs.find((run) => run.id === request.id);
      if (old) {
        if (
          old.url !== publicJobUrl(request.url) ||
          old.attempts[0].model !== request.model ||
          old.attempts[0].effort !== request.effort
        )
          throw new Error("Operation belongs to a different import.");
        return old;
      }
      const duplicate = data.runs.find(
        (run) => run.url === publicJobUrl(request.url),
      );
      if (duplicate) return duplicate;
      const now = new Date().toISOString();
      const run: ImportRun = {
        version: 1,
        id: request.id,
        jobId: crypto.randomUUID(),
        url: publicJobUrl(request.url),
        status: "extracting",
        createdAt: now,
        updatedAt: now,
        attempts: [
          {
            id: crypto.randomUUID(),
            model: request.model,
            modelName: "Simulated model",
            effort: request.effort,
            createdAt: now,
            providerThreadId: null,
            providerTurnId: null,
          },
        ],
        events: [],
        sequence: 0,
        source: null,
        error: null,
        retryOf: null,
        details: null,
      };
      data.runs.push(run);
      persist(data);
      const controller = new AbortController();
      controllers.set(run.id, controller);
      const report = (event: Activity) => {
        const state = get(run.id);
        if (state.run.status === "cancelled") return;
        state.run.events = state.run.events.filter(
          (item) => item.id !== event.id,
        );
        state.run.events.push({
          ...event,
          sequence: ++state.run.sequence,
          createdAt: new Date().toISOString(),
        });
        persist(state.data);
      };
      void generate(request, report, controller.signal)
        .then((result) => {
          const state = get(run.id);
          if (controller.signal.aborted || state.run.status === "cancelled")
            return;
          const details = extractionSchema.parse(result);
          state.run.status = "succeeded";
          state.run.details = details;
          state.run.updatedAt = new Date().toISOString();
          state.data.jobs.push({
            version: 1,
            id: run.jobId,
            importId: run.id,
            url: run.url,
            importedAt: state.run.updatedAt,
            details,
          });
          persist(state.data);
        })
        .catch((error: unknown) => {
          const state = get(run.id);
          if (!controller.signal.aborted) {
            state.run.status = "failed";
            state.run.error =
              error instanceof Error ? error.message : String(error);
            persist(state.data);
          }
        });
      return get(run.id).run;
    },
    async cancel(id) {
      const state = get(id);
      if (state.run.status !== "succeeded") {
        controllers.get(id)?.abort();
        state.run.status = "cancelled";
        persist(state.data);
      }
      return state.run;
    },
    async retry() {
      throw new Error("Retry is available in the desktop app.");
    },
  };
  return service;
}
