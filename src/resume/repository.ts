import { invoke, isTauri } from "@tauri-apps/api/core";
import { z } from "zod";
import {
  parseResumeData,
  type ResumeData,
} from "@reactive-resume/schema/resume/data";
import { parseResumeDataForWrite } from "@reactive-resume/schema/resume/write";
import { defaultResumeData } from "@reactive-resume/schema/resume/default";
import { presentationSchema } from "./presentation";

const envelope = z.object({
  version: z.union([z.literal(1), z.literal(2)]),
  id: z.uuid(),
  name: z.string().trim().min(1).max(100),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  data: z.record(z.string(), z.unknown()),
  presentation: presentationSchema.optional(),
});

export type ResumeRecord = Omit<z.infer<typeof envelope>, "data" | "version"> & {
  version: 2;
  data: ResumeData;
};
export type ResumeSummary = Pick<ResumeRecord, "id" | "name" | "updatedAt"> & {
  person: string;
  headline: string;
};
export type Library = {
  resumes: ResumeSummary[];
  warnings: { file: string; message: string }[];
};
export interface ResumeRepository {
  list(): Promise<Library>;
  create(record: ResumeRecord): Promise<ResumeRecord>;
  open(id: string): Promise<ResumeRecord>;
  save(record: ResumeRecord, previous: ResumeRecord): Promise<ResumeRecord>;
}

export function readRecord(value: unknown, forWrite = false): ResumeRecord {
  const record = envelope.parse(value);
  if (forWrite && record.version !== 2) throw new Error("New saves must use resume version 2.");
  const input = record.version === 1 && !forWrite ? record.data : parseResumeDataForWrite(record.data);
  const data = parseResumeData(input);
  // Validate the migrated document against the strict, published bullet-only contract too.
  return { ...record, version: 2, data: parseResumeDataForWrite(data) };
}

function summarize(
  records: unknown[],
  warnings: Library["warnings"] = [],
): Library {
  const resumes: ResumeSummary[] = [];
  const issues = [...warnings];
  for (const value of records) {
    try {
      const record = readRecord(value);
      resumes.push({
        id: record.id,
        name: record.name,
        updatedAt: record.updatedAt,
        person: record.data.basics.name,
        headline: record.data.basics.headline,
      });
    } catch {
      const file =
        typeof value === "object" && value && "id" in value
          ? String(value.id)
          : "Unknown resume";
      issues.push({
        file,
        message: "This resume has invalid or unsupported document fields.",
      });
    }
  }
  resumes.sort(
    (a, b) =>
      Date.parse(b.updatedAt) - Date.parse(a.updatedAt) ||
      a.id.localeCompare(b.id),
  );
  return { resumes, warnings: issues };
}

export function createNativeRepository(): ResumeRepository {
  const migrate = async (value: unknown): Promise<ResumeRecord> => {
    const record = readRecord(value);
    if (envelope.parse(value).version === 1) {
      return readRecord(await invoke("migrate_resume", { record, previous: value }));
    }
    // A displayed snapshot must equal native storage. Canonical read transforms
    // (dates, trimmed bullets, defaults) otherwise create false edit conflicts.
    const ordered = (input: unknown) => JSON.stringify(input, (_key, child) => child && typeof child === "object" && !Array.isArray(child)
      ? Object.fromEntries(Object.entries(child).sort(([left], [right]) => left.localeCompare(right))) : child);
    if (ordered(record) !== ordered(value)) return readRecord(await invoke("save_resume", { record, previous: value }));
    return record;
  };
  return {
    async list() {
      const result = await invoke<{
        records: unknown[];
        warnings: Library["warnings"];
      }>("list_resumes");
      const records: ResumeRecord[] = [];
      for (const value of result.records) {
        try { records.push(await migrate(value)); }
        catch (error) {
          const id = value && typeof value === "object" && "id" in value ? String(value.id) : "Unknown resume";
          result.warnings.push({ file: id, message: readableError(error, "This resume could not be upgraded.") });
        }
      }
      return summarize(records, result.warnings);
    },
    async create(record) {
      return readRecord(
        await invoke("create_resume", { record: readRecord(record, true) }),
      );
    },
    async open(id) {
      z.uuid().parse(id);
      return migrate(await invoke("open_resume", { id }));
    },
    async save(record, previous) {
      return readRecord(await invoke("save_resume", { record: readRecord(record, true), previous }));
    },
  };
}

const previewPrefix = "jobmutt.preview.resumes.v1.";

/** Development-only library. Native builds always use Tauri's managed local files. */
export function createBrowserRepository(
  suppliedStorage?: Storage,
): ResumeRepository {
  const getStorage = () => suppliedStorage ?? window.localStorage;
  const read = (id: string): ResumeRecord => {
    z.uuid().parse(id);
    const raw = getStorage().getItem(previewPrefix + id);
    if (!raw)
      throw new Error(
        "This resume is no longer available. Return to the library and refresh it.",
      );
    const value = JSON.parse(raw);
    const record = readRecord(value);
    if (record.id !== id)
      throw new Error("The resume identity does not match its saved record.");
    if (value.version === 1) {
      const backup = "jobmutt.preview.backups.v1." + id;
      if (getStorage().getItem(backup) === null) getStorage().setItem(backup, raw);
      if (getStorage().getItem(previewPrefix + id) !== raw) throw new Error("This resume changed during migration. Please refresh.");
      getStorage().setItem(previewPrefix + id, JSON.stringify(record));
    }
    return record;
  };
  return {
    async list() {
      const storage = getStorage();
      const records: unknown[] = [],
        warnings: Library["warnings"] = [];
      for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index);
        if (!key?.startsWith(previewPrefix)) continue;
        try {
          records.push(read(key.slice(previewPrefix.length)));
        } catch {
          warnings.push({
            file: key.slice(previewPrefix.length),
            message:
              "This resume could not be read. Its saved data has been left intact.",
          });
        }
      }
      return summarize(records, warnings);
    },
    async create(candidate) {
      const storage = getStorage();
      const record = readRecord(candidate, true);
      const key = previewPrefix + record.id;
      if (storage.getItem(key) !== null) {
        const existing = read(record.id);
        if (JSON.stringify(existing) === JSON.stringify(record))
          return existing;
        throw new Error(
          "A different resume already has this identity. It was not overwritten.",
        );
      }
      storage.setItem(key, JSON.stringify(record));
      return read(record.id);
    },
    async open(id) {
      return read(id);
    },
    async save(candidate, previous) {
      const record = readRecord(candidate, true);
      const existing = read(record.id);
      if (record.id !== previous.id || JSON.stringify(existing) !== JSON.stringify(previous))
        throw new Error("This resume changed elsewhere. Reopen it before saving.");
      if (record.createdAt !== existing.createdAt) throw new Error("The resume creation date cannot change.");
      getStorage().setItem(previewPrefix + record.id, JSON.stringify(record));
      return read(record.id);
    },
  };
}

export function createDefaultRepository(): ResumeRepository {
  if (isTauri()) return createNativeRepository();
  return createBrowserRepository();
}

const profiles = [
  {
    name: "Avery Reed",
    role: "Product Designer",
    company: "Northline Studio",
    city: "Portland, OR",
    school: "Cedar Valley University",
    degree: "Bachelor of Design",
    skills: [
      "Product design",
      "User research",
      "Prototyping",
      "Design systems",
    ],
    description:
      "Designed accessible tools that help small teams plan their work. Partnered with engineers and researchers to turn customer feedback into thoughtful, easy-to-use products.",
  },
  {
    name: "Jordan Ellis",
    role: "Software Engineer",
    company: "Fieldwork Labs",
    city: "Austin, TX",
    school: "Westhaven Institute",
    degree: "Bachelor of Computer Science",
    skills: ["TypeScript", "React", "Testing", "API design"],
    description:
      "Built reliable applications for growing teams. Worked with product and design partners to improve accessibility, simplify workflows, and ship maintainable software.",
  },
  {
    name: "Morgan Chen",
    role: "Operations Specialist",
    company: "Brightwater Collective",
    city: "Seattle, WA",
    school: "Harbor College",
    degree: "Bachelor of Business Administration",
    skills: [
      "Process improvement",
      "Project coordination",
      "Reporting",
      "Customer operations",
    ],
    description:
      "Supported day-to-day operations for a community-focused team. Documented repeatable processes, coordinated projects, and helped colleagues deliver consistent customer experiences.",
  },
  {
    name: "Riley Bennett",
    role: "Marketing Coordinator",
    company: "Fernwood Creative",
    city: "Denver, CO",
    school: "Pinecrest University",
    degree: "Bachelor of Communications",
    skills: ["Content strategy", "Campaign planning", "Writing", "Analytics"],
    description:
      "Planned clear, useful campaigns for independent businesses. Collaborated with creative teams to translate research into practical content and consistent brand experiences.",
  },
] as const;

export function createSampleResume(
  profileIndex = crypto.getRandomValues(new Uint32Array(1))[0] %
    profiles.length,
): ResumeRecord {
  const profile = profiles[profileIndex % profiles.length];
  const data = structuredClone(defaultResumeData);
  const person = profile.name.toLowerCase().replaceAll(" ", ".");
  data.picture.hidden = true;
  data.basics = {
    name: profile.name,
    headline: profile.role,
    email: `${person}@example.com`,
    phone: "+1 (202) 555-0142",
    location: profile.city,
    website: { url: `https://example.com/${person}`, label: "Portfolio" },
    customFields: [],
  };
  data.summary.content = `<p>${profile.role} with experience helping collaborative teams turn complex problems into useful, approachable solutions. Curious, organized, and committed to clear communication.</p>`;
  data.sections.experience.items = [
    {
      id: crypto.randomUUID(),
      hidden: false,
      company: profile.company,
      position: profile.role,
      location: profile.city,
      period: "2022 - Present",
      dates: { start: "2022-01", end: null, present: true },
      website: { url: "", label: "", inlineLink: false },
      roles: [],
      bullets: [profile.description, "Collaborated across departments and documented decisions to keep projects moving."],
    },
  ];
  data.sections.education.items = [
    {
      id: crypto.randomUUID(),
      hidden: false,
      school: profile.school,
      degree: profile.degree,
      area: "",
      grade: "",
      location: profile.city,
      period: "2017 - 2021",
      dates: { start: "2017", end: "2021", present: false },
      website: { url: "", label: "", inlineLink: false },
      description:
        "<p>Studied foundational methods through collaborative projects and practical coursework.</p>",
    },
  ];
  data.sections.skills.items = profile.skills.map((name) => ({
    id: crypto.randomUUID(),
    hidden: false,
    name,
    level: 0,
    keywords: [],
    proficiency: "",
    icon: "",
    iconColor: "",
  }));
  data.sections.projects.items = [
    {
      id: crypto.randomUUID(),
      hidden: false,
      name: "Community toolkit",
      period: "2024",
      dates: { start: "2024", end: null, present: false },
      website: {
        url: "https://example.com/project",
        label: "Project",
        inlineLink: false,
      },
      description:
        "<p>A collaborative initiative that made everyday information easier to find and use.</p>",
    },
  ];
  data.metadata.template = "azurill";
  data.metadata.layout = {
    sidebarWidth: 30,
    pages: [
      {
        fullWidth: false,
        main: ["summary", "experience", "education", "projects"],
        sidebar: ["skills"],
      },
    ],
  };
  data.metadata.page = {
    ...data.metadata.page,
    marginX: 16,
    marginY: 16,
    gapX: 12,
    gapY: 8,
  };
  data.metadata.design.colors.primary = "rgba(30, 107, 93, 1)";
  data.metadata.typography.body = {
    fontFamily: "IBM Plex Serif",
    fontWeights: ["400", "600"],
    fontSize: 10,
    lineHeight: 1.5,
  };
  data.metadata.typography.heading = {
    fontFamily: "Fira Sans Condensed",
    fontWeights: ["500"],
    fontSize: 12,
    lineHeight: 1.5,
  };
  const now = new Date().toISOString();
  return {
    version: 2,
    id: crypto.randomUUID(),
    name: `${profile.name} · ${profile.role}`,
    createdAt: now,
    updatedAt: now,
    data: parseResumeData(data),
  };
}

export function readableError(error: unknown, fallback: string) {
  if (error instanceof z.ZodError)
    return "This resume has invalid or unsupported document fields.";
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : fallback;
  if (message.startsWith("Fonts could not be loaded:"))
    return "Some required fonts could not be loaded. Please try again.";
  if (message.startsWith("Some PDF text could not be rendered."))
    return "Some text could not be displayed with this resume's saved fonts.";
  return message;
}
