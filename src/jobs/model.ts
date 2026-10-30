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
export const requirementCategories = [
  "required", "preferred", "responsibility", "technology", "condition", "expectation",
] as const;
const legacyRequirementAnalysisSchema = z.object({
  version: z.literal(1),
  items: z.array(z.object({
    id: z.string().regex(/^r[1-9]\d*$/).max(20),
    category: z.enum(requirementCategories),
    text: z.string().min(1).max(2000),
    sourceBlockIds: z.array(z.string().regex(/^b[1-9]\d*$/)).min(1).max(12),
    evidence: z.array(evidenceSchema).min(1).max(12),
  }).strict()).max(400),
  coverage: z.array(z.object({
    blockId: z.string().regex(/^b[1-9]\d*$/),
    disposition: z.enum(["extracted", "context"]),
    reason: z.string().min(1).max(500).nullable(),
  }).strict()).min(1).max(400),
}).strict();

export const agentRequirementAnalysisSchema = z.object({
  version: z.literal(2),
  items: z.array(z.object({
    id: z.string().regex(/^r[1-9]\d*$/).max(20),
    category: z.enum(requirementCategories),
    text: z.string().min(1).max(2000),
    evidence: z.array(evidenceSchema).min(1).max(12),
  }).strict()).max(1000),
  review: z.object({
    sourceIds: z.array(z.string().min(1).max(100)).max(100),
    notes: z.array(z.string().min(1).max(1000)).max(30),
  }).strict(),
}).strict();
export const requirementAnalysisSchema = z.discriminatedUnion("version", [
  legacyRequirementAnalysisSchema, agentRequirementAnalysisSchema,
]);

const detailsSchema = z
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

// Old saved jobs remain readable. New provider output must include the analysis.
export const jobDetailsSchema = detailsSchema.extend({
  requirementAnalysis: requirementAnalysisSchema.optional(),
});
export const extractionSchema = detailsSchema.extend({
  requirementAnalysis: agentRequirementAnalysisSchema,
});
export type JobDetails = z.infer<typeof jobDetailsSchema>;
export type RequirementAnalysis = z.infer<typeof requirementAnalysisSchema>;
export type RequirementCategory = typeof requirementCategories[number];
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
export type SourceReference = Pick<Source, "id" | "kind" | "url" | "finalUrl" | "capturedAt">;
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
  providerTurnIds?: string[];
  sourceId?: string | null;
  sources?: SourceReference[];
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
  sources?: SourceReference[];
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
      extracting: "Researching and extracting job",
      validating: "Checking job details and sources",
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
