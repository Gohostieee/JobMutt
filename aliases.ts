import { fileURLToPath, URL } from "node:url";

const local = (file: string) => fileURLToPath(new URL(file, import.meta.url));

export const aliases = [
  { find: "@", replacement: local("./src") },
  {
    find: "@reactive-resume/fonts",
    replacement: local("./src/resume/render/fonts.ts"),
  },
  {
    find: "@reactive-resume/resume/stylesheet/types",
    replacement: local(
      "./vendor/reactive-resume/resume/stylesheet/semantic-types.ts",
    ),
  },
  {
    find: "#react-pdf-renderer",
    replacement: local("./vendor/reactive-resume/pdf/forme/primitives.tsx"),
  },
  ...["schema", "pdf", "resume", "utils"].map((name) => ({
    find: `@reactive-resume/${name}`,
    replacement: local(`./vendor/reactive-resume/${name}`),
  })),
];
