import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import ExperienceEditor from "@/resume/ExperienceEditor";
import { ResumeAccessibleText } from "@/resume/AccessibleText";
import { createBrowserRepository, createSampleResume, readRecord } from "@/resume/repository";
import { descriptionToBullets, bulletsToHtml } from "@reactive-resume/schema/resume/bullets";
import { parseResumeDataForWrite } from "@reactive-resume/schema/resume/write";
import { createResumeDataJsonSchema } from "@reactive-resume/schema/resume/json-schema";
import { buildSemanticTree } from "@reactive-resume/pdf/semantic/tree";

beforeEach(() => localStorage.clear());

it("converts lists, paragraphs, line breaks and plain text without adding claims", () => {
  expect(descriptionToBullets('<p>Built <strong>tools</strong> &amp; reports.</p><ul><li>Led a team.</li><li>Improved quality.<br>Documented changes.</li></ul>')).toEqual(["Built tools & reports.", "Led a team.", "Improved quality.", "Documented changes."]);
  expect(descriptionToBullets("• First result\n- Second result\n3. Third result")).toEqual(["First result", "Second result", "Third result"]);
  expect(descriptionToBullets('<p></p><script>unsafe()</script>')).toEqual([]);
  expect(bulletsToHtml(["Used < and & in reports"])).toBe("<ul><li>Used &lt; and &amp; in reports</li></ul>");
});

it("migrates all existing entries, nested roles, hidden custom experience and retains original storage", async () => {
  const sample = createSampleResume(0);
  const legacy = JSON.parse(JSON.stringify(sample));
  legacy.version = 1;
  const item = legacy.data.sections.experience.items[0];
  delete item.bullets;
  item.description = "<p>Built tools.</p><p>Supported teammates.</p>";
  item.roles = [{ id: crypto.randomUUID(), position: "Associate", period: "2021", description: "<ul><li>Handled requests.</li></ul>" }];
  legacy.data.customSections.push({ ...legacy.data.sections.experience, id: crypto.randomUUID(), type: "experience", hidden: true, items: [structuredClone(item)] });
  const original = JSON.stringify(legacy);
  localStorage.setItem("jobmutt.preview.resumes.v1." + sample.id, original);
  const repository = createBrowserRepository(localStorage);
  expect((await repository.list()).warnings).toEqual([]);
  const migrated = await repository.open(sample.id);
  expect(migrated.version).toBe(2);
  expect(migrated.createdAt).toBe(legacy.createdAt);
  expect(migrated.updatedAt).toBe(legacy.updatedAt);
  expect(migrated.data.sections.experience.items[0].bullets).toEqual(["Built tools.", "Supported teammates."]);
  expect(migrated.data.sections.experience.items[0].roles[0].bullets).toEqual(["Handled requests."]);
  expect(migrated.data.customSections[0].items[0]).not.toHaveProperty("description");
  expect(migrated.data.customSections[0].hidden).toBe(true);
  expect(localStorage.getItem("jobmutt.preview.backups.v1." + sample.id)).toBe(original);
  expect(await createBrowserRepository(localStorage).open(sample.id)).toEqual(migrated);
  expect(JSON.parse(localStorage.getItem("jobmutt.preview.resumes.v1." + sample.id)!)).toEqual(migrated);
});

it("requires bullet arrays in the published JSON contract and rejects free-form bodies on save", () => {
  const record = createSampleResume(0);
  const schema = createResumeDataJsonSchema() as any;
  const experience = schema.properties.sections.properties.experience.properties.items.items;
  expect(experience.properties).toHaveProperty("bullets");
  expect(experience.properties).not.toHaveProperty("description");
  expect(experience.required).toContain("bullets");
  for (const invalid of [undefined, "free text", [""], ["<p>HTML</p>"], ["two\nlines"], [123]]) {
    const data = structuredClone(record.data) as any;
    data.sections.experience.items[0].bullets = invalid;
    expect(() => parseResumeDataForWrite(data)).toThrow();
  }
  const data = structuredClone(record.data) as any;
  data.sections.experience.items[0].description = "Legacy body";
  expect(() => parseResumeDataForWrite(data)).toThrow();
});

it("leaves invalid legacy resumes untouched instead of discarding malformed roles", async () => {
  const record = JSON.parse(JSON.stringify(createSampleResume(0)));
  record.version = 1;
  record.data.sections.experience.items[0].roles = [{ position: 42, description: "Keep me" }];
  const raw = JSON.stringify(record);
  localStorage.setItem("jobmutt.preview.resumes.v1." + record.id, raw);
  expect((await createBrowserRepository(localStorage).list()).warnings).toHaveLength(1);
  expect(localStorage.getItem("jobmutt.preview.resumes.v1." + record.id)).toBe(raw);
});

it("saves guided edits across restart, reorders bullets, and preserves unrelated sections", async () => {
  const repository = createBrowserRepository(localStorage);
  const record = await repository.create(createSampleResume(0));
  const saved = vi.fn(async (draft) => { await repository.save(draft, record); });
  render(<ExperienceEditor record={record} onSave={saved} onCancel={() => {}} />);
  expect(screen.queryByRole("textbox", { name: "Description" })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole("textbox", { name: "Bullet 1" }), { target: { value: "Built accessible planning tools." } });
  fireEvent.click(screen.getByRole("button", { name: "Add bullet", exact: true }));
  fireEvent.change(screen.getByRole("textbox", { name: "Bullet 3" }), { target: { value: "Documented design decisions." } });
  fireEvent.click(screen.getByRole("button", { name: "Move bullet 3 up" }));
  fireEvent.click(screen.getByRole("button", { name: "Remove bullet 3" }));
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await screen.findByRole("button", { name: "Save changes" });
  await vi.waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  const reopened = await createBrowserRepository(localStorage).open(record.id);
  expect(reopened.data.sections.experience.items[0].bullets).toEqual(["Built accessible planning tools.", "Documented design decisions."]);
  expect(reopened.data.sections.education).toEqual(record.data.sections.education);
  expect(reopened.data.metadata).toEqual(record.data.metadata);
  render(<ResumeAccessibleText data={reopened.data} />);
  const content = screen.getByRole("region", { name: "Resume content" });
  expect(within(content).getByText("Built accessible planning tools.").tagName).toBe("LI");
});

it("retains drafts on save failure and supports discard", async () => {
  const cancel = vi.fn();
  render(<ExperienceEditor record={createSampleResume(0)} onSave={async () => { throw new Error("Disk full"); }} onCancel={cancel} />);
  fireEvent.change(screen.getByRole("textbox", { name: "Bullet 1" }), { target: { value: "Keep this draft" } });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Disk full");
  expect(screen.getByRole("textbox", { name: "Bullet 1" })).toHaveValue("Keep this draft");
  fireEvent.click(screen.getByRole("button", { name: "Discard" }));
  expect(cancel).toHaveBeenCalledOnce();
});

it("does not overwrite a concurrently changed saved resume", async () => {
  const repository = createBrowserRepository(localStorage);
  const record = await repository.create(createSampleResume(0));
  const other = { ...record, name: "Changed elsewhere" };
  await repository.save(other, record);
  await expect(repository.save({ ...record, name: "Stale edit" }, record)).rejects.toThrow("changed elsewhere");
  expect((await repository.open(record.id)).name).toBe("Changed elsewhere");
});

it("normalizes new positions before storage so their next edit can be saved", async () => {
  const repository = createBrowserRepository(localStorage);
  const original = await repository.create(createSampleResume(0));
  const draft = structuredClone(original);
  draft.data.sections.experience.items.push({ id: crypto.randomUUID(), hidden: false, company: "New company", position: "New position", location: "", period: "2025", website: { url: "", label: "", inlineLink: false }, bullets: ["Supported projects."], roles: [{ id: crypto.randomUUID(), position: "Associate", period: "2024", bullets: [] }] });
  const saved = await repository.save(draft, original);
  expect(JSON.parse(localStorage.getItem("jobmutt.preview.resumes.v1." + saved.id)!)).toEqual(saved);
  const edited = structuredClone(saved);
  edited.data.sections.experience.items[1].bullets.push("Documented progress.");
  expect(await repository.save(edited, saved)).toEqual(edited);
});

it("reads the legacy fixture with visible semantic bullet nodes for PDF rendering", () => {
  const sample = createSampleResume(0);
  const data = JSON.parse(readFileSync("tests/fixtures/legacy-sample.json", "utf8"));
  const record = readRecord({ ...sample, version: 1, data });
  const tree = buildSemanticTree({ data: record.data, template: record.data.metadata.template, page: record.data.metadata.layout.pages[0], pageNumber: 1, showHeader: true });
  expect(JSON.stringify(tree)).toContain("list-item");
  expect(JSON.stringify(tree)).toContain("description");
});
