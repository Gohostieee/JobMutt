import { z } from "zod";

export const presentationSchema = z.strictObject({
  renderer: z.literal("pdfkit"),
  template: z.enum(["single-column", "classic-serif"]),
  version: z.literal(1),
});
export type ResumePresentation = z.infer<typeof presentationSchema>;
export const singleColumnPresentation: ResumePresentation = {
  renderer: "pdfkit", template: "single-column", version: 1,
};
export const defaultPresentation: ResumePresentation = {
  renderer: "pdfkit", template: "classic-serif", version: 1,
};
