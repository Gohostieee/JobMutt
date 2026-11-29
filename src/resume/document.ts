import { getDocument, GlobalWorkerOptions } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PageMap } from "@reactive-resume/pdf/page-map";
import type { ResumeRecord } from "./repository";
import { resumeBlocks, type Block } from "./render/content";
import type { ResumePdf } from "./render/pdf";

GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();

export type DocumentIssue = { code: string; message: string; page?: number };
export type DocumentReport = {
  passed: boolean;
  pageCount: number;
  pages: { number: number; width: number; height: number; text: string }[];
  errors: DocumentIssue[];
  warnings: DocumentIssue[];
  reviewRequired: string[];
};

const compact = (text: string) => text.normalize("NFKC").replace(/[\s\u00ad]/gu, "");
function blockTexts(blocks: Block[]): string[] {
  return blocks.flatMap((block) => block.kind === "text" ? [block.runs.map((run) => run.text).join("")]
    : block.kind === "list" ? block.items.flatMap(blockTexts)
    : block.kind === "group" ? block.items.flatMap(blockTexts) : []);
}

export function checkPageBounds(map: PageMap): DocumentIssue[] {
  return map.nodes.flatMap((node) => {
    const page = map.pages[node.page];
    return !page || ![node.x, node.y, node.width, node.height].every(Number.isFinite) || node.width < 0 || node.height < 0
      || node.x < -.75 || node.y < -.75 || node.x + node.width > page.width + .75 || node.y + node.height > page.height + .75
      ? [{ code: "page-overflow", page: node.page + 1, message: `Content extends outside page ${node.page + 1}: ${node.key}.` }] : [];
  });
}

export async function inspectResumeDocument(record: ResumeRecord, rendered: ResumePdf, preview: boolean, signal: AbortSignal) {
  signal.throwIfAborted();
  const pdf = new Uint8Array(await rendered.file.arrayBuffer());
  const task = getDocument({ data: pdf.slice() });
  const abort = () => { void task.destroy(); };
  signal.addEventListener("abort", abort, { once: true });
  try {
    const document = await task.promise;
    const report: DocumentReport = {
      passed: true, pageCount: document.numPages, pages: [], errors: checkPageBounds(rendered.pageMap), warnings: [],
      reviewRequired: ["Verify every career claim against the source profile or user-supplied evidence.", "Inspect every page image for spacing, alignment, overlap, and page breaks."],
    };
    const previews: number[][] = [];
    if (rendered.pageMap.pages.length !== document.numPages || !rendered.pageMap.nodes.length) {
      report.warnings.push({ code: "incomplete-page-map", message: "The template did not provide a complete content map. Check page bounds during visual review." });
    }
    for (let index = 1; index <= document.numPages; index++) {
      signal.throwIfAborted();
      const page = await document.getPage(index);
      const viewport = page.getViewport({ scale: 1 });
      const text = (await page.getTextContent()).items.flatMap((item) => "str" in item ? [item.str] : []).join(" ");
      report.pages.push({ number: index, width: viewport.width, height: viewport.height, text });
      if (!text.trim()) report.errors.push({ code: "blank-page", page: index, message: `Page ${index} has no extractable text.` });
      if (preview) {
        const imageViewport = page.getViewport({ scale: 1.5 });
        const canvas = window.document.createElement("canvas");
        canvas.width = Math.ceil(imageViewport.width); canvas.height = Math.ceil(imageViewport.height);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("The app could not create a page preview canvas.");
        const rendering = page.render({ canvas, canvasContext: context, viewport: imageViewport, background: "white" });
        const cancel = () => rendering.cancel();
        signal.addEventListener("abort", cancel, { once: true });
        try { await rendering.promise; } finally { signal.removeEventListener("abort", cancel); }
        const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("The page preview could not be encoded.")), "image/png"));
        previews.push(Array.from(new Uint8Array(await blob.arrayBuffer())));
        canvas.width = 0; canvas.height = 0;
      }
      page.cleanup();
    }
    if (record.presentation?.renderer === "pdfkit") {
      let available = compact(report.pages.map((page) => page.text).join(" "));
      for (const text of blockTexts(resumeBlocks(record.data, record.presentation.template === "classic-serif"))) {
        const expected = compact(text);
        if (!expected) continue;
        const start = available.indexOf(expected);
        if (start < 0) report.errors.push({ code: "missing-text", message: `Saved visible content was not recovered from the PDF: ${text.slice(0, 180)}` });
        else available = available.slice(0, start) + available.slice(start + expected.length);
      }
    } else report.warnings.push({ code: "legacy-template", message: "This legacy template was checked for page bounds and extractable text. Compare its visible content with the saved resume during visual review." });
    if (!record.data.basics.name.trim()) report.warnings.push({ code: "missing-name", message: "The resume has no candidate name." });
    if (!record.data.basics.email.trim() && !record.data.basics.phone.trim()) report.warnings.push({ code: "missing-contact", message: "The resume has neither an email address nor a phone number." });
    report.passed = report.errors.length === 0;
    signal.throwIfAborted();
    return { pdf: Array.from(pdf), report, previews };
  } finally {
    signal.removeEventListener("abort", abort);
    await task.destroy();
  }
}
