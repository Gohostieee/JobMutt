import { z } from "zod";

const evidenceSchema = z
  .object({
    sourceId: z.string().min(1).max(100),
    quote: z.string().min(1).max(2000),
  })
  .strict();
const factSchema = z
  .object({
    value: z.string().max(12000).nullable(),
    kind: z.enum(["stated", "summary", "normalized", "unknown", "conflicted"]),
    evidence: z.array(evidenceSchema).max(12),
  })
  .strict();
export const extractionSchema = z
  .object({
    title: factSchema,
    company: factSchema,
    overview: factSchema,
    facts: z
      .array(
        z
          .object({
            category: z.enum([
              "identity",
              "location",
              "responsibilities",
              "required",
              "preferred",
              "skills",
              "benefits",
              "schedule",
              "application",
              "additional",
            ]),
            label: z.string().min(1).max(160),
            ...factSchema.shape,
          })
          .strict(),
      )
      .max(160),
    compensation: z
      .array(
        z
          .object({
            raw: z.string().min(1).max(3000),
            amount: z.string().max(50).nullable(),
            min: z.string().max(50).nullable(),
            max: z.string().max(50).nullable(),
            currency: z.string().max(30).nullable(),
            period: z.string().max(100).nullable(),
            component: z.enum([
              "base",
              "bonus",
              "commission",
              "equity",
              "total",
              "estimate",
              "unknown",
            ]),
            appliesTo: z.string().max(500).nullable(),
            evidence: z.array(evidenceSchema).min(1).max(12),
          })
          .strict(),
      )
      .max(20),
    postedDate: z
      .object({
        raw: z.string().max(300),
        normalized: z.string().max(100).nullable(),
        precision: z.enum([
          "date",
          "datetime",
          "month",
          "year",
          "relative",
          "unknown",
        ]),
        derived: z.boolean(),
        anchor: z.string().max(100).nullable(),
        evidence: z.array(evidenceSchema).min(1).max(12),
      })
      .strict()
      .nullable(),
    availability: z.enum(["open", "closed", "possibly_closed", "unknown"]),
    warnings: z.array(z.string().max(1000)).max(30),
  })
  .strict();

export type JobDetails = z.infer<typeof extractionSchema>;
export const importStatusSchema = z.enum([
  "queued",
  "fetching",
  "needs_source",
  "extracting",
  "validating",
  "saving",
  "succeeded",
  "cancelling",
  "cancelled",
  "failed",
  "interrupted",
]);
export type ImportStatus = z.infer<typeof importStatusSchema>;
export type Fact = z.infer<typeof factSchema>;
export type ModelOption = {
  id: string;
  model: string;
  displayName: string;
  isDefault: boolean;
  defaultReasoningEffort: string;
  supportedReasoningEfforts: { reasoningEffort: string; description: string }[];
};
export type ImportCapabilities = {
  status: string;
  message: string;
  models: ModelOption[];
};
export type Source = {
  id: string;
  kind: "web" | "paste";
  url: string;
  finalUrl: string;
  capturedAt: string;
  text: string;
  warnings: string[];
};
export type Activity = {
  id: string;
  kind:
    "stage" | "reasoning" | "message" | "tool" | "usage" | "error" | "notice";
  title: string;
  text: string;
  status: string;
  sequence?: number;
  createdAt?: string;
};
export type Attempt = {
  id: string;
  model: string;
  modelName: string;
  effort: string;
  createdAt: string;
  providerThreadId: string | null;
  providerTurnId: string | null;
  sourceId?: string | null;
  effectiveModel?: string | null;
  effectiveEffort?: string | null;
};
export type ImportRun = {
  version: number;
  id: string;
  jobId: string;
  url: string;
  status: ImportStatus;
  createdAt: string;
  updatedAt: string;
  attempts: Attempt[];
  events: Activity[];
  sequence: number;
  source: Source | null;
  error: string | null;
  retryOf: string | null;
  details: JobDetails | null;
  duplicateOf?: string | null;
};
export type JobRecord = {
  version: number;
  id: string;
  importId: string;
  url: string;
  importedAt: string;
  details: JobDetails;
};
export type ImportSnapshot = {
  jobs: JobRecord[];
  runs: ImportRun[];
  warnings: string[];
};
export type SubmitImport = {
  id: string;
  url: string;
  model: string;
  effort: string;
  text?: string | null;
};
export const activeStatuses = [
  "queued",
  "fetching",
  "extracting",
  "validating",
  "saving",
  "cancelling",
];
export const importPending = (run: ImportRun) =>
  activeStatuses.includes(run.status);
export const importLabel = (status: ImportStatus) =>
  (
    ({
      queued: "Queued",
      fetching: "Fetching posting",
      needs_source: "Needs posting text",
      extracting: "Extracting details",
      validating: "Checking details",
      saving: "Saving job",
      succeeded: "Job saved",
      cancelling: "Cancelling",
      cancelled: "Cancelled",
      failed: "Import failed",
      interrupted: "Import interrupted",
    }) satisfies Record<ImportStatus, string>
  )[status];
export function publicJobUrl(value: string): string {
  const url = new URL(value.trim());
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    !url.hostname ||
    (url.port && !["80", "443"].includes(url.port))
  )
    throw new Error(
      "Use a public HTTP or HTTPS job posting URL without credentials.",
    );
  url.hash = "";
  return url.href;
}
