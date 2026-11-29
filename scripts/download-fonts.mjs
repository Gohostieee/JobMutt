import { createHash } from "node:crypto";
import fs from "node:fs/promises";

const families = [
  "IBM Plex Serif",
  "Fira Sans Condensed",
  "Noto Serif",
  "Noto Sans",
  "Noto Sans Symbols 2",
  "Noto Emoji",
  "Libre Baskerville",
];
const catalog = JSON.parse(
  await fs.readFile("vendor/reactive-resume/fonts/webfontlist.json", "utf8"),
);
const manifest = {};
await fs.mkdir("public/fonts", { recursive: true });
for (const family of families) {
  const font = catalog.find((entry) => entry.family === family);
  const files = {};
  const downloaded = new Map();
  for (const [weight, source] of Object.entries(font.files)) {
    if (!/^(400|500|600|700)(italic)?$/.test(weight)) continue;
    let file = downloaded.get(source);
    if (!file) {
      file = `${family.toLowerCase().replaceAll(" ", "-")}-${createHash("sha256").update(source).digest("hex").slice(0, 12)}.ttf`;
      const response = await fetch(source);
      if (!response.ok) throw new Error(`${family}: HTTP ${response.status}`);
      await fs.writeFile(
        `public/fonts/${file}`,
        new Uint8Array(await response.arrayBuffer()),
      );
      downloaded.set(source, file);
    }
    files[weight] = `/fonts/${file}`;
  }
  manifest[family] = files;
  const directory = family.toLowerCase().replaceAll(" ", "");
  const license = await fetch(
    `https://raw.githubusercontent.com/google/fonts/main/ofl/${directory}/OFL.txt`,
  );
  if (!license.ok) throw new Error(`Missing font license for ${family}`);
  await fs.writeFile(`public/fonts/${directory}-OFL.txt`, await license.text());
  console.log(`Bundled ${family}: ${downloaded.size} font files with license.`);
}
await fs.writeFile(
  "public/fonts/manifest.json",
  JSON.stringify(manifest, null, 2) + "\n",
);
await fs.mkdir("src/resume/render", { recursive: true });
await fs.writeFile(
  "src/resume/render/font-manifest.json",
  JSON.stringify(manifest, null, 2) + "\n",
);
