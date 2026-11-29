import fs from "node:fs/promises";
import path from "node:path";

// Georgia permits document embedding but is not an OFL app asset. Personal builds
// supply their own licensed copy; keep that file outside the tracked font bundle.
const destination = new URL("../public/fonts/local/georgia-bold.ttf", import.meta.url);
const source = process.argv[2] ?? process.env.JOBMUTT_GEORGIA_BOLD;
if (!source) {
  try {
    await fs.access(destination);
    console.log("Georgia Bold is ready for the classic resume template.");
  } catch {
    throw new Error("Supply your Georgia Bold font: node scripts/prepare-resume-fonts.mjs /path/to/georgiab.ttf");
  }
} else {
  const bytes = await fs.readFile(path.resolve(source));
  if (bytes.readUInt32BE(0) !== 0x00010000 && bytes.toString("ascii", 0, 4) !== "OTTO") throw new Error("Supply a TrueType or OpenType Georgia Bold font file.");
  await fs.mkdir(new URL("../public/fonts/local/", import.meta.url), { recursive: true });
  await fs.writeFile(destination, bytes);
  console.log("Prepared local Georgia Bold for the classic resume template.");
}
