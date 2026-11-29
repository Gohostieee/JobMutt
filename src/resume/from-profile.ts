import { profileName, readProfile, type ProfileRecord } from "@/profile/model";
import { visibleSections } from "@/profile/sections";
import { readRecord, type ResumeRecord } from "./repository";
import { defaultPresentation } from "./presentation";
import { resumeBlocks } from "./render/content";

export function resumeFromProfile(profile: ProfileRecord, name: string, format: "a4" | "letter"): ResumeRecord {
  const data = structuredClone(readProfile(profile).data);
  const order = visibleSections(profile).filter((id) => id !== "notes" &&
    (id === "summary" || id in data.sections || data.customSections.some((section) => section.id === id && section.type !== "cover-letter")));
  data.metadata.layout.pages = [{ fullWidth: true, main: order, sidebar: [] }];
  data.metadata.notes = "";
  data.metadata.styleRules = [];
  data.metadata.page = { ...data.metadata.page, format, dateFormat: "long", marginX: 50.9, marginY: 50.43 };
  const now = new Date().toISOString();
  const record = readRecord({ version: 2, id: crypto.randomUUID(), name: name.trim() || `${profileName(profile)} resume`,
    createdAt: now, updatedAt: now, presentation: defaultPresentation, data }, true);
  if (!resumeBlocks(record.data).length) throw new Error("This profile has no visible career information. Add some details in Profile first.");
  return record;
}
