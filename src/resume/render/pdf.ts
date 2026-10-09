import type { ResumeData } from "@reactive-resume/schema/resume/data";
import type { PageMap } from "@reactive-resume/pdf/page-map";
export type ResumePdf = { file: Blob; pageMap: PageMap };
export function createResumePdf(
  data: ResumeData,
  signal: AbortSignal,
): Promise<ResumePdf> {
  return new Promise((resolve, reject) => {
    let worker: Worker;
    const abort = () => {
      worker?.terminate();
      reject(new DOMException("Resume viewing was cancelled.", "AbortError"));
    };
    if (signal.aborted) {
      abort();
      return;
    }
    const dispose = () => {
      signal.removeEventListener("abort", abort);
      worker?.terminate();
    };
    const fallback = () => {
      dispose();
      import("@reactive-resume/pdf/browser")
        .then(async ({ createResumePdfBlob }) => {
          let pageMap: PageMap = { pages: [], nodes: [] };
          const file = await createResumePdfBlob({ data, onPageMap: (map) => { pageMap = map; } });
          return { file, pageMap };
        })
        .then((result) => {
          if (signal.aborted)
            reject(
              new DOMException("Resume viewing was cancelled.", "AbortError"),
            );
          else resolve(result);
        }, reject);
    };
    try {
      worker = new Worker(new URL("./pdf.worker.ts", import.meta.url), {
        type: "module",
        name: "jobmutt-resume-pdf",
      });
    } catch {
      fallback();
      return;
    }
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({
      data: result,
    }: MessageEvent<{ file?: Blob; pageMap?: PageMap; error?: string }>) => {
      dispose();
      if (result.file) resolve({ file: result.file, pageMap: result.pageMap ?? { pages: [], nodes: [] } });
      else
        reject(new Error(result.error ?? "The resume could not be rendered."));
    };
    worker.onerror = fallback;
    try {
      worker.postMessage(data);
    } catch (error) {
      dispose();
      reject(error);
    }
  });
}
