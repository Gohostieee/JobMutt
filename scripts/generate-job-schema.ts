import { writeFileSync } from "node:fs";
import { z } from "zod";
import { extractionSchema, importStatusSchema } from "../src/jobs/model";
writeFileSync(
  new URL("../src-tauri/src/job-extraction-schema.json", import.meta.url),
  JSON.stringify(z.toJSONSchema(extractionSchema)) + "\n",
);
writeFileSync(
  new URL("../src-tauri/src/job-statuses.json", import.meta.url),
  JSON.stringify(importStatusSchema.options) + "\n",
);
