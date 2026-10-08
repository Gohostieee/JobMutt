import { createResumePdfBlob } from "@reactive-resume/pdf/browser";
import type { ResumeData } from "@reactive-resume/schema/resume/data";
self.onmessage = async ({ data }: MessageEvent<ResumeData>) => {
  try {
    self.postMessage({ file: await createResumePdfBlob({ data }) });
  } catch (error) {
    self.postMessage({
      error:
        error instanceof Error
          ? error.message
          : "The resume could not be rendered.",
    });
  }
};
