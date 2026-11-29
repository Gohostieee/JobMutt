import { copyFileSync, cpSync, chmodSync, existsSync, mkdirSync, realpathSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
let debug = false;
let binDir;
for (let index = 0; index < args.length; index++) {
  if (args[index] === "--debug") debug = true;
  else if (args[index] === "--bin-dir" && args[index + 1]) binDir = resolve(args[++index]);
  else throw new Error("Usage: npm run cli:install -- [--debug] [--bin-dir <directory>]");
}
if (!binDir) {
  binDir = process.platform === "win32"
    ? join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "Programs", "JobMutt", "bin")
    : join(homedir(), ".local", "bin");
}
const buildArgs = ["build", "--locked", "--manifest-path", join(root, "src-tauri", "Cargo.toml"), "--bin", "jobmutt-cli", "-j", "2"];
if (!debug) buildArgs.push("--release");
const build = spawnSync("cargo", buildArgs, { cwd: root, stdio: "inherit" });
if (build.error) throw build.error;
if (build.status !== 0) process.exit(build.status ?? 1);
const suffix = process.platform === "win32" ? ".exe" : "";
// Ask Cargo for its actual target directory, including CARGO_TARGET_DIR overrides.
const metadata = spawnSync("cargo", ["metadata", "--no-deps", "--format-version", "1", "--manifest-path", join(root, "src-tauri", "Cargo.toml")], { cwd: root, encoding: "utf8" });
if (metadata.error || metadata.status !== 0) throw metadata.error ?? new Error(metadata.stderr);
const target = JSON.parse(metadata.stdout).target_directory;
const source = join(target, debug ? "debug" : "release", `jobmutt-cli${suffix}`);
mkdirSync(binDir, { recursive: true });
const destination = join(binDir, `jobmutt${suffix}`);
const pendingBinary = join(binDir, `.jobmutt-${process.pid}.pending`);
try {
  copyFileSync(source, pendingBinary);
  if (process.platform !== "win32") chmodSync(pendingBinary, 0o755);
  renameSync(pendingBinary, destination);
} finally { rmSync(pendingBinary, { force: true }); }
console.log(`Installed ${destination}`);
const skillSource = join(root, "skills", "jobmutt-cli");
const sharedSkill = join(homedir(), ".agents", "skills", "jobmutt-cli");
mkdirSync(sharedSkill, { recursive: true });
cpSync(skillSource, realpathSync(sharedSkill), { recursive: true });
// Refresh an older Codex-specific installation too, so it cannot shadow the shared skill.
const codexSkill = join(process.env.CODEX_HOME ?? join(homedir(), ".codex"), "skills", "jobmutt-cli");
if (existsSync(codexSkill) && realpathSync(codexSkill) !== realpathSync(sharedSkill)) cpSync(skillSource, codexSkill, { recursive: true });
console.log(`Installed skill ${sharedSkill}`);
const onPath = (process.env.PATH ?? "").split(delimiter).some((entry) => {
  try { return realpathSync(entry) === realpathSync(binDir); } catch { return false; }
});
if (!onPath) console.log(`Add ${binDir} to PATH, or call the installed executable by its full path.`);
console.log("Run jobmutt --help. Open the updated JobMutt desktop app before using workspace commands.");
