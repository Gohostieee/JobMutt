import type { ResumeRecord } from "../repository";
import type { PageMap } from "@reactive-resume/pdf/page-map";
import { presentationSchema } from "../presentation";

export type RenderRequest = Pick<ResumeRecord, "data" | "name" | "createdAt" | "updatedAt" | "presentation">;
export async function renderResume(request: RenderRequest, signal?: AbortSignal) {
  if (request.presentation !== undefined) {
    presentationSchema.parse(request.presentation);
    const { renderPdfkit } = await import("./pdfkit");
    return renderPdfkit(request, signal);
  }
  const { createResumePdfBlob } = await import("@reactive-resume/pdf/browser");
  let pageMap: PageMap = { pages: [], nodes: [] };
  const file = await createResumePdfBlob({ data: request.data, onPageMap: (map) => { pageMap = map; } });
  signal?.throwIfAborted();
  return { file, pageMap };
}
