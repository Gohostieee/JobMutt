import { expect, it, vi } from "vitest";
import fixture from "./fixtures/upstream-sample.json";
import { createNativeRepository } from "@/resume/repository";
import { createNativeEditService } from "@/resume/edit-service";

const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: native.invoke, isTauri: () => true }));

it("persists canonical v2 read upgrades so displayed and native edit snapshots agree", async () => {
  let stored = { version: 2, id: crypto.randomUUID(), name: "Canonical test", createdAt: "2026-10-08T12:00:00.000Z", updatedAt: "2026-10-08T12:00:00.000Z", data: structuredClone(fixture) };
  const original = structuredClone(stored);
  let writes = 0;
  native.invoke.mockImplementation(async (command, args) => {
    if (command === "open_resume") return structuredClone(stored);
    if (command === "save_resume") {
      expect(args.previous).toEqual(stored);
      stored = structuredClone(args.record); writes++;
      return structuredClone(stored);
    }
    if (command === "submit_edit") {
      expect(args.request.previous).toEqual(stored);
      return { ...args.request, resumeId: stored.id, status: "queued" };
    }
    throw new Error(`Unexpected native command: ${command}`);
  });
  const repository = createNativeRepository();
  const displayed = await repository.open(stored.id);
  expect(displayed).toEqual(stored);
  expect(stored.data).not.toEqual(original.data);
  expect(writes).toBe(1);
  expect(await repository.open(stored.id)).toEqual(displayed);
  expect(writes).toBe(1);
  await createNativeEditService().submit({ id: crypto.randomUUID(), previous: displayed,
    target: { sectionId: "experience", itemId: displayed.data.sections.experience.items[0].id, bullet: 0 }, instruction: "Make concise" });
});
