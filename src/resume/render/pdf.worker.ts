import { renderResume, type RenderRequest } from "./renderer";
self.onmessage = async ({ data }: MessageEvent<RenderRequest>) => {
  try {
    const { file, pageMap } = await renderResume(data);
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
