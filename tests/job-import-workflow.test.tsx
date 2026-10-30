import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { expect, it } from "vitest";
import JobsApp from "@/jobs/JobsApp";
import { createSimulatedImportService } from "@/jobs/service";

it("keeps an accepted import and its real activity while navigating and reopens the saved job", async () => {
  localStorage.clear();
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const service = createSimulatedImportService(
    localStorage,
    async (_request, report) => {
      report({
        id: "summary-1",
        kind: "reasoning",
        title: "Reasoning summary",
        text: "The source states an annual base salary.",
        status: "running",
      });
      report({
        id: "summary-format",
        kind: "reasoning",
        title: "Reasoning summary",
        text: "**Source check**\n\nNo remote images. ![tracking](https://tracker.invalid/pixel.png)\n\n<script>untrusted()</script>",
        status: "completed",
      });
      await pending;
      return {
        title: { value: "Product Designer", evidence: [], kind: "stated" },
        company: { value: "Example Studio", evidence: [], kind: "stated" },
        overview: {
          value: "Design accessible tools.",
          evidence: [],
          kind: "summary",
        },
        facts: [],
        compensation: [],
        postedDate: null,
        availability: "unknown",
        warnings: [],
        requirementAnalysis: {
          version: 2,
          items: [{ id: "r1", category: "responsibility", text: "Design accessible tools.", evidence: [{ sourceId: "fixture", quote: "Design accessible tools." }] }],
          review: { sourceIds: ["fixture"], notes: [] },
        },
      };
    },
  );
  render(<JobsApp importService={service} />);
  expect(await screen.findByRole("heading", { name: "My jobs" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Import job" }));
  fireEvent.change(screen.getByLabelText("Job posting URL"), {
    target: { value: "https://example.com/jobs/designer" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Start import" }));
  expect(
    await screen.findByText("The source states an annual base salary."),
  ).toBeVisible();
  expect(screen.getByText("Source check").tagName).toBe("STRONG");
  expect(
    screen.queryByRole("img", { name: "tracking" }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Profile" }));
  expect(await screen.findByRole("heading", { name: "Profile" })).toBeVisible();
  await act(async () => {
    finish();
    await pending;
  });
  expect(
    await screen.findByRole("button", { name: "Job saved: Product Designer" }),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "My jobs" }));
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Open Product Designer at Example Studio",
    }),
  );
  expect(
    await screen.findByRole("heading", { name: "Product Designer" }),
  ).toBeVisible();
  expect(screen.getByText("Design accessible tools.", { selector: ".job-fact-section p" })).toBeVisible();
  await waitFor(async () =>
    expect((await service.snapshot()).jobs).toHaveLength(1),
  );
  const restored = createSimulatedImportService(localStorage);
  expect((await restored.snapshot()).jobs[0].details.title.value).toBe(
    "Product Designer",
  );
});

it("protects an unsaved Profile when the new navigation is used", async () => {
  localStorage.clear();
  render(
    <JobsApp importService={createSimulatedImportService(localStorage)} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Profile" }));
  const name = await screen.findByLabelText("Full name");
  fireEvent.change(name, { target: { value: "Example Person" } });
  fireEvent.click(screen.getByRole("button", { name: "My jobs" }));
  expect(
    await screen.findByRole("button", { name: "Keep editing" }),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
  expect(screen.getByLabelText("Full name")).toHaveValue("Example Person");
});
