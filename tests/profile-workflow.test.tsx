import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import App from "@/App";
import {
  createBrowserProfileRepository,
  profileStorageKey,
  profilesStorageKey,
  type ProfileRepository,
} from "@/profile/repository";
import { createProfile } from "@/profile/model";
import { createBrowserRepository } from "@/resume/repository";

beforeEach(() => {
  // Happy DOM lacks Web Locks. Model that platform boundary here; the desktop
  // WebView harness also exercises the real browser lock across two contexts.
  let queue = Promise.resolve<unknown>(undefined);
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: {
      request: (_name: string, callback: () => unknown) => {
        const task = queue.then(callback);
        queue = task.catch(() => undefined);
        return task;
      },
    },
  });
  localStorage.clear();
});

it("migrates a legacy profile without changing its snapshot and preserves it when adding another", async () => {
  const legacy = createProfile();
  delete legacy.name;
  legacy.data.basics.name = "Existing person";
  const bytes = JSON.stringify(legacy);
  localStorage.setItem(profileStorageKey, bytes);
  const repository = createBrowserProfileRepository(localStorage);
  expect(await repository.load()).toEqual(legacy);
  expect(localStorage.getItem(profilesStorageKey)).toBeNull();
  const second = createProfile("Second profile");
  await repository.create(second);
  expect((await repository.list()).profiles).toEqual([legacy, second]);
  expect(localStorage.getItem(profileStorageKey)).toBe(bytes);
  await repository.activate(legacy.id);
  expect(await createBrowserProfileRepository(localStorage).load()).toEqual(legacy);
});

it("merges concurrent additions and edits by identity without changing another window's active profile", async () => {
  const a = createBrowserProfileRepository(localStorage), b = createBrowserProfileRepository(localStorage);
  const first = createProfile("First"), second = createProfile("Second");
  await Promise.all([a.create(first), b.create(second)]);
  expect((await a.list()).profiles).toHaveLength(2);
  await b.activate(second.id);
  const changed = structuredClone(first);
  changed.data.basics.name = "Edited in another window";
  await a.save(changed, first);
  expect(await b.load()).toEqual(second);
  expect((await b.list()).profiles.find((profile) => profile.id === first.id)).toEqual(changed);
  await expect(a.save(first, first)).rejects.toThrow("changed elsewhere");
  await expect(a.activate(crypto.randomUUID())).rejects.toThrow("no longer available");
  localStorage.setItem(profilesStorageKey, "{broken");
  await expect(a.create(createProfile())).rejects.toThrow("unreadable");
  expect(localStorage.getItem(profilesStorageKey)).toBe("{broken");
});

it("creates named profiles, switches isolated career details, renames them and restores the selection after reopening", async () => {
  const repository = createBrowserProfileRepository(localStorage);
  const first = createProfile("Engineering");
  first.data.basics.name = "Alex Engineer";
  await repository.save(first, null);
  const view = render(<App profileRepository={repository} />);
  fireEvent.click(await screen.findByRole("button", { name: "Profile", exact: true }));
  await screen.findByRole("combobox", { name: "Current profile" });
  fireEvent.click(screen.getByRole("button", { name: "New profile", exact: true }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByRole("textbox", { name: "Profile name" }), { target: { value: "Design" } });
  fireEvent.click(dialog.getByRole("button", { name: "Create profile" }));
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(screen.getByRole("textbox", { name: "Full name" })).toHaveValue("");
  const secondId = (await repository.load())!.id;
  fireEvent.change(screen.getByRole("textbox", { name: "Full name" }), { target: { value: "Jamie Designer" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Profile name" }), { target: { value: "Product design" } });
  fireEvent.click(screen.getByRole("button", { name: "Save profile", exact: true }));
  await screen.findByText("Saved in this browser");
  fireEvent.change(screen.getByRole("combobox", { name: "Current profile" }), { target: { value: first.id } });
  await vi.waitFor(() => expect(screen.getByRole("textbox", { name: "Full name" })).toHaveValue("Alex Engineer"));
  fireEvent.change(screen.getByRole("combobox", { name: "Current profile" }), { target: { value: secondId } });
  await vi.waitFor(() => expect(screen.getByRole("textbox", { name: "Full name" })).toHaveValue("Jamie Designer"));
  view.unmount();
  render(<App profileRepository={createBrowserProfileRepository(localStorage)} />);
  fireEvent.click(await screen.findByRole("button", { name: "Profile", exact: true }));
  expect(await screen.findByRole("textbox", { name: "Full name" })).toHaveValue("Jamie Designer");
  expect(screen.getByRole("textbox", { name: "Profile name" })).toHaveValue("Product design");
  expect(screen.getByRole("combobox", { name: "Current profile" })).toHaveValue(secondId);
});

it("protects dirty drafts on switch, preserves failed saves, then saves or discards only the source profile", async () => {
  const repository = createBrowserProfileRepository(localStorage);
  const first = createProfile("First"), second = createProfile("Second");
  first.data.basics.name = "First saved";
  second.data.basics.name = "Second saved";
  await repository.create(first);
  await repository.create(second);
  await repository.activate(first.id);
  let fail = true;
  render(<App profileRepository={{ ...repository, save: async (...args) => {
    if (fail) throw new Error("Disk full");
    return repository.save(...args);
  } }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Profile", exact: true }));
  fireEvent.change(await screen.findByRole("textbox", { name: "Full name" }), { target: { value: "First draft" } });
  const switchToSecond = () => fireEvent.change(screen.getByRole("combobox", { name: "Current profile" }), { target: { value: second.id } });
  switchToSecond();
  fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
  expect(screen.getByRole("combobox", { name: "Current profile" })).toHaveValue(first.id);
  switchToSecond();
  fireEvent.click(screen.getByRole("button", { name: "Save and switch" }));
  await screen.findByText("Disk full");
  expect(screen.getByRole("textbox", { name: "Full name" })).toHaveValue("First draft");
  expect((await repository.load())!.id).toBe(first.id);
  fail = false;
  switchToSecond();
  fireEvent.click(screen.getByRole("button", { name: "Save and switch" }));
  await vi.waitFor(() => expect(screen.getByRole("textbox", { name: "Full name" })).toHaveValue("Second saved"));
  expect((await repository.list()).profiles.find((profile) => profile.id === first.id)!.data.basics.name).toBe("First draft");
  fireEvent.change(screen.getByRole("textbox", { name: "Full name" }), { target: { value: "Second discarded" } });
  fireEvent.change(screen.getByRole("combobox", { name: "Current profile" }), { target: { value: first.id } });
  fireEvent.click(screen.getByRole("button", { name: "Discard and switch" }));
  await vi.waitFor(() => expect(screen.getByRole("textbox", { name: "Full name" })).toHaveValue("First draft"));
  expect((await repository.list()).profiles.find((profile) => profile.id === second.id)!.data.basics.name).toBe("Second saved");
});

it("coordinates competing saves and first-save races through the browser storage boundary", async () => {
  const a = createBrowserProfileRepository(localStorage),
    b = createBrowserProfileRepository(localStorage);
  const first = createProfile(),
    other = createProfile();
  const creates = await Promise.allSettled([
    a.save(first, null),
    b.save(other, null),
  ]);
  expect(
    creates.filter((result) => result.status === "fulfilled"),
  ).toHaveLength(1);
  const saved = (await a.load())!;
  const one = structuredClone(saved),
    two = structuredClone(saved);
  one.data.basics.name = "First";
  two.data.basics.name = "Second";
  const updates = await Promise.allSettled([
    a.save(one, saved),
    b.save(two, saved),
  ]);
  expect(
    updates.filter((result) => result.status === "fulfilled"),
  ).toHaveLength(1);
  const winner = updates.find((result) => result.status === "fulfilled")!;
  expect(await b.load()).toEqual(
    winner.status === "fulfilled" ? winner.value : null,
  );
});

it("moves focus after modal creation and associates blocking bullet errors with the input", async () => {
  const repository = createBrowserProfileRepository(localStorage);
  render(<App profileRepository={repository} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Profile", exact: true }),
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Add section", exact: true }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Add Work experience", exact: true }),
  );
  await vi.waitFor(() =>
    expect(screen.getByRole("textbox", { name: "Company" })).toHaveFocus(),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Add bullet", exact: true }),
  );
  fireEvent.change(screen.getByRole("textbox", { name: /Bullet 1/ }), {
    target: { value: "<b>Authored text</b>" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Save profile", exact: true }),
  );
  const bullet = screen.getByRole("textbox", { name: /Bullet 1/ });
  await vi.waitFor(() => expect(bullet).toHaveFocus());
  expect(bullet).toHaveAttribute("aria-invalid", "true");
  expect(bullet).toHaveAccessibleDescription(
    "Use plain text in each bullet, without HTML or line breaks.",
  );
  expect(await repository.load()).toBeNull();
  fireEvent.change(bullet, { target: { value: "Authored text" } });
  fireEvent.click(
    screen.getByRole("button", { name: "Add section", exact: true }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Custom section", exact: true }),
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Section name" }), {
    target: { value: "About my work" },
  });
  fireEvent.change(screen.getByRole("combobox", { name: "Section type" }), {
    target: { value: "summary" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Create section", exact: true }),
  );
  await vi.waitFor(() =>
    expect(
      screen.getByRole("textbox", { name: "Summary", exact: true }),
    ).toHaveFocus(),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Add summary", exact: true }),
  );
  await vi.waitFor(() =>
    expect(
      screen.getAllByRole("textbox", { name: "Summary", exact: true })[1],
    ).toHaveFocus(),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Add section", exact: true }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Custom section", exact: true }),
  );
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await vi.waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Add section", exact: true }),
    ).toHaveFocus(),
  );
});

it("protects keyword edits before blur and keeps empty enabled sections when saved", async () => {
  const repository = createBrowserProfileRepository(localStorage);
  render(<App profileRepository={repository} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Profile", exact: true }),
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Add Skills", exact: true }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Save profile", exact: true }),
  );
  await screen.findByText("Saved in this browser");
  fireEvent.click(screen.getByRole("button", { name: "Add keyword" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Keyword 1" }), {
    target: { value: "Work in progress" },
  });
  expect(
    screen.getByRole("button", { name: "Save profile", exact: true }),
  ).toBeEnabled();
  fireEvent.click(
    screen.getByRole("button", { name: "My resumes", exact: true }),
  );
  expect(screen.getByRole("dialog")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
  fireEvent.click(
    screen.getByRole("button", { name: "Save profile", exact: true }),
  );
  await screen.findByText("Saved in this browser");
  expect(
    (await repository.load())!.data.sections.skills.items[0].keywords,
  ).toEqual(["Work in progress"]);
  fireEvent.click(
    screen.getByRole("button", { name: "Add section", exact: true }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Add Education", exact: true }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Remove education 1", exact: true }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Save profile", exact: true }),
  );
  await screen.findByText("Saved in this browser");
  const saved = (await repository.load())!;
  expect(saved.sectionOrder).toContain("education");
  expect(saved.data.sections.education.items).toEqual([]);
});

it("starts with blank personal details and saves a reusable profile across reopening without creating a resume", async () => {
  const resumes = createBrowserRepository(localStorage);
  const view = render(
    <App
      repository={resumes}
      profileRepository={createBrowserProfileRepository(localStorage)}
    />,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Profile", exact: true }),
  );
  expect(await screen.findByRole("textbox", { name: "Full name" })).toHaveValue(
    "",
  );
  expect(
    screen.queryByRole("textbox", { name: "Company" }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Save profile", exact: true }),
  ).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox", { name: "Full name" }), {
    target: { value: "Alex Example" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "Headline" }), {
    target: { value: "Product engineer" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Save profile", exact: true }),
  );
  expect(await screen.findByText("Saved in this browser")).toBeVisible();
  view.unmount();
  render(
    <App
      repository={resumes}
      profileRepository={createBrowserProfileRepository(localStorage)}
    />,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Profile", exact: true }),
  );
  expect(await screen.findByRole("textbox", { name: "Full name" })).toHaveValue(
    "Alex Example",
  );
  expect(screen.getByRole("textbox", { name: "Headline" })).toHaveValue(
    "Product engineer",
  );
  expect((await resumes.list()).resumes).toEqual([]);
});

it("retains the complete draft after a failed save and safely saves before leaving", async () => {
  const repository = createBrowserProfileRepository(localStorage);
  let fail = true;
  const failing: ProfileRepository = {
    ...repository,
    load: repository.load,
    save: async (...args) => {
      if (fail) throw new Error("Disk full");
      return repository.save(...args);
    },
  };
  render(<App profileRepository={failing} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Profile", exact: true }),
  );
  fireEvent.change(await screen.findByRole("textbox", { name: "Full name" }), {
    target: { value: "Keep this draft" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "My resumes", exact: true }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
  expect(screen.getByRole("textbox", { name: "Full name" })).toHaveValue(
    "Keep this draft",
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Save profile", exact: true }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("Disk full");
  expect(screen.getByRole("textbox", { name: "Full name" })).toHaveValue(
    "Keep this draft",
  );
  expect(await repository.load()).toBeNull();
  fail = false;
  fireEvent.click(
    screen.getByRole("button", { name: "My resumes", exact: true }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Save and leave" }));
  expect(
    await screen.findByRole("heading", { name: "My resumes" }),
  ).toBeVisible();
  expect((await repository.load())!.data.basics.name).toBe("Keep this draft");
});

it("discards every unsaved field and section and keeps a conflicting draft until explicit reload", async () => {
  const repository = createBrowserProfileRepository(localStorage);
  const original = createProfile();
  original.data.basics.name = "Saved name";
  await repository.save(original, null);
  render(<App profileRepository={repository} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Profile", exact: true }),
  );
  fireEvent.change(await screen.findByRole("textbox", { name: "Full name" }), {
    target: { value: "Draft name" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Add Education", exact: true }),
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Institution" }), {
    target: { value: "Unsaved school" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Discard changes", exact: true }),
  );
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Discard changes",
      exact: true,
    }),
  );
  expect(screen.getByRole("textbox", { name: "Full name" })).toHaveValue(
    "Saved name",
  );
  expect(
    screen.queryByRole("button", { name: /^Education \d/ }),
  ).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole("textbox", { name: "Full name" }), {
    target: { value: "My newer draft" },
  });
  const elsewhere = structuredClone(original);
  elsewhere.data.basics.name = "Saved elsewhere";
  await repository.save(elsewhere, original);
  fireEvent.click(
    screen.getByRole("button", { name: "Save profile", exact: true }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "changed elsewhere",
  );
  expect(screen.getByRole("textbox", { name: "Full name" })).toHaveValue(
    "My newer draft",
  );
  fireEvent.click(screen.getByRole("button", { name: "Reload saved Profile" }));
  fireEvent.click(
    screen.getByRole("button", { name: "Reload and discard draft" }),
  );
  expect(await screen.findByRole("textbox", { name: "Full name" })).toHaveValue(
    "Saved elsewhere",
  );
});

it("reconciles a lost save acknowledgment and protects malformed saved records", async () => {
  const repository = createBrowserProfileRepository(localStorage);
  let lost = true;
  render(
    <App
      profileRepository={{
        ...repository,
        load: repository.load,
        save: async (...args) => {
          const saved = await repository.save(...args);
          if (lost) {
            lost = false;
            throw new Error("Acknowledgment lost");
          }
          return saved;
        },
      }}
    />,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Profile", exact: true }),
  );
  fireEvent.change(await screen.findByRole("textbox", { name: "Full name" }), {
    target: { value: "Saved once" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Save profile", exact: true }),
  );
  await screen.findByRole("alert");
  const committed = await repository.load();
  fireEvent.click(
    screen.getByRole("button", { name: "Retry save", exact: true }),
  );
  await screen.findByText("Saved in this browser");
  expect(await repository.load()).toEqual(committed);
});

it("reports an unreadable profile without replacing it or blocking the resume library", async () => {
  localStorage.setItem(profileStorageKey, "{broken");
  const repository = createBrowserProfileRepository(localStorage);
  render(<App profileRepository={repository} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Profile", exact: true }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("unreadable");
  expect(
    screen.queryByRole("textbox", { name: "Full name" }),
  ).not.toBeInTheDocument();
  expect(localStorage.getItem(profileStorageKey)).toBe("{broken");
  fireEvent.click(screen.getByRole("button", { name: "Back to my resumes" }));
  expect(
    await screen.findByRole("heading", { name: "My resumes" }),
  ).toBeVisible();
});

it("keeps nested role bullets independent, previews pasted lists, and supports undo", async () => {
  const repository = createBrowserProfileRepository(localStorage);
  render(<App profileRepository={repository} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Profile", exact: true }),
  );
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Add Work experience",
      exact: true,
    }),
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Company" }), {
    target: { value: "Example company" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Paste bullets", exact: true }),
  );
  fireEvent.change(screen.getByRole("textbox", { name: "List to add" }), {
    target: {
      value: "• Shared work\n- Shared work\n\n3. Another contribution",
    },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Add 3 bullets", exact: true }),
  );
  fireEvent.click(screen.getByRole("button", { name: /Remove bullet 2/ }));
  fireEvent.click(screen.getByRole("button", { name: "Undo", exact: true }));
  fireEvent.click(
    screen.getByRole("button", { name: "Add another role at this company" }),
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Role title" }), {
    target: { value: "Senior engineer" },
  });
  const role = screen.getByRole("group", { name: "Role 1 at Example company" });
  fireEvent.click(
    within(role).getByRole("button", { name: "Add bullet", exact: true }),
  );
  fireEvent.change(within(role).getByRole("textbox", { name: /Bullet 1/ }), {
    target: { value: "Role-specific work." },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Save profile", exact: true }),
  );
  await screen.findByText("Saved in this browser");
  const saved = (await repository.load())!.data.sections.experience.items[0];
  expect(saved.bullets).toEqual([
    "Shared work",
    "Shared work",
    "Another contribution",
  ]);
  expect(saved.roles[0]).toMatchObject({
    position: "Senior engineer",
    bullets: ["Role-specific work."],
  });
});

it("opens a collapsed invalid date for correction, preserves original dates, and saves partial entries", async () => {
  const repository = createBrowserProfileRepository(localStorage);
  render(<App profileRepository={repository} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Profile", exact: true }),
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Add Education", exact: true }),
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Start date" }), {
    target: { value: "2024-99" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "New education", exact: true }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Save profile", exact: true }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("Use a year");
  expect(
    await screen.findByRole("textbox", { name: "Start date" }),
  ).toHaveValue("2024-99");
  await vi.waitFor(() =>
    expect(screen.getByRole("textbox", { name: "Start date" })).toHaveFocus(),
  );
  fireEvent.click(
    screen.getByRole("checkbox", { name: "Use original date text" }),
  );
  fireEvent.change(
    screen.getByRole("textbox", { name: "Original date text" }),
    { target: { value: "Summer 2024" } },
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Save profile", exact: true }),
  );
  await screen.findByText("Saved in this browser");
  expect(
    (await repository.load())!.data.sections.education.items[0],
  ).toMatchObject({
    school: "",
    dates: { raw: "Summer 2024" },
    period: "Summer 2024",
  });
});

it("does not turn an IME Enter into a new bullet and omits blank bullet placeholders on save", async () => {
  const repository = createBrowserProfileRepository(localStorage);
  render(<App profileRepository={repository} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Profile", exact: true }),
  );
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Add Work experience",
      exact: true,
    }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Add bullet", exact: true }),
  );
  const first = screen.getByRole("textbox", { name: /Bullet 1/ });
  fireEvent.keyDown(first, { key: "Enter", isComposing: true });
  expect(screen.getAllByRole("textbox", { name: /Bullet \d/ })).toHaveLength(1);
  fireEvent.keyDown(first, { key: "Enter" });
  fireEvent.change(screen.getByRole("textbox", { name: /Bullet 2/ }), {
    target: { value: "  Kept wording & punctuation.  " },
  });
  const retainedId = screen.getByRole("textbox", { name: /Bullet 2/ }).id;
  fireEvent.click(
    screen.getByRole("button", { name: "Save profile", exact: true }),
  );
  await screen.findByText("Saved in this browser");
  expect(
    (await repository.load())!.data.sections.experience.items[0].bullets,
  ).toEqual(["Kept wording & punctuation."]);
  expect(screen.getByRole("textbox", { name: /Bullet 1/ }).id).toBe(retainedId);
});

it("round trips every career content type and optional field without rewriting untouched formatting or metadata", async () => {
  const repository = createBrowserProfileRepository(localStorage);
  const initial = createProfile();
  initial.data.metadata.notes = "<p>Private <em>notes</em>.</p>";
  initial.data.metadata.page.format = "a4";
  initial.data.summary.content =
    '<p>A <strong>careful</strong> introduction with <a href="https://example.com">a link</a>.</p>';
  await repository.save(initial, null);
  const view = render(<App profileRepository={repository} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Profile", exact: true }),
  );
  await screen.findByRole("textbox", { name: "Full name" });
  function fill(label: string, value: string) {
    fireEvent.change(
      screen.getByRole("textbox", { name: label, exact: true }),
      { target: { value } },
    );
  }
  function more() {
    for (const summary of document.querySelectorAll("summary"))
      if (summary.textContent?.startsWith("More details"))
        fireEvent.click(summary);
  }
  function rich(label: string) {
    const element = screen.getByRole("textbox", { name: label });
    element.innerHTML = "<p>Authored <em>details</em>.</p>";
    fireEvent.input(element);
  }
  function add(title: string) {
    fireEvent.click(
      screen.getByRole("button", { name: "Add section", exact: true }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Add " + title, exact: true }),
    );
  }
  fill("Full name", "Alex Example");
  fill("Headline", "Engineer");
  fill("Email", "alex@example.com");
  fill("Phone", "+1 555 0100");
  fill("Location", "Example City");
  more();
  fill("Main website URL", "https://example.com");
  fill("Main website label", "My work");
  fireEvent.click(screen.getByRole("button", { name: "Add contact field" }));
  fill("Contact text 1", "Available remotely");
  fill("Contact link 1", "https://example.com/contact");

  const cases = [
    {
      title: "Education",
      type: "education",
      fields: {
        Institution: "School",
        "Degree or qualification": "Degree",
        "Area of study": "Computing",
        "Grade or score": "Pass",
        Location: "Remote",
      },
      expected: {
        school: "School",
        degree: "Degree",
        area: "Computing",
        grade: "Pass",
        location: "Remote",
      },
      period: true,
      rich: "Additional details",
      link: true,
    },
    {
      title: "Projects",
      type: "projects",
      fields: { "Project name": "Toolkit" },
      expected: { name: "Toolkit" },
      period: true,
      rich: "Description and achievements",
      link: true,
    },
    {
      title: "Portfolio and links",
      type: "profiles",
      fields: { "Platform or link name": "GitHub", Username: "alex" },
      expected: { network: "GitHub", username: "alex" },
      link: true,
    },
    {
      title: "Skills",
      type: "skills",
      fields: { "Skill or group name": "Software", Proficiency: "Experienced" },
      expected: {
        name: "Software",
        proficiency: "Experienced",
        level: 4,
        keywords: ["TypeScript", "Rust"],
      },
      level: true,
      keywords: true,
    },
    {
      title: "Languages",
      type: "languages",
      fields: { Language: "English", Fluency: "Fluent" },
      expected: { language: "English", fluency: "Fluent", level: 4 },
      level: true,
    },
    {
      title: "Interests",
      type: "interests",
      fields: { Interest: "Making" },
      expected: { name: "Making", keywords: ["TypeScript", "Rust"] },
      keywords: true,
    },
    {
      title: "Awards",
      type: "awards",
      fields: {
        "Award title": "Recognition",
        "Awarding organization": "Community",
      },
      expected: { title: "Recognition", awarder: "Community" },
      date: true,
      rich: "Additional details",
      link: true,
    },
    {
      title: "Certifications",
      type: "certifications",
      fields: { "Certification title": "Credential", Issuer: "Institute" },
      expected: { title: "Credential", issuer: "Institute" },
      date: true,
      rich: "Additional details",
      link: true,
    },
    {
      title: "Publications",
      type: "publications",
      fields: { "Publication title": "Article", Publisher: "Journal" },
      expected: { title: "Article", publisher: "Journal" },
      date: true,
      rich: "Additional details",
      link: true,
    },
    {
      title: "Volunteer",
      type: "volunteer",
      fields: { Organization: "Community group", Location: "Local" },
      expected: { organization: "Community group", location: "Local" },
      period: true,
      rich: "Role and additional details",
      link: true,
    },
    {
      title: "References",
      type: "references",
      fields: {
        "Name or availability statement": "Available on request",
        Position: "Mentor",
        Phone: "555 0101",
      },
      expected: {
        name: "Available on request",
        position: "Mentor",
        phone: "555 0101",
      },
      rich: "Contact details and notes",
      link: true,
    },
  ];
  for (const row of cases) {
    add(row.title);
    more();
    for (const [label, value] of Object.entries(row.fields))
      fill(label, value!);
    if (row.period) {
      fill("Start date", "2022");
      fill("End date", "2024-06");
    }
    if (row.date) fill("Date", "2024-06");
    if (row.link) {
      fill("URL", "https://example.com/" + row.type);
      fill("Link label", "Learn more");
    }
    if (row.rich) rich(row.rich);
    if (row.level)
      fireEvent.change(
        screen.getByRole("combobox", { name: "Numeric level" }),
        { target: { value: "4" } },
      );
    if (row.keywords)
      for (const [index, word] of ["TypeScript", "Rust"].entries()) {
        fireEvent.click(screen.getByRole("button", { name: "Add keyword" }));
        fill("Keyword " + (index + 1), word);
      }
  }
  add("Work experience");
  fill("Company", "Studio");
  fill("Job title", "Engineer");
  fill("Start date", "2020");
  fireEvent.click(screen.getByRole("checkbox", { name: "Currently ongoing" }));
  more();
  fill("Location", "Remote");
  fill("URL", "https://example.com/studio");
  fill("Link label", "Studio site");
  fireEvent.click(
    screen.getByRole("button", { name: "Add bullet", exact: true }),
  );
  fireEvent.change(screen.getByRole("textbox", { name: /Bullet 1/ }), {
    target: { value: "Supported colleagues." },
  });
  fireEvent.click(screen.getByRole("button", { name: "Collapse section" }));
  expect(
    screen.queryByRole("textbox", { name: "Company" }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Expand section" }));
  expect(screen.getByRole("textbox", { name: "Company" })).toHaveValue(
    "Studio",
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Save profile", exact: true }),
  );
  await screen.findByText("Saved in this browser");
  const saved = (await repository.load())!;
  for (const row of cases) {
    const item =
      saved.data.sections[row.type as keyof typeof saved.data.sections]
        .items[0];
    expect(item).toMatchObject(row.expected);
    if (row.period)
      expect(item).toMatchObject({
        dates: { start: "2022", end: "2024-06", present: false },
      });
    if (row.date)
      expect(item).toMatchObject({
        dates: { start: "2024-06" },
        date: "Jun 2024",
      });
    if (row.link)
      expect(item).toMatchObject({
        website: {
          url: "https://example.com/" + row.type,
          label: "Learn more",
        },
      });
    if (row.rich)
      expect(item).toMatchObject({
        description: "<p>Authored <em>details</em>.</p>",
      });
  }
  expect(saved.data.basics).toMatchObject({
    name: "Alex Example",
    headline: "Engineer",
    email: "alex@example.com",
    phone: "+1 555 0100",
    location: "Example City",
    website: { url: "https://example.com", label: "My work" },
    customFields: [
      { text: "Available remotely", link: "https://example.com/contact" },
    ],
  });
  expect(saved.data.sections.experience.items[0]).toMatchObject({
    company: "Studio",
    position: "Engineer",
    location: "Remote",
    dates: { start: "2020", present: true },
    website: { url: "https://example.com/studio", label: "Studio site" },
    bullets: ["Supported colleagues."],
  });
  expect(saved.data.summary).toEqual(initial.data.summary);
  expect(saved.data.metadata).toEqual(initial.data.metadata);
  view.unmount();
  render(
    <App profileRepository={createBrowserProfileRepository(localStorage)} />,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Profile", exact: true }),
  );
  expect(await screen.findByRole("textbox", { name: "Full name" })).toHaveValue(
    "Alex Example",
  );
  expect(await repository.load()).toEqual(saved);
}, 30000);

it("adds independent experiences and ordered bullets, retaining partial entries and optional sections after reopening", async () => {
  const repository = createBrowserProfileRepository(localStorage);
  render(<App profileRepository={repository} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Profile", exact: true }),
  );
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Add Work experience",
      exact: true,
    }),
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Company" }), {
    target: { value: "Example Studio" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "Job title" }), {
    target: { value: "Engineer" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Add bullet", exact: true }),
  );
  const first = screen.getByRole("textbox", { name: /Bullet 1/ });
  expect(first).toHaveFocus();
  fireEvent.change(first, { target: { value: "Built a useful tool." } });
  fireEvent.keyDown(first, { key: "Enter" });
  fireEvent.change(screen.getByRole("textbox", { name: /Bullet 2/ }), {
    target: { value: "Documented the workflow." },
  });
  fireEvent.click(screen.getByRole("button", { name: /Move bullet 2 .*up/ }));
  fireEvent.click(
    screen.getByRole("button", { name: "Add experience", exact: true }),
  );
  const entries = screen.getAllByRole("group", { name: /Experience entry/ });
  fireEvent.change(
    within(entries[1]).getByRole("textbox", { name: "Company" }),
    { target: { value: "Next chapter" } },
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Save profile", exact: true }),
  );
  await screen.findByText("Saved in this browser");
  const saved = await createBrowserProfileRepository(localStorage).load();
  expect(
    saved!.data.sections.experience.items.map((entry) => entry.company),
  ).toEqual(["Example Studio", "Next chapter"]);
  expect(saved!.data.sections.experience.items[0].bullets).toEqual([
    "Documented the workflow.",
    "Built a useful tool.",
  ]);
  expect(saved!.data.sections.experience.items[1].bullets).toEqual([]);
  expect(saved!.sectionOrder).toEqual(["experience"]);
});

it("builds education, projects, portfolio links and custom sections through the same workspace", async () => {
  const repository = createBrowserProfileRepository(localStorage);
  render(<App profileRepository={repository} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Profile", exact: true }),
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Add Education", exact: true }),
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Institution" }), {
    target: { value: "Example College" },
  });
  fireEvent.change(
    screen.getByRole("textbox", { name: "Degree or qualification" }),
    { target: { value: "Certificate" } },
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Add section", exact: true }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Add Projects", exact: true }),
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Project name" }), {
    target: { value: "Community toolkit" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Add section", exact: true }),
  );
  fireEvent.click(
    screen.getByRole("button", {
      name: "Add Portfolio and links",
      exact: true,
    }),
  );
  fireEvent.change(
    screen.getByRole("textbox", { name: "Platform or link name" }),
    { target: { value: "Portfolio" } },
  );
  fireEvent.change(screen.getByRole("textbox", { name: "URL" }), {
    target: { value: "https://example.com" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Add section", exact: true }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Custom section", exact: true }),
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Section name" }), {
    target: { value: "Open source" },
  });
  fireEvent.change(screen.getByRole("combobox", { name: "Section type" }), {
    target: { value: "projects" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Create section", exact: true }),
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Project name" }), {
    target: { value: "Shared utilities" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Save profile", exact: true }),
  );
  await screen.findByText("Saved in this browser");
  const saved = await createBrowserProfileRepository(localStorage).load();
  expect(saved!.data.sections.education.items[0]).toMatchObject({
    school: "Example College",
    degree: "Certificate",
  });
  expect(saved!.data.sections.projects.items[0].name).toBe("Community toolkit");
  expect(saved!.data.sections.profiles.items[0].website.url).toBe(
    "https://example.com",
  );
  expect(saved!.data.customSections[0]).toMatchObject({
    title: "Open source",
    type: "projects",
    items: [{ name: "Shared utilities" }],
  });
});
