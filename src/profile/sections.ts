import type {
  CustomSection,
  CustomSectionType,
  ResumeData,
} from "@reactive-resume/schema/resume/data";
import { defaultResumeData } from "@reactive-resume/schema/resume/default";
import type { ProfileRecord } from "./model";

export type ContentType = Exclude<CustomSectionType, "cover-letter">;
export type Item = { id: string; hidden: boolean; [key: string]: unknown };
export type FieldDefinition = {
  key: string;
  label: string;
  optional?: boolean;
};
type Definition = {
  title: string;
  noun: string;
  hint: string;
  fields: FieldDefinition[];
  dates?: "period" | "date";
  rich?: string;
  keywords?: boolean;
  level?: boolean;
  website?: boolean;
};
const field = (
  key: string,
  label: string,
  optional = false,
): FieldDefinition => ({ key, label, optional });

export const sectionDefinitions: Record<ContentType, Definition> = {
  experience: {
    title: "Work experience",
    noun: "experience",
    hint: "Roles, responsibilities and achievements",
    fields: [
      field("company", "Company"),
      field("position", "Job title"),
      field("location", "Location", true),
    ],
    dates: "period",
    website: true,
  },
  education: {
    title: "Education",
    noun: "education",
    hint: "Degrees, qualifications and courses",
    fields: [
      field("school", "Institution"),
      field("degree", "Degree or qualification"),
      field("area", "Area of study", true),
      field("grade", "Grade or score", true),
      field("location", "Location", true),
    ],
    dates: "period",
    website: true,
    rich: "Additional details",
  },
  projects: {
    title: "Projects",
    noun: "project",
    hint: "Projects, case studies and portfolio pieces",
    fields: [field("name", "Project name")],
    dates: "period",
    website: true,
    rich: "Description and achievements",
  },
  profiles: {
    title: "Portfolio and links",
    noun: "link",
    hint: "Your website, social profiles and online work",
    fields: [
      field("network", "Platform or link name"),
      field("username", "Username", true),
    ],
    website: true,
  },
  skills: {
    title: "Skills",
    noun: "skill",
    hint: "Individual skills and groups of related skills",
    fields: [
      field("name", "Skill or group name"),
      field("proficiency", "Proficiency", true),
    ],
    keywords: true,
    level: true,
  },
  languages: {
    title: "Languages",
    noun: "language",
    hint: "Languages and your fluency",
    fields: [field("language", "Language"), field("fluency", "Fluency", true)],
    level: true,
  },
  interests: {
    title: "Interests",
    noun: "interest",
    hint: "Interests and related topics",
    fields: [field("name", "Interest")],
    keywords: true,
  },
  awards: {
    title: "Awards",
    noun: "award",
    hint: "Recognition and achievements",
    fields: [
      field("title", "Award title"),
      field("awarder", "Awarding organization"),
    ],
    dates: "date",
    website: true,
    rich: "Additional details",
  },
  certifications: {
    title: "Certifications",
    noun: "certification",
    hint: "Professional credentials",
    fields: [field("title", "Certification title"), field("issuer", "Issuer")],
    dates: "date",
    website: true,
    rich: "Additional details",
  },
  publications: {
    title: "Publications",
    noun: "publication",
    hint: "Published articles, books and research",
    fields: [
      field("title", "Publication title"),
      field("publisher", "Publisher"),
    ],
    dates: "date",
    website: true,
    rich: "Additional details",
  },
  volunteer: {
    title: "Volunteer",
    noun: "volunteer entry",
    hint: "Community involvement and unpaid work",
    fields: [
      field("organization", "Organization"),
      field("location", "Location", true),
    ],
    dates: "period",
    website: true,
    rich: "Role and additional details",
  },
  references: {
    title: "References",
    noun: "reference",
    hint: "Contacts, testimonials or an availability statement",
    fields: [
      field("name", "Name or availability statement"),
      field("position", "Position", true),
      field("phone", "Phone", true),
    ],
    website: true,
    rich: "Contact details and notes",
  },
  summary: {
    title: "Summary",
    noun: "summary",
    hint: "A professional introduction",
    fields: [],
    rich: "Summary",
  },
};

export function newItem(type: ContentType): Item {
  const definition = sectionDefinitions[type];
  const item: Item = { id: crypto.randomUUID(), hidden: false };
  for (const { key } of definition.fields) item[key] = "";
  if (definition.website)
    item.website = { url: "", label: "", inlineLink: false };
  if (definition.dates) {
    item[definition.dates] = "";
    item.dates = { start: null, end: null, present: false };
  }
  if (definition.rich)
    item[type === "summary" ? "content" : "description"] = "";
  if (definition.keywords) item.keywords = [];
  if (definition.level) item.level = 0;
  if (["profiles", "skills", "interests"].includes(type)) {
    item.icon = "";
    item.iconColor = "";
  }
  if (type === "experience") {
    item.bullets = [];
    item.roles = [];
  }
  return item;
}

export function itemSummary(type: ContentType, item: Item): string {
  return (
    sectionDefinitions[type].fields
      .filter((field) => !field.optional)
      .map(({ key }) => String(item[key] || ""))
      .filter(Boolean)
      .join(" · ") || "New " + sectionDefinitions[type].noun
  );
}

export function hasContent(value: unknown, key = ""): boolean {
  if (["id", "hidden", "icon", "iconColor", "inlineLink"].includes(key))
    return false;
  if (typeof value === "string")
    return Boolean(value.replace(/<[^>]*>/g, "").trim());
  if (typeof value === "number") return value !== 0;
  if (typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.some((child) => hasContent(child));
  if (value && typeof value === "object")
    return Object.entries(value).some(([key, child]) => hasContent(child, key));
  return false;
}

export function getSection(data: ResumeData, id: string) {
  if (id in data.sections) {
    const type = id as keyof ResumeData["sections"];
    return { type: type as ContentType, section: data.sections[type] };
  }
  const section = data.customSections.find((section) => section.id === id);
  return section && section.type !== "cover-letter"
    ? { type: section.type as ContentType, section }
    : null;
}

export function visibleSections(profile: ProfileRecord): string[] {
  const { data } = profile;
  const ids = [...profile.sectionOrder];
  if (data.summary.content) ids.push("summary");
  if (data.metadata.notes) ids.push("notes");
  for (const [id, section] of Object.entries(data.sections))
    if (section.items.length) ids.push(id);
  for (const section of data.customSections)
    if (section.type !== "cover-letter") ids.push(section.id);
  return [...new Set(ids)];
}

export function sectionTitle(data: ResumeData, id: string): string {
  if (id === "summary") return data.summary.title || "Summary";
  if (id === "notes") return "Private notes";
  const found = getSection(data, id);
  return found
    ? found.section.title || sectionDefinitions[found.type].title
    : id;
}

export function createCustomSection(
  type: ContentType,
  title: string,
): CustomSection {
  return {
    ...structuredClone(defaultResumeData.sections.experience),
    id: crypto.randomUUID(),
    type,
    title,
    items: [newItem(type)],
  } as CustomSection;
}
