import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import ProfileWorkspace from "@/profile/ProfileWorkspace";
import { createProfile } from "@/profile/model";
import { createBrowserProfileRepository } from "@/profile/repository";

const native = vi.hoisted(() => ({ enabled: false, invoke: vi.fn() }));
const changes = vi.hoisted(() => ({ listener: (_change: { domain: string }) => {} }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => native.enabled, invoke: native.invoke }));
vi.mock("@/lib/workspace-events", () => ({
  useWorkspaceChanges: (listener: typeof changes.listener) => { changes.listener = listener; },
}));

beforeEach(() => {
  native.enabled = false;
  native.invoke.mockReset();
  localStorage.clear();
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: { request: async (_name: string, action: () => unknown) => action() },
  });
});

it("refreshes a clean profile after an agent write and preserves an unsaved draft", async () => {
  const repository = createBrowserProfileRepository(localStorage);
  const profile = createProfile("Career");
  profile.data.basics.name = "Original name";
  await repository.create(profile);
  render(<ProfileWorkspace repository={repository} onLeave={() => {}} />);
  const original = await screen.findByRole("textbox", { name: /Full name/ });
  expect(original).toHaveValue("Original name");
  const updated = structuredClone(profile);
  updated.data.basics.name = "Agent update";
  await repository.save(updated, profile);
  await act(async () => { changes.listener({ domain: "profiles" }); });
  await waitFor(() => expect(screen.getByRole("textbox", { name: /Full name/ })).toHaveValue("Agent update"));
  fireEvent.change(screen.getByRole("textbox", { name: /Full name/ }), { target: { value: "Unsaved draft" } });
  const next = structuredClone(updated);
  next.data.basics.name = "Another agent update";
  await repository.save(next, updated);
  await act(async () => { changes.listener({ domain: "profiles" }); });
  expect(screen.getByRole("textbox", { name: /Full name/ })).toHaveValue("Unsaved draft");
  expect(screen.getByRole("alert")).toHaveTextContent("changed elsewhere");
  expect((await repository.load())?.data.basics.name).toBe("Another agent update");
});
