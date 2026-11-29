import { writeFileSync } from "node:fs";
import { createResumeDataJsonSchema } from "../vendor/reactive-resume/schema/resume/json-schema";
import { defaultResumeData } from "../vendor/reactive-resume/schema/resume/default";

const schema = createResumeDataJsonSchema() as any;
const sections = schema.properties.sections.properties;
const content = {
  type: "object",
  properties: {
    basics: schema.properties.basics,
    summary: { type: "string" },
    sections: {
      type: "object",
      properties: Object.fromEntries(
        Object.entries(sections).map(([key, value]: [string, any]) => [
          key,
          value.properties.items,
        ]),
      ),
      required: Object.keys(sections),
      additionalProperties: false,
    },
    customSections: schema.properties.customSections,
    warnings: {
      type: "array",
      items: { type: "string", maxLength: 1000 },
      maxItems: 30,
    },
  },
  required: ["basics", "summary", "sections", "customSections", "warnings"],
  additionalProperties: false,
};
writeFileSync(
  new URL("../src-tauri/src/profile-import-schema.json", import.meta.url),
  JSON.stringify(content) + "\n",
);
writeFileSync(
  new URL("../src-tauri/src/profile-default-data.json", import.meta.url),
  JSON.stringify(defaultResumeData) + "\n",
);

// Structured outputs require closed objects and every property to be required.
// Optional values become nullable on the wire and are omitted again at the native boundary.
function strictOutput(value: any): any {
  if (Array.isArray(value)) return value.map(strictOutput);
  if (!value || typeof value !== "object") return value;
  const result: any = Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !["default", "$schema"].includes(key))
      .map(([key, child]) => [
        key === "oneOf" ? "anyOf" : key,
        strictOutput(child),
      ]),
  );
  if (result.properties) {
    const required = new Set(value.required ?? []);
    for (const key of Object.keys(result.properties)) {
      if (!required.has(key))
        result.properties[key] = {
          anyOf: [result.properties[key], { type: "null" }],
        };
    }
    result.required = Object.keys(result.properties);
    result.additionalProperties = false;
  }
  return result;
}
writeFileSync(
  new URL(
    "../src-tauri/src/profile-import-output-schema.json",
    import.meta.url,
  ),
  JSON.stringify(strictOutput(content)) + "\n",
);
