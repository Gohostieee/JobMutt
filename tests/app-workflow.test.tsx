import { beforeEach, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import App from "../src/App";
import {
  createBrowserRepository,
  createSampleResume,
} from "../src/resume/repository";

beforeEach(() => localStorage.clear());

it("opens on the resume library without creating a document on first launch", async () => {
  render(<App repository={createBrowserRepository(localStorage)} />);
  expect(
    await screen.findByRole("heading", { name: "My resumes" }),
  ).toBeVisible();
  expect(
    await screen.findByText("Your next chapter starts here."),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "New resume" })).toBeEnabled();
  expect((await createBrowserRepository(localStorage).list()).resumes).toEqual(
    [],
  );
});

it("shows a storage failure distinctly from empty and retries the library read", async () => {
  let blocked = true;
  const storage = new Proxy(localStorage, {
    get(target, key) {
      if (key === "length" && blocked)
        throw new Error("The storage folder is unavailable.");
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  render(<App repository={createBrowserRepository(storage)} />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The storage folder is unavailable.",
  );
  expect(
    screen.queryByText("Your next chapter starts here."),
  ).not.toBeInTheDocument();
  blocked = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(
    await screen.findByText("Your next chapter starts here."),
  ).toBeVisible();
});

it("reports a failed save and leaves the existing library intact", async () => {
  const repository = createBrowserRepository(localStorage);
  const existing = await repository.create(createSampleResume(0));
  const storage = new Proxy(localStorage, {
    get(target, key) {
      if (key === "setItem")
        return () => {
          throw new Error("Storage is full.");
        };
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  render(<App repository={createBrowserRepository(storage)} />);
  expect(
    await screen.findByRole("button", { name: `Open ${existing.name}` }),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "New resume" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Storage is full.",
  );
  expect(screen.getByRole("button", { name: "Retry creation" })).toBeEnabled();
  expect((await repository.list()).resumes.map(({ id }) => id)).toEqual([
    existing.id,
  ]);
});

it("announces skipped records while keeping good resumes available", async () => {
  const repository = createBrowserRepository(localStorage);
  const existing = await repository.create(createSampleResume(0));
  localStorage.setItem(
    "jobmutt.preview.resumes.v1." + crypto.randomUUID(),
    "{bad",
  );
  render(<App repository={repository} />);
  expect(
    await screen.findByRole("button", { name: `Open ${existing.name}` }),
  ).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent(
    "1 resume could not be loaded.",
  );
});

it("recovers when a listed document disappears before opening", async () => {
  const repository = createBrowserRepository(localStorage);
  const existing = await repository.create(createSampleResume(0));
  render(<App repository={repository} />);
  const entry = await screen.findByRole("button", {
    name: `Open ${existing.name}`,
  });
  localStorage.removeItem("jobmutt.preview.resumes.v1." + existing.id);
  fireEvent.click(entry);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "no longer available",
  );
  fireEvent.click(screen.getByRole("button", { name: "My resumes" }));
  expect(
    await screen.findByText("Your next chapter starts here."),
  ).toBeVisible();
});
