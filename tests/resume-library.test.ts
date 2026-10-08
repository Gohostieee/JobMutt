import { beforeEach, expect, it } from "vitest";
import {
  createBrowserRepository,
  createSampleResume,
} from "../src/resume/repository";
import { parseResumeDataForWrite } from "@reactive-resume/schema/resume/write";

beforeEach(() => localStorage.clear());

it("creates a fictional sample, opens the saved document, and retains it after restarting the library", async () => {
  const library = createBrowserRepository(localStorage);
  expect((await library.list()).resumes).toEqual([]);
  const sample = createSampleResume(0);
  const saved = await library.create(sample);
  expect(saved.data.basics.name).toBe("Avery Reed");
  expect(saved.data.sections.experience.items[0].company).toBe(
    "Northline Studio",
  );
  expect(saved.data.metadata.template).toBe("azurill");
  expect((await library.open(saved.id)).data).toEqual(saved.data);
  const restarted = createBrowserRepository(localStorage);
  expect((await restarted.list()).resumes[0].id).toBe(saved.id);
  expect(await restarted.open(saved.id)).toEqual(saved);
});

it("keeps independent samples, matching titles, and ordering stable across reopen", async () => {
  const repository = createBrowserRepository(localStorage);
  const first = createSampleResume(0);
  const second = createSampleResume(1);
  second.name = first.name;
  first.updatedAt = "2026-10-01T00:00:00.000Z";
  second.updatedAt = "2026-10-02T00:00:00.000Z";
  for (const record of [first, second]) {
    expect(() => parseResumeDataForWrite(record.data)).not.toThrow();
    await repository.create(record);
  }
  expect(first.id).not.toBe(second.id);
  expect(first.data.basics.name).not.toBe(second.data.basics.name);
  expect((await repository.list()).resumes.map(({ id }) => id)).toEqual([
    second.id,
    first.id,
  ]);
  expect((await repository.open(first.id)).data.basics.name).toBe(
    first.data.basics.name,
  );
  expect((await repository.open(second.id)).data.basics.name).toBe(
    second.data.basics.name,
  );
});

it("reconciles a retried creation without duplicating or replacing an existing resume", async () => {
  const repository = createBrowserRepository(localStorage);
  const record = createSampleResume(0);
  await repository.create(record);
  expect(await repository.create(record)).toEqual(record);
  await expect(
    repository.create({ ...record, name: "Conflicting content" }),
  ).rejects.toThrow("not overwritten");
  expect((await repository.list()).resumes).toHaveLength(1);
  expect(await repository.open(record.id)).toEqual(record);
});

it("leaves corrupt records intact, lists good records, and reports missing selections", async () => {
  const repository = createBrowserRepository(localStorage);
  const good = await repository.create(createSampleResume(0));
  const corruptKey = "jobmutt.preview.resumes.v1." + crypto.randomUUID();
  localStorage.setItem(corruptKey, "{broken");
  const library = await repository.list();
  expect(library.resumes.map(({ id }) => id)).toEqual([good.id]);
  expect(library.warnings).toHaveLength(1);
  expect(localStorage.getItem(corruptKey)).toBe("{broken");
  localStorage.removeItem("jobmutt.preview.resumes.v1." + good.id);
  await expect(repository.open(good.id)).rejects.toThrow("no longer available");
});

it("sorts update instants correctly when saved timestamps have different precision", async () => {
  const repository = createBrowserRepository(localStorage);
  const older = createSampleResume(0),
    newer = createSampleResume(1);
  older.updatedAt = "2026-10-08T12:00:00Z";
  newer.updatedAt = "2026-10-08T12:00:00.100Z";
  await repository.create(older);
  await repository.create(newer);
  expect((await repository.list()).resumes.map(({ id }) => id)).toEqual([
    newer.id,
    older.id,
  ]);
});
