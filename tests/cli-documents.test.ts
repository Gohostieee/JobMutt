import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { GlobalWorkerOptions } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createProfile } from "@/profile/model";
import { newItem } from "@/profile/sections";
import { resumeFromProfile } from "@/resume/from-profile";
import { renderResume } from "@/resume/render/renderer";
import { inspectResumeDocument } from "@/resume/document";
import { performDocumentTask } from "@/resume/document-bridge";

beforeEach(() => {
  GlobalWorkerOptions.workerSrc = pathToFileURL(resolve("node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs")).href;
  vi.stubGlobal("fetch", async (input: string) => {
    if (!String(input).startsWith("/fonts/")) throw new Error("Unexpected external request");
    return new Response(await readFile(new URL("../public" + input, import.meta.url)));
  });
});
afterEach(() => vi.unstubAllGlobals());

function career() {
  const profile = createProfile("Engineering");
  profile.data.basics = { ...profile.data.basics, name: "Alex Morgan", email: "alex@example.com", headline: "Software Engineer" };
  profile.sectionOrder = ["experience", "skills"];
  profile.data.metadata.notes = "PRIVATE CAREER NOTE";
  profile.data.sections.experience.items.push({ ...newItem("experience"), company: "Example Studio", position: "Senior Engineer", bullets: ["Built reliable tools for twelve teams."], roles: [] } as never);
  return profile;
}

it("creates through the app's conversion without changing the profile or leaking private notes", async () => {
  const profile = career(), previous = structuredClone(profile);
  const id = crypto.randomUUID(), createdAt = new Date().toISOString();
  const record = await performDocumentTask({ kind: "fromProfile", profile, id, createdAt, updatedAt: createdAt, name: "Engineering application", format: "letter" }, new AbortController().signal) as ReturnType<typeof resumeFromProfile>;
  expect(record.id).toBe(id);
  expect(record.createdAt).toBe(createdAt);
  expect(record.data.metadata.notes).toBe("");
  expect(record.data.metadata.page.format).toBe("letter");
  expect(record.presentation?.template).toBe("classic-serif");
  expect(profile).toEqual(previous);
  const result = await performDocumentTask({ kind: "render", record, preview: false }, new AbortController().signal) as { report: { passed: boolean; pages: { text: string }[] }; pdf: number[] };
  expect(result.report.passed).toBe(true);
  const text = result.report.pages.map((page) => page.text).join(" ");
  expect(text).toContain("Built reliable tools");
  expect(text).not.toContain("PRIVATE CAREER NOTE");
  expect(Buffer.from(result.pdf).subarray(0, 5).toString()).toBe("%PDF-");
});

it("checks complete text across pages, detects dropped content, and flags page overflow", async () => {
  const profile = career();
  profile.data.sections.experience.items[0].bullets = Array.from({ length: 90 }, (_, index) => `Achievement ${index + 1}: Delivered reliable software and helped engineering partners improve service quality.`);
  const record = resumeFromProfile(profile, "Long application", "a4");
  const rendered = await renderResume(record);
  const checked = await inspectResumeDocument(record, rendered, false, new AbortController().signal);
  expect(checked.report.errors).toEqual([]);
  expect(checked.report.pageCount).toBeGreaterThan(1);
  expect(checked.report.pages.at(-1)?.text).toContain("Achievement 90");
  const missing = structuredClone(record);
  missing.data.sections.experience.items[0].bullets.push("A missing claim must never silently disappear.");
  const bad = await inspectResumeDocument(missing, { ...rendered, pageMap: { ...rendered.pageMap, nodes: [...rendered.pageMap.nodes,
    { key: "clipped", kind: "header", page: 0, x: -10, y: 0, width: 100, height: 10 }] } }, false, new AbortController().signal);
  expect(bad.report.passed).toBe(false);
  expect(bad.report.errors.map((issue) => issue.code)).toEqual(expect.arrayContaining(["missing-text", "page-overflow"]));
});

it("rejects unrenderable glyphs and margins that leave no usable page", async () => {
  const record = resumeFromProfile(career(), "Application", "letter");
  record.data.metadata.page.marginY = 500;
  await expect(performDocumentTask({ kind: "render", record, preview: false }, new AbortController().signal)).rejects.toThrow("marginY");
  record.data.metadata.page.marginY = 50;
  record.data.sections.experience.items[0].bullets = ["Built tools 🧑"];
  await expect(performDocumentTask({ kind: "render", record, preview: false }, new AbortController().signal)).rejects.toThrow("cannot render");
});
