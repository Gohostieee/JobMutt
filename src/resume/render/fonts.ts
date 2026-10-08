import type { FontWeight } from "../../../vendor/reactive-resume/fonts";
import manifest from "./font-manifest.json";

export * from "../../../vendor/reactive-resume/fonts";

/** Local font resolution keeps the first native/offline render independent of network caches. */
export function getWebFontSource(
  family: string,
  weight: FontWeight = "400",
  italic = false,
) {
  const files = (manifest as Record<string, Record<string, string>>)[family];
  if (!files)
    throw new Error(
      `The saved font "${family}" is not bundled with JobMutt. Your resume is still saved.`,
    );
  return (
    files[`${weight}${italic ? "italic" : ""}`] ??
    files[weight] ??
    files["400"] ??
    null
  );
}
