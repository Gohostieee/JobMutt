import { expect, it } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import App from "@/App";
import { createBrowserRepository, createSampleResume } from "@/resume/repository";
import { createSimulatedEditService } from "@/resume/edit-service";

it("restores accepted edit progress across navigation and loads an off-page saved result", async () => {
  localStorage.clear();
  const repository = createBrowserRepository(localStorage);
  const original = await repository.create(createSampleResume(0));
  let complete!: () => void;
  const pending = new Promise<void>((resolve) => { complete = resolve; });
  const service = createSimulatedEditService(repository, async () => {
    await pending;
    const result = structuredClone(original);
    result.updatedAt = "2026-10-09T12:00:00.000Z";
    result.data.sections.experience.items[0].bullets[0] = "Designed accessible tools with engineers.";
    return result;
  });
  await service.submit({ id: crypto.randomUUID(), previous: original,
    target: { sectionId: "experience", itemId: original.data.sections.experience.items[0].id, bullet: 0 }, instruction: "Make concise" });
  render(<App repository={repository} editService={service} />);
  expect(await screen.findByText("Making changes")).toBeVisible();
  fireEvent.click(await screen.findByRole("button", { name: `Open ${original.name}` }));
  expect(await screen.findByText("Make concise")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "My resumes" }));
  complete();
  await waitFor(async () => expect((await service.list())[0].status).toBe("succeeded"));
  expect(await screen.findByText("Change saved")).toBeVisible();
  fireEvent.click(await screen.findByRole("button", { name: `Open ${original.name}` }));
  expect(await screen.findByRole("button", { name: "Undo change" })).toBeEnabled();
  expect((await repository.open(original.id)).data.sections.experience.items[0].bullets[0]).toBe("Designed accessible tools with engineers.");
  fireEvent.click(screen.getByRole("button", { name: "Undo change" }));
  await waitFor(async () => expect((await repository.open(original.id)).data).toEqual(original.data));
}, 15000);
