# JobMutt

A local job and resume workspace using Tauri 2, React, TypeScript, Vite, Tailwind CSS 4, and shadcn/ui.

**Installing on Omarchy?** Use the [signed Linux release](docs/linux-releases.md) for a desktop app and standalone CLI that stay up to date together. No source checkout or running desktop app is needed for updates.

JobMutt opens to **My jobs**. **Import job** accepts a public posting URL, an available Codex model, and its supported thinking level. A Codex import agent investigates the URL, retrieves the posting, extracts source-backed details, and returns the opportunity for native validation and local saving. **Resumes** keeps the existing library and PDF viewer available; **Profile** holds reusable career information.

## Job import

Install and sign in to the Codex CLI, then choose **Import job**. Imports continue while navigating between jobs, Profile, and Resumes. Activity shows actual acquisition/extraction/save stages, Codex commentary and readable reasoning summaries when supplied, reported settings and token usage, errors, sources, and attempt history. A summary is not a complete internal reasoning trace, and some models supply none.

Job details preserve original compensation wording and units, posted dates separately from import time, required versus preferred qualifications, source evidence, and explicit unknowns. The agent can use live web search, inspect relevant links, and try another source when retrieval fails. If available methods cannot recover the selected vacancy, it explains the limitation and offers a paste-text fallback. Pasted content is labeled as supplied text. This first slice does not use browser sessions, submit applications, or generate resumes from jobs.

New imports also break down every captured expectation under **What they're looking for**: required qualifications, preferences, responsibilities, technologies, conditions/application rules, and other expectations. Filter categories, search points and source wording, or expand a point to read its evidence. The bundled [job-import skill](src-tauri/skills/job-import/SKILL.md) guides the agent's investigation and review. Retrieval tools archive cited pages; a draft-check tool lets the agent repair schema/citation errors before returning. JobMutt validates the final record and source quotations before saving. Large pages are read in chunks, without a global passage-count gate. Older saved formats remain readable. See the [agent import process](docs/issues/0007-agent-owned-job-import.md).

Cancel fences late results from saving. Retry records a new attempt with selectable settings and retained source history. Closing the native process interrupts active inference; reopening reconciles committed jobs and preserves interrupted work for explicit retry. Saved jobs remain readable offline. Only one native process may own a given import store at a time.

Native data lives in `%LOCALAPPDATA%\com.jobmutt.app\job-imports`, with separate Jobs, import journals, and immutable source captures. Debug builds accept an absolute `JOBMUTT_TEST_IMPORT_DIR` for isolated verification. Browser-only previews cannot run native Codex imports and use separate example storage.

See [issue 0005](docs/issues/0005-job-based-homepage-and-durable-import.md) and the [research comparison](docs/research/job-import-codex-activity.md).

## Profile

Open **Profile** from the main navigation to maintain reusable career information. Start with blank personal details, then add work experience, education, projects, portfolio links, skills, or other resume sections. Typed custom sections reuse the same controls. Experiences and additional roles use individual, ordered bullet inputs with add, move, remove, undo, and list paste.

**Save profile** saves all sections together. **Discard changes** restores the saved version, and leaving with edits offers save, discard, or keep editing. Incomplete profiles are allowed. Photograph bytes are embedded with the Profile so they remain available offline. Saved resumes stay independent.

Use **New profile** to add a named profile with blank career details. **Current profile** switches between saved profiles; **Profile name** lets you rename the one you are editing. Switching with unsaved changes offers save, discard, or keep editing. Each profile saves its own details, and the last selected profile opens again after restarting the app.

Native storage is %LOCALAPPDATA%\com.jobmutt.app\profile\profiles.json. Existing profile.json data is carried forward on the first successful write, with the original file kept intact. Browser previews use their separate Profile namespace and migrate their original single-profile data in the same way. Debug builds accept an absolute JOBMUTT_TEST_PROFILE_DIR for isolated verification. Browser saves require a current browser with Web Locks support to coordinate concurrent tabs.

See [issue 0004](docs/issues/0004-modular-career-profile.md) and the [Profile verification record](docs/verification/0004-modular-profile.md).

## Development

```powershell
npm install
npm run tauri dev
```

The native app requires Rust, Microsoft C++ Build Tools, and WebView2 on Windows.
See [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

For the frontend alone, run `npm run dev`. Browser previews use a separate localStorage library and display that distinction. The desktop app uses native local files.

## Codex resume editing

Install and sign in to the [Codex CLI](https://developers.openai.com/codex/cli), then open the desktop app. **Codex connected** confirms the local executable and account. **Connect Codex** provides installation, sign-in, and connection checks. An absolute `.exe` path can be supplied through `JOBMUTT_CODEX_EXECUTABLE` for a nonstandard installation.

Hover and click a bullet, field, entry, or section in the resume, type an instruction, and choose **Apply change**. The scope dropdown selects the enclosing entry or section; the target chooser provides keyboard access. Resume changes continue while you visit the library or open another document. Activity shows queued, generation, validation, and saving states, with Cancel, Retry, and checked Undo.

Rust owns the Codex app-server subprocess and durable job records. Only validated, scoped results are saved. Existing Codex credentials remain managed by Codex. Browser previews explain that live editing requires the desktop app. See the [integration research](docs/research/codex-programmatic-integration.md), [local issue](docs/issues/0003-codex-targeted-resume-edits.md), and [verification record](docs/verification/0003-codex-targeted-edits.md).

Short/long date rewrites using a non-Gregorian calendar require the guided editor; other text and supported date formats remain available. Closing the native app interrupts active inference. Reopening recovers job history and queued work; interrupted requests require an explicit retry.

## Local documents

The desktop library stores one versioned JSON record per resume under Tauri's application-local data directory, in `resumes` (Windows: `%LOCALAPPDATA%\com.jobmutt.app\resumes`). Stable IDs, titles, timestamps, and the complete Reactive Resume v6 payload are saved together. PDF bytes are generated locally for reading.

Creation publishes a fully written file without replacing existing IDs. Retrying an uncertain save reconciles the same document. Bad records are reported and left intact; folder failures have their own retry state.

For isolated development runs, debug builds accept an absolute `JOBMUTT_TEST_RESUME_DIR`. Release builds ignore this override. The native verification harness creates its own temporary folder and fresh WebView2 profile.

## Local CLI for agents

Install the command and run it from a shell. You don't need to open the desktop app to use the local workspace:

```bash
npm run cli:install
jobmutt --help
jobmutt status
jobmutt profiles list
jobmutt resumes list
jobmutt jobs list
```

The installer builds a release executable and installs `jobmutt` into `~/.local/bin` on Linux/macOS, or `%LOCALAPPDATA%\Programs\JobMutt\bin` on Windows. If that directory is outside PATH, the installer prints its location. For a development build, use `npm run cli:install -- --debug`. You can also run commands from the checkout using `npm run cli -- profiles list`.

With the app closed, the CLI opens the same local stores directly and exits when the command finishes. It doesn't start the app or a background JobMutt process. When the app owns the workspace, the CLI automatically uses its private local IPC socket (a named pipe on Windows) so its workers and open views share the same state. If the workspace is busy and the app isn't accepting connections, retry rather than pointing the CLI at a different workspace. The browser preview has separate storage and does not accept CLI commands. `jobmutt status` succeeds in either mode; `connected` reports whether the CLI reached the desktop app.

Every data command writes one JSON object to stdout: `{ "ok": true, "result": ... }`, or `{ "ok": false, "error": "..." }` with exit code 1. Add `--pretty` for readable JSON. Use `jobmutt commands` to discover every command, its machine operation name, and JSON input schema. `jobmutt schema` returns the canonical resume/profile data schema, empty data template, and record envelopes.

```bash
jobmutt commands --pretty
jobmutt schema > schema.json
jobmutt profiles get <profile-id>
jobmutt resumes get <resume-id>
jobmutt jobs get <job-id>
jobmutt imports get <import-id>
jobmutt imports source <import-id> <source-id>
jobmutt profiles save --input profile-change.json
jobmutt resumes save --input resume-change.json
jobmutt profiles create --input - < new-profile.json
jobmutt call read_import --json '{"id":"<import-id>","after":10}'
```

JSON input must match the selected command's argument schema. `profiles create` takes `{ "candidate": <full-profile-record> }`; `resumes create` takes `{ "record": <full-resume-record> }`. Saves take the changed `candidate` or `record` plus `previous`, containing the exact previously read record. Preserve all fields and identities and update `updatedAt` using a UTC timestamp. A conflict requires rereading and reapplying the intended change. Delete commands take `{ "previous": <full-record> }` and also reject stale snapshots. For example, with `jq`:

```bash
jobmutt profiles get <profile-id> > before.json
jq '{previous: .result, candidate: (.result | .name = "Updated career" | .updatedAt = (now | todateiso8601))}' before.json > profile-change.json
jobmutt profiles save --input profile-change.json
```

Available command groups cover the entire workspace:

- `profiles`: list, active, get, activate, create, save, delete.
- `resumes`: list, get, create, from-profile, save, migrate (keeps a legacy backup), delete, check, preview, export.
- `jobs`: list and get, including full requirements and archived source references.
- `imports`: capabilities, list, get, source, submit, cancel, retry.
- `resume-imports`: capabilities, list, submit, cancel. Extraction results are drafts until saved with `profiles create`.
- `edits`: list, submit, cancel, retry, undo; `connection` checks the existing Codex connection.

Direct profile and resume reads and writes (including migration and deletion), saved jobs, import history and sources, edit history, cancellation, and checked undo work with the app closed. `connection` and both `capabilities` commands can check the installed Codex CLI without opening JobMutt. Help, command discovery, and schemas need neither app nor saved data.

Open the desktop app for `resumes from-profile`, `resumes check`, `resumes preview`, and `resumes export`: the app's webview provides the canonical conversion and rendering. Import and edit `submit` and `retry` commands also need the app open because its workers continue processing after the command returns. Choose models and thinking levels from the corresponding `capabilities` command. New records and submissions need UUID identities. Job commands take job IDs; import commands take import IDs. All writes retain canonical validation and conflict checks. With the app open, resume views and clean Profile forms refresh after direct CLI changes; unsaved Profile drafts are kept and show a reload notice.

To create and finish a resume through the CLI:

```bash
jobmutt resumes from-profile <profile-id> --name "Application resume" --format letter
jobmutt resumes check <resume-id>
jobmutt resumes preview <resume-id> ./application-review
jobmutt resumes export <resume-id> ./application.pdf
```

Profile conversion runs in the desktop app, keeps the source profile independent, and excludes private notes and cover-letter sections. Supply `--id <uuid>` before the first request when you need a known identity for retry reconciliation; otherwise the CLI generates one. `--name`, `--format`, `--id`, and `--output` also work through the corresponding JSON properties.

Check, preview, and export use the running app's renderer in both development and packaged builds. A preview creates a new directory containing the exact generated `resume.pdf`, numbered page images, and `report.json`. Reports identify the saved revision, PDF SHA-256 digest, extracted page text, blank pages, page-bound violations, and visible PDFKit content missing from the PDF. Legacy templates report their reduced completeness coverage. Check and preview return exit code 2 for failed document checks, while preview retains its artifacts for inspection. Rendering and command errors return exit code 1. Inspect every page image and verify career claims before treating a resume as finished; automatic checks do not certify factual accuracy or visual approval.

Export blocks failed checks and writes atomically. Existing files are protected unless `--overwrite` is supplied. Preview directories are always new, keeping the PDF, report, and images from different revisions together. If the saved resume changes during rendering, the command rejects the stale result. The preview's PDF is already suitable for delivery after review.

The installer also installs the maintained [JobMutt CLI skill](skills/jobmutt-cli/SKILL.md) into the shared local skills directory and refreshes an existing Codex-specific installation. It includes the full content-to-reviewed-PDF workflow.

The app manages `cli/connection.json` inside its application-local data directory. Local access credentials are discovered by the CLI automatically, kept owner-only on Unix, and replaced at every app launch. The bridge opens no network port. `JOBMUTT_DATA_DIR` selects an absolute data root for both the app and CLI; `--data-dir <absolute-path>` overrides it for a single CLI invocation. Without either override the CLI uses the normal desktop data root. Existing debug-only per-store test overrides apply to both when set in their environments.

CLI integration tests use isolated local data and fixture providers:

```bash
cargo test --manifest-path src-tauri/Cargo.toml --test cli
```

The classic-serif template uses the bundled, OFL-licensed Libre Baskerville Bold for headings. No local font preparation is required. Headings can wrap differently from older personal builds that used Georgia.

For the real renderer and file-output journey, build the bundled verification app, then run the cross-platform CLI verifier. It opens its own app instance with temporary data, exercises creation, checking, page previews, export, edits, and failure handling, then closes that instance. Its receipt and page images stay under `.verification/cli-workflow`.

```bash
npm run build
cargo build --manifest-path src-tauri/Cargo.toml --features native-verification --bin jobmutt-verification --bin jobmutt-cli
node scripts/verify-cli-workflow.mjs
```

## Build

```powershell
npm run build
npm run tauri build
```

`npm run build` checks TypeScript and creates the frontend in `dist`.
`npm run tauri build` compiles the desktop app and creates platform installers.
Use `npm run tauri build -- --debug --no-bundle` to compile a debug executable without installers.

## Verification

```powershell
npm run typecheck
npm test
npm run test:native
npm run tauri build -- --debug --no-bundle
node scripts/verify-native.mjs
node scripts/verify-native.mjs --profile-only
node scripts/verify-native.mjs --jobs-only
```

The native harness is Windows-only. Its default journey drives a copy of the real debug executable through WebView2's debug protocol, checks create/open/close/relaunch, and inspects multipage, Letter, free-form, zoom, selectable text, and rendering recovery. It blocks external requests, saves screenshots and a receipt under ignored `.verification/native`, and closes its own test processes. Debug port 9225 must be free. Run native tests before the Tauri build: Cargo's integration-test build can replace the debug executable with a development binary.

The Profile journey uses an independently isolated Profile directory, checks editing and normal desktop close/relaunch, and covers photographs, keyboard focus, responsive layouts, long profiles, and browser save coordination. Its screenshots and receipt are saved under .verification/native-profile.

The Jobs journey uses isolated import storage and the real connected Codex account with fictional pasted posting text. It checks model/effort, live activity, navigation, saved evidence, cancellation and relaunch. Set `JOBMUTT_TEST_REAL_JOB_URL` to also qualify a real URL without supplied text. Its screenshots and receipt are saved under `.verification/native-jobs`; running it starts a live inference request. See [agent import verification](docs/verification/0007-agent-owned-job-import.md).

See [issue 0001](docs/issues/0001-local-resume-library-and-viewer.md) and its [verification record](docs/verification/0001-resume-library.md).

## Reference and bundled assets

The schema, templates, and Forme renderer come from [Reactive Resume](https://github.com/reactive-resume/reactive-resume/tree/190825ccfabb8a0e8c77620230ec9714b4e469cb), pinned at `190825ccfabb8a0e8c77620230ec9714b4e469cb`. Source provenance, the TypeScript compatibility patch, the layout-defect rejection guard, and the MIT notice are in `vendor/reactive-resume`. JobMutt adapts persistence to local files and randomizes fictional personas; this milestone provides a reading viewer.

IBM Plex Serif, Fira Sans Condensed, Noto Serif, Noto Sans, Noto Sans Symbols 2, and Noto Emoji are bundled with their OFL notices. `scripts/download-fonts.mjs` rebuilds these assets from the pinned upstream catalog. Standard PDF fonts remain supported. A saved font outside the bundled families produces a recoverable display error; there is no font or template picker in this milestone.

## UI components

shadcn/ui is initialized in `components.json`. Button, Card, Input, and Label are included.
Add components with:

```powershell
npx shadcn@latest add dialog
```

Import components using the `@/` alias. Tailwind and theme variables live in `src/index.css`.
Workflow navigation is in `src/App.tsx`, the repository boundary is in `src/resume/repository.ts`, and native persistence is in `src-tauri/src/resumes.rs`.
