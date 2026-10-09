import { createResumePdfBlob } from "@reactive-resume/pdf/browser";
import type { ResumeData } from "@reactive-resume/schema/resume/data";
import type { PageMap } from "@reactive-resume/pdf/page-map";
self.onmessage = async ({ data }: MessageEvent<ResumeData>) => {
  try {
    let pageMap: PageMap = { pages: [], nodes: [] };
    const file = await createResumePdfBlob({ data, onPageMap: (map) => { pageMap = map; } });
    self.postMessage({ file, pageMap });
  } catch (error) {
    self.postMessage({
      error:
        error instanceof Error
          ? error.message
          : "The resume could not be rendered.",
    });
  }
};
