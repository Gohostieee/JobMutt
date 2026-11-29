import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import App from "@/App";
import {
  createBrowserRepository,
  createSampleResume,
} from "@/resume/repository";
import { createResumePdfBlob } from "@reactive-resume/pdf/browser";
import type { ResumeData } from "@reactive-resume/schema/resume/data";

// Controlled failures of external PDF dependencies at the approved App workflow boundary.
// Real schema, repository, template conversion, font assets, and rendering guard run here.
const faults = vi.hoisted(() => ({ initialization: false, layout: false }));
vi.mock("@formepdf/core/worker", () => ({
  init: async () => {},
  renderSerializedDocWithLayout: async () => ({
    pdf: new TextEncoder().encode("%PDF-external-engine-fixture"),
    layout: { pages: [] },
    warnings: faults.layout
      ? [
          "render defect: the engine couldn't place a box; a page may be laid out wrong",
        ]
      : [],
  }),
}));
vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  AnnotationMode: { ENABLE: 1 },
  GlobalWorkerOptions: {},
  getDocument: () => ({
    promise: Promise.resolve({ numPages: 1 }),
    destroy: async () => {},
  }),
}));
vi.mock("pdfjs-dist/legacy/web/pdf_viewer.mjs", () => {
  class EventBus {
    listeners = new Map<string, ((event: unknown) => void)[]>();
    on(name: string, listener: (event: unknown) => void) {
      this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
    }
    dispatch(name: string, event: unknown) {
      this.listeners.get(name)?.forEach((listener) => listener(event));
    }
  }
  return {
    EventBus,
    PDFLinkService: class {
      setViewer() {}
      setDocument() {}
    },
    PDFViewer: class {
      pagesPromise: Promise<void> | null = null;
      currentScale = 1;
      currentScaleValue = "page-width";
      constructor(private options: { eventBus: EventBus }) {}
      setDocument(document: unknown) {
        if (!document) {
          this.pagesPromise = null;
          return;
        }
        this.pagesPromise = faults.initialization
          ? Promise.reject(new Error("The first PDF page could not be loaded."))
          : Promise.resolve();
        queueMicrotask(() => {
          if (!faults.initialization) {
            this.options.eventBus.dispatch("pagesinit", {});
            this.options.eventBus.dispatch("pagerendered", {});
          }
        });
      }
    },
  };
});

beforeEach(() => {
  localStorage.clear();
  faults.initialization = false;
  faults.layout = false;
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const source =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const url = new URL(source, "http://localhost");
    if (!url.pathname.startsWith("/fonts/"))
      throw new Error("Unexpected external asset: " + source);
    const bytes = await readFile(
      new URL("../public" + url.pathname, import.meta.url),
    );
    return new Response(bytes);
  });
  vi.stubGlobal(
    "Worker",
    class {
      onmessage: ((event: MessageEvent) => void) | null = null;
      terminate() {
        this.onmessage = null;
      }
      postMessage({ data }: { data: ResumeData }) {
        void createResumePdfBlob({ data }).then(
          (file) =>
            this.onmessage?.(new MessageEvent("message", { data: { file } })),
          (error) =>
            this.onmessage?.(
              new MessageEvent("message", { data: { error: error.message } }),
            ),
        );
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

it("reports page initialization failure, preserves the saved document, and retries", async () => {
  const repository = createBrowserRepository(localStorage);
  const saved = await repository.create(createSampleResume(0));
  faults.initialization = true;
  render(<App repository={repository} />);
  fireEvent.click(
    await screen.findByRole("button", { name: `Open ${saved.name}` }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The first PDF page could not be loaded.",
  );
  expect(await repository.open(saved.id)).toEqual(saved);
  faults.initialization = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Zoom in" })).toBeEnabled(),
  );
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("rejects an external engine's unresolved layout defect and recovers without altering storage", async () => {
  const repository = createBrowserRepository(localStorage);
  const saved = await repository.create(createSampleResume(0));
  faults.layout = true;
  render(<App repository={repository} />);
  fireEvent.click(
    await screen.findByRole("button", { name: `Open ${saved.name}` }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "could not be laid out completely",
  );
  expect(await repository.open(saved.id)).toEqual(saved);
  faults.layout = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Zoom in" })).toBeEnabled(),
  );
});
