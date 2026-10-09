import type { ResumeData } from "./data";
import z from "zod";
import { resumeDataSchema } from "./data";
import { createResumeDataJsonSchema } from "./json-schema";
import { experienceEntries } from "./bullets";

const publishedInputSchema = z.fromJSONSchema(createResumeDataJsonSchema());

/** Validate submitted values before tolerant read-time fallbacks can replace them. */
export const writableResumeDataSchema = z.transform<z.input<typeof resumeDataSchema>, ResumeData>((input, ctx) => {
	if (experienceEntries(input).some((entry) => "description" in entry)) {
		ctx.addIssue({ code: "custom", message: "Position bodies must use bullets, not a free-form description." });
		return z.NEVER;
	}
	// Keep canonical diagnostics and migrations, including historical stylesheet metadata.
	const canonical = resumeDataSchema.safeParse(input);
	if (!canonical.success) {
		for (const issue of canonical.error.issues) ctx.addIssue({ ...issue });
		return z.NEVER;
	}

	// The stylesheet parser already validates strictly and removes the historical `applied` field.
	// Preserve that migration without normalizing any submitted values with catch fallbacks.
	const submitted = publishedInputSchema.safeParse({
		...input,
		metadata: {
			...input.metadata,
			// JSON Schema cannot represent the fallback on this transformed historical field.
			styleRules: input.metadata.styleRules === undefined ? [] : input.metadata.styleRules,
			stylesheet: canonical.data.metadata.stylesheet,
		},
	});
	if (!submitted.success) {
		for (const issue of submitted.error.issues) ctx.addIssue({ ...issue });
		return z.NEVER;
	}

	// Use the canonical result so JSON Schema conversion cannot strip compatible extra data.
	return canonical.data;
});

export const parseResumeDataForWrite = (data: unknown): ResumeData => writableResumeDataSchema.parse(data);
