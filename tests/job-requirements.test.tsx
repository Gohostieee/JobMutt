import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { JobOverview } from "@/jobs/JobOverview";
import { JobRequirements } from "@/jobs/JobRequirements";
import { extractionSchema, jobDetailsSchema, type JobDetails, type RequirementAnalysis } from "@/jobs/model";
import { createSimulatedImportService } from "@/jobs/service";

const analysis: RequirementAnalysis = {
  version: 1,
  items: [
    { id: "r1", category: "required", text: "Proficiency in Go, Java/Kotlin or another modern language.", sourceBlockIds: ["b2"], evidence: [{ sourceId: "source", quote: "Go, Java/Kotlin or another modern language" }] },
    { id: "r2", category: "preferred", text: "Experience managing cloud infrastructure.", sourceBlockIds: ["b3"], evidence: [{ sourceId: "source", quote: "Special Sauce: AWS experience" }] },
    { id: "r3", category: "technology", text: "Backstage developer portal", sourceBlockIds: ["b4"], evidence: [{ sourceId: "source", quote: "Our tech stack: Backstage" }] },
    { id: "r4", category: "condition", text: "Complete assessments independently unless authorized otherwise.", sourceBlockIds: ["b5"], evidence: [{ sourceId: "source", quote: "No live AI during assessments, unless authorized." }] },
  ],
  coverage: [
    { blockId: "b1", disposition: "context", reason: "Role identity" },
    ...["b2", "b3", "b4", "b5"].map((blockId) => ({ blockId, disposition: "extracted" as const, reason: null })),
  ],
};
const legacy: JobDetails = {
  title: { value: "Release Engineer", kind: "stated", evidence: [] },
  company: { value: "Example Studio", kind: "stated", evidence: [] },
  overview: { value: "Improve delivery.", kind: "summary", evidence: [] },
  facts: [{ category: "required", label: "Experience", value: "Five years", kind: "stated", evidence: [] }],
  compensation: [], postedDate: null, availability: "unknown", warnings: [],
};

it("keeps alternatives together, separates preferences/tools and filters/searches source wording", () => {
  render(<JobRequirements analysis={analysis} />);
  const required = screen.getByRole("region", { name: "Required qualifications 1" });
  expect(within(required).getByText(/Proficiency in Go, Java\/Kotlin or another/)).toBeVisible();
  expect(within(required).queryByText("Backstage developer portal")).toBeNull();
  fireEvent.change(screen.getByLabelText("Show"), { target: { value: "technology" } });
  expect(screen.getByText("Showing 1 of 4 points")).toBeVisible();
  expect(screen.getByText("Backstage developer portal")).toBeVisible();
  expect(screen.queryByText(/Proficiency in Go/)).toBeNull();
  fireEvent.change(screen.getByLabelText("Show"), { target: { value: "all" } });
  fireEvent.change(screen.getByLabelText("Find a point"), { target: { value: "AWS" } });
  expect(screen.getByText("Experience managing cloud infrastructure.")).toBeVisible();
  expect(screen.getByText("Showing 1 of 4 points")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Find a point"), { target: { value: "No matches here" } });
  expect(screen.getByText(/No points match/)).toBeVisible();
});

it("opens original wording and exposes context accounting without promising semantic completeness", () => {
  render(<JobRequirements analysis={analysis} />);
  const point = screen.getByText("Backstage developer portal").closest("details")!;
  fireEvent.click(within(point).getByText("Backstage developer portal"));
  expect(point.open).toBe(true);
  expect(within(point).getByText("Our tech stack: Backstage")).toBeVisible();
  fireEvent.click(screen.getByText(/Source review · 5/));
  expect(screen.getByText(/not guarantee/)).toBeVisible();
  expect(screen.getByText("Role identity")).toBeVisible();
});

it("retains old saved facts while requiring a breakdown for new provider output", () => {
  expect(jobDetailsSchema.safeParse(legacy).success).toBe(true);
  expect(extractionSchema.safeParse(legacy).success).toBe(false);
  render(<JobOverview details={legacy} url="https://example.com/job" />);
  expect(screen.getByText(/This older import contains grouped facts/)).toBeVisible();
  expect(screen.getByText("Five years")).toBeVisible();
});

it("does not duplicate legacy requirement sections when the new breakdown exists", () => {
  render(<JobOverview details={{ ...legacy, requirementAnalysis: analysis }} url="https://example.com/job" />);
  expect(screen.queryByText("Five years")).toBeNull();
  expect(screen.getAllByRole("heading", { name: "Required qualifications 1" })).toHaveLength(1);
});

it("shows the agent's source review without requiring whole-page passage accounting", () => {
  const agentAnalysis: RequirementAnalysis = {
    version: 2,
    items: analysis.items.map(({ sourceBlockIds: _blocks, ...item }) => item),
    review: { sourceIds: ["source"], notes: ["The employer's description was reviewed; neighboring jobs were excluded."] },
  };
  expect(extractionSchema.safeParse({ ...legacy, requirementAnalysis: agentAnalysis }).success).toBe(true);
  render(<JobRequirements analysis={agentAnalysis} />);
  fireEvent.click(screen.getByText(/1 saved sources reviewed/));
  expect(screen.getByText(/neighboring jobs were excluded/)).toBeVisible();
  expect(screen.queryByText(/passages accounted for/)).toBeNull();
});

it("shows an honest empty state and persists breakdowns across service recreation", async () => {
  render(<JobRequirements analysis={{ ...analysis, items: [], coverage: [{ blockId: "b1", disposition: "context", reason: "Identity only" }] }} />);
  expect(screen.getByText(/No candidate expectations were identified/)).toBeVisible();
  localStorage.clear();
  const agentAnalysis: RequirementAnalysis = {
    version: 2,
    items: analysis.items.map(({sourceBlockIds: _blocks, ...item}) => item),
    review: { sourceIds: ["source"], notes: ["Reviewed the full selected job description."] },
  };
  const service = createSimulatedImportService(localStorage, async () => ({ ...legacy, requirementAnalysis: agentAnalysis }));
  const run = await service.submit({ id: "requirements-test", url: "https://example.com/job", model: "simulation", effort: "medium" });
  // Drain the explicit fixture promise, then reopen through the storage boundary.
  await Promise.resolve();
  expect((await createSimulatedImportService(localStorage).snapshot()).jobs[0].details.requirementAnalysis).toEqual(agentAnalysis);
  expect((await service.read(run.id)).status).toBe("succeeded");
});
