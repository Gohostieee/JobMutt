import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, writeFile, open } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const root = path.resolve(import.meta.dirname, "..");
const suffix = process.platform === "win32" ? ".exe" : "";
const metadata = JSON.parse((await exec("cargo", ["metadata", "--no-deps", "--format-version", "1", "--manifest-path", path.join(root, "src-tauri/Cargo.toml")])).stdout);
const binary = process.env.JOBMUTT_VERIFY_APP ?? path.join(metadata.target_directory, "debug", `jobmutt-verification${suffix}`);
const cli = process.env.JOBMUTT_VERIFY_CLI ?? path.join(metadata.target_directory, "debug", `jobmutt-cli${suffix}`);
const data = await mkdtemp(path.join(tmpdir(), "jobmutt-cli-workflow-"));
const output = path.join(root, ".verification/cli-workflow", new Date().toISOString().replace(/[:.]/g, "-"));
await mkdir(output, { recursive: true });
const log = await open(path.join(output, "app.log"), "w");
const app = spawn(binary, [], { cwd: root, env: { ...process.env, JOBMUTT_DATA_DIR: data, WEBKIT_DISABLE_DMABUF_RENDERER: "1" }, stdio: ["ignore", log.fd, log.fd] });
let spawnError;
app.on("error", (error) => { spawnError = error; });
const receipt = { dataDirectory: data, outputDirectory: output, steps: [] };
async function command(args, input, expected = 0) {
  const child = spawn(cli, ["--data-dir", data, ...args, ...(input ? ["--input", "-"] : [])], { cwd: root, stdio: ["pipe", "pipe", "pipe"] });
  const stdout = [], stderr = [];
  child.stdout.on("data", (bytes) => stdout.push(bytes)); child.stderr.on("data", (bytes) => stderr.push(bytes));
  child.stdin.end(input ? JSON.stringify(input) : undefined);
  const code = await new Promise((resolve, reject) => { child.on("error", reject); child.on("close", resolve); });
  const result = JSON.parse(Buffer.concat(stdout).toString());
  assert.equal(code, expected, JSON.stringify({ args, result, stderr: Buffer.concat(stderr).toString() }));
  return result.result ?? result;
}
try {
  const deadline = Date.now() + 30_000;
  while (true) {
    if (spawnError) throw spawnError;
    if (app.exitCode !== null) throw new Error(`Verification app exited: ${app.exitCode}`);
    try { assert.equal((await command(["status"])).connected, true); break; } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }
  const schema = await command(["schema"]);
  const profile = { version: 1, id: randomUUID(), name: "Verification career", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), sectionOrder: ["experience", "skills"], data: schema.defaultData };
  Object.assign(profile.data.basics, { name: "Alex Morgan", headline: "Software Engineer", email: "alex@example.com", location: "Boston, MA" });
  profile.data.metadata.notes = "PRIVATE PROFILE NOTE";
  const sample = JSON.parse(await readFile(path.join(root, "tests/fixtures/upstream-sample.json"), "utf8"));
  const experience = structuredClone(sample.sections.experience.items[0]);
  experience.id = randomUUID(); experience.hidden = false; experience.position = "Senior Engineer"; experience.company = "Example Studio"; experience.location = "Remote"; experience.roles = [];
  experience.bullets = Array.from({ length: 60 }, (_, index) => `Achievement ${index + 1}: Delivered reliable software with engineering partners and improved the application for customers.`);
  profile.data.sections.experience.items = [experience];
  profile.data.sections.skills.items = [{ ...sample.sections.skills.items[0], id: randomUUID(), hidden: false, name: "Engineering", keywords: ["Rust", "TypeScript", "Linux"] }];
  await command(["profiles", "create"], { candidate: profile });
  const id = randomUUID();
  const args = ["resumes", "from-profile", profile.id, "--id", id, "--name", "Verified application", "--format", "letter"];
  const record = await command(args);
  assert.equal(record.id, id); assert.equal(record.data.metadata.notes, "");
  assert.deepEqual(await command(args), record);
  receipt.steps.push("Created an independent resume from a profile and reconciled a repeated request.");
  const check = await command(["resumes", "check", id]);
  assert.equal(check.passed, true, JSON.stringify(check)); assert.ok(check.pageCount > 1);
  const preview = await command(["resumes", "preview", id, path.join(output, "preview")]);
  assert.equal(preview.passed, true, JSON.stringify(preview));
  assert.equal(preview.previewPaths.length, check.pageCount);
  assert.ok(preview.pages.at(-1).text.includes("Engineering"));
  assert.ok(preview.pages.map((page) => page.text).join(" ").includes("Achievement 60"));
  assert.ok(!preview.pages.map((page) => page.text).join(" ").includes("PRIVATE PROFILE NOTE"));
  const exported = await command(["resumes", "export", id, path.join(output, "application.pdf")]);
  const bytes = await readFile(exported.pdfPath);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), exported.sha256);
  assert.equal(exported.sha256, preview.sha256);
  await command(["resumes", "export", id, exported.pdfPath], undefined, 1);
  assert.deepEqual(await readFile(exported.pdfPath), bytes);
  receipt.steps.push("Checked and previewed every page; exported the exact reviewed PDF bytes with overwrite protection.");
  const changed = structuredClone(record);
  changed.updatedAt = new Date().toISOString(); changed.data.sections.experience.items[0].bullets = ["Shipped accessible tools and improved service reliability."];
  await command(["resumes", "save"], { record: changed, previous: record });
  const updated = await command(["resumes", "preview", id, path.join(output, "edited-preview")]);
  assert.equal(updated.passed, true); assert.equal(updated.pageCount, 1);
  assert.ok(updated.pages[0].text.includes("Shipped accessible tools"));
  assert.notEqual(updated.sha256, exported.sha256);
  assert.deepEqual(await command(["profiles", "get", profile.id]), profile);
  receipt.steps.push("Edited the complete saved document, rerendered the new revision, and confirmed the source profile was unchanged.");
  const broken = structuredClone(changed);
  broken.updatedAt = new Date().toISOString(); broken.data.sections.experience.items[0].bullets = ["Unsupported emoji 🧑"];
  await command(["resumes", "save"], { record: broken, previous: changed });
  const failure = await command(["resumes", "export", id, path.join(output, "invalid.pdf")], undefined, 1);
  assert.match(failure.error, /cannot render/);
  receipt.steps.push("Rejected unrenderable content before exporting.");
  receipt.passed = true;
  receipt.pageCount = preview.pageCount;
  receipt.previewPaths = preview.previewPaths;
  receipt.editedPreviewPaths = updated.previewPaths;
  console.log(JSON.stringify(receipt, null, 2));
} catch (error) {
  receipt.passed = false; receipt.error = error instanceof Error ? error.stack : String(error);
  throw error;
} finally {
  await writeFile(path.join(output, "receipt.json"), JSON.stringify(receipt, null, 2));
  app.kill();
  await log.close();
}
