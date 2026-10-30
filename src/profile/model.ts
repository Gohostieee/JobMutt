import { z } from "zod";
import type { ResumeData } from "@reactive-resume/schema/resume/data";
import { defaultResumeData } from "@reactive-resume/schema/resume/default";
import { parseResumeDataForWrite } from "@reactive-resume/schema/resume/write";
import { syncResumeDates } from "@reactive-resume/schema/resume/dates";
import { experienceEntries } from "@reactive-resume/schema/resume/bullets";

const envelope = z.object({
  version: z.literal(1),
  id: z.uuid(),
  name: z
    .string()
    .min(1)
    .max(100)
    .refine((name) => name.trim() === name)
    .optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  sectionOrder: z
    .array(z.string())
    .refine(
      (ids) => new Set(ids).size === ids.length,
      "Section identities must be unique.",
    ),
  data: z.record(z.string(), z.unknown()),
});

export type ProfileRecord = Omit<z.infer<typeof envelope>, "data"> & {
  data: ResumeData;
};

export function createProfile(name = "My profile"): ProfileRecord {
  const now = new Date().toISOString();
  return {
    version: 1,
    id: crypto.randomUUID(),
    name,
    createdAt: now,
    updatedAt: now,
    sectionOrder: [],
    data: structuredClone(defaultResumeData),
  };
}

export function profileName(profile: ProfileRecord): string {
  return profile.name ?? (profile.data.basics.name.trim() || "My profile");
}

export interface ProfileCollection {
  version: 1;
  activeProfileId: string | null;
  profiles: ProfileRecord[];
}

export function readProfileCollection(input: unknown): ProfileCollection {
  const parsed = z
    .object({
      version: z.literal(1),
      activeProfileId: z.uuid().nullable(),
      profiles: z.array(z.unknown()),
    })
    .parse(input);
  const profiles = parsed.profiles.map(readProfile);
  if (
    new Set(profiles.map((profile) => profile.id)).size !== profiles.length ||
    (profiles.length === 0
      ? parsed.activeProfileId !== null
      : !profiles.some((profile) => profile.id === parsed.activeProfileId))
  )
    throw new Error(
      "The saved profiles contain invalid identities or an invalid selection.",
    );
  return { ...parsed, profiles };
}

export function readProfile(input: unknown): ProfileRecord {
  const record = envelope.parse(input);
  // Validate without read-time migration: the returned snapshot must match stored bytes.
  parseResumeDataForWrite(record.data);
  const data = record.data as ResumeData;
  const allowed = new Set([
    "summary",
    "notes",
    ...Object.keys(data.sections),
    ...data.customSections.map((section) => section.id),
  ]);
  if (record.sectionOrder.some((id) => !allowed.has(id)))
    throw new Error("The Profile contains an unknown section identity.");
  return { ...record, data };
}

export function prepareProfile(draft: ProfileRecord): ProfileRecord {
  const next = structuredClone(draft);
  if (next.name !== undefined) next.name = next.name.trim();
  for (const entry of experienceEntries(next.data)) {
    entry.bullets = (entry.bullets as string[])
      .map((text) => text.trim())
      .filter(Boolean);
  }
  syncResumeDates(next.data);
  next.updatedAt = new Date().toISOString();
  return readProfile(next);
}

/** Object key ordering is not a document change; array ordering is. */
export function sameProfile(left: unknown, right: unknown): boolean {
  const ordered = (value: unknown) =>
    JSON.stringify(value, (_key, child) =>
      child && typeof child === "object" && !Array.isArray(child)
        ? Object.fromEntries(
            Object.entries(child).sort(([a], [b]) => a.localeCompare(b)),
          )
        : child,
    );
  return ordered(left) === ordered(right);
}
