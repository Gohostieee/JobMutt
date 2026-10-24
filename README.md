# JobMutt

A local resume library using Tauri 2, React, TypeScript, Vite, Tailwind CSS 4, and shadcn/ui.

JobMutt opens to **My resumes**. **New resume** saves a coherent fictional sample, then opens it in a paginated PDF viewer with selectable text, zoom, and fit-to-width. Return to the library to open another saved document. Every launch starts on the library.

## Profile

Open **Profile** from My resumes to maintain reusable career information. Start with blank personal details, then add work experience, education, projects, portfolio links, skills, or other resume sections. Typed custom sections reuse the same controls. Experiences and additional roles use individual, ordered bullet inputs with add, move, remove, undo, and list paste.

**Save profile** saves all sections together. **Discard changes** restores the saved version, and leaving with edits offers save, discard, or keep editing. Incomplete profiles are allowed. Photograph bytes are embedded with the Profile so they remain available offline. Saved resumes stay independent.

Native storage is %LOCALAPPDATA%\com.jobmutt.app\profile\profile.json; browser previews use their separate Profile namespace. Debug builds accept an absolute JOBMUTT_TEST_PROFILE_DIR for isolated verification. Browser saves require a current browser with Web Locks support to coordinate concurrent tabs.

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
```

The native harness is Windows-only. Its default journey drives a copy of the real debug executable through WebView2's debug protocol, checks create/open/close/relaunch, and inspects multipage, Letter, free-form, zoom, selectable text, and rendering recovery. It blocks external requests, saves screenshots and a receipt under ignored `.verification/native`, and closes its own test processes. Debug port 9225 must be free. Run native tests before the Tauri build: Cargo's integration-test build can replace the debug executable with a development binary.

The Profile journey uses an independently isolated Profile directory, checks editing and normal desktop close/relaunch, and covers photographs, keyboard focus, responsive layouts, long profiles, and browser save coordination. Its screenshots and receipt are saved under .verification/native-profile.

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
