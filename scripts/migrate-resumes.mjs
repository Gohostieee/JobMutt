import { createServer } from "vite";
import { readFile, readdir, mkdir, link, rename, lstat, open, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";

// Use the same canonical schema and migration as the application, never a second text converter.
const root = resolve(process.argv[2] ?? join(process.env.LOCALAPPDATA, "com.jobmutt.app", "resumes"));
if (!(await lstat(root)).isDirectory()) throw new Error("The resume folder must be a regular directory.");
const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
let migrated = 0;
try {
  const { readRecord } = await server.ssrLoadModule("/src/resume/repository.ts");
  for (const name of await readdir(root)) {
    if (!/^[0-9a-f-]{36}\.json$/i.test(name)) continue;
    const path = join(root, name);
    if (!(await lstat(path)).isFile()) throw new Error(`Not a regular resume file: ${name}`);
    const original = await readFile(path, "utf8");
    const legacy = JSON.parse(original);
    if (legacy.version !== 1) continue;
    const record = readRecord(legacy);
    if (name !== `${record.id}.json`) throw new Error(`Resume identity mismatch: ${name}`);
    const backups = join(root, "backups-v1");
    await mkdir(backups, { recursive: true });
    if (!(await lstat(backups)).isDirectory()) throw new Error("The backup folder must be a regular directory.");
    try { await link(path, join(backups, name)); }
    catch (error) { if (error.code !== "EEXIST") throw error; }
    const temporary = join(root, `.${record.id}-${process.pid}.pending`);
    try {
      const file = await open(temporary, "wx");
      try { await file.writeFile(JSON.stringify(record, null, 2)); await file.sync(); }
      finally { await file.close(); }
      if (await readFile(path, "utf8") !== original) throw new Error(`Resume changed during migration: ${name}`);
      await rename(temporary, path);
    } finally { await unlink(temporary).catch((error) => { if (error.code !== "ENOENT") throw error; }); }
    migrated++;
  }
  console.log(`Migrated ${migrated} resume(s). Originals retained in backups-v1.`);
} finally { await server.close(); }
