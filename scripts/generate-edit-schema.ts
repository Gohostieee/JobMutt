import { writeFileSync } from "node:fs";
import { createResumeDataJsonSchema } from "../vendor/reactive-resume/schema/resume/json-schema";
import { getPresentLabel } from "../vendor/reactive-resume/schema/resume/dates";
import { localeSchema } from "../vendor/reactive-resume/utils/locale";
import "./generate-job-schema";
import "./generate-profile-import-schema";

// Built from the same published contract used by parseResumeDataForWrite.
writeFileSync(new URL("../src-tauri/src/resume-write-schema.json", import.meta.url),
  JSON.stringify(createResumeDataJsonSchema()) + "\n");

const dateFormats = Object.fromEntries(localeSchema.options.map((locale) => [locale, {
  present: getPresentLabel(locale),
  calendar: new Intl.DateTimeFormat(locale).resolvedOptions().calendar,
  short: Array.from({ length: 12 }, (_, month) => new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", timeZone: "UTC" })
    .formatToParts(Date.UTC(2020, month, 1)).map((part) => part.type === "year" ? "{year}" : part.value).join("")),
  long: Array.from({ length: 12 }, (_, month) => new Intl.DateTimeFormat(locale, { year: "numeric", month: "long", timeZone: "UTC" })
    .formatToParts(Date.UTC(2020, month, 1)).map((part) => part.type === "year" ? "{year}" : part.value).join("")),
  digits: Array.from({ length: 10 }, (_, digit) => new Intl.NumberFormat(locale, { useGrouping: false }).format(digit)),
}]));
writeFileSync(new URL("../src-tauri/src/date-formatting.json", import.meta.url), JSON.stringify(dateFormats) + "\n");
