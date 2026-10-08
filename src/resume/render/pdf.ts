import type { ResumeData } from "@reactive-resume/schema/resume/data";
export function createResumePdf(
  data: ResumeData,
  signal: AbortSignal,
): Promise<Blob> {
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
        .then(({ createResumePdfBlob }) => createResumePdfBlob({ data }))
        .then((file) => {
          if (signal.aborted)
            reject(
              new DOMException("Resume viewing was cancelled.", "AbortError"),
            );
          else resolve(file);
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
    }: MessageEvent<{ file?: Blob; error?: string }>) => {
      dispose();
      if (result.file) resolve(result.file);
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
