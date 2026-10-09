# Codex targeted edits verification

Date: 2026-10-08. Local issue: [0003](../issues/0003-codex-targeted-resume-edits.md).

## Delivered

The native application uses the installed Codex CLI through a Rust-owned stdio app-server connection. It checks managed authentication and model availability, starts an isolated ephemeral thread for each request, requests schema-constrained content, disables tools and networking for the turn, and accepts only the correlated completed response. Windows job supervision and bounded deadlines close owned subprocesses. The installed CLI tested here was 0.159.2, with a ChatGPT login and model `gpt-6.1-sol`.

PDF bytes and semantic geometry come from one render. Pointer targeting and the keyboard chooser select authored fields, logical bullets/paragraphs, entries, nested roles, and sections. Scope escalation, anchored instructions, loading/error states, and application activity use the existing visual theme.

The native queue persists acceptance, snapshots, FIFO sequence, phases, provider IDs, checked candidates, and publication receipts. Navigation does not own accepted work. Native validation preserves unrelated data and protected settings, enforces the canonical version 2 schema, checks explicit collection-specific addition/removal instructions, and compares the input document before saving. Retry creates a linked fresh attempt; Undo compares the published document. Startup reconciles saving/undo journals and marks stranded active inference interrupted without replaying it.

## Automated checks

- Full working-tree frontend suite: 23 tests across 6 files passed with `npx vitest run --maxWorkers=1`. This includes the existing guided-editor tests, off-page edit/undo workflow, viewer recovery, and canonical native snapshot persistence.
- Isolated staged feature suite: 14 tests across 5 files passed. The isolated checkout shares `node_modules`; its temporary test configuration allows that directory for Vite's filesystem boundary.
- Native suite: 17 tests passed (10 edit-job scenarios and 7 repository scenarios); the separate live test is ignored by default. External generation is substituted only at the approved service seam; storage, validation, conflict handling, recovery, and application are real.
- TypeScript checking and production frontend builds passed for the working tree and the isolated staged feature tree. Vite reports the existing large bundled renderer chunks.
- The opt-in real CLI integration test passed using fictional content and an isolated temporary resume directory.
- Standards review: clear. Spec review: clear after fixing target mapping, protected fields, canonical trimming, retry persistence, cancellation publication ordering, calendar derivation, and collection-specific structural changes.

## Real desktop verification

`scripts/verify-native.mjs --edits-only` drives an isolated copy of the real native executable through WebView2. It uses synthetic resumes and a fresh local profile; it does not access the user's documents. The WebView blocks external requests while the native Codex subprocess performs the explicit live request.

The harness checks actual pointer selection of a wrapped bullet at default zoom, zoom-in, and fit width; Summary paragraph selection; entry/section escalation; keyboard focus; and popover placement at 800 by 600. It submits an instruction through the UI, navigates to the library and another resume, checks that completion does not replace that unrelated document, verifies exactly scoped disk content and regenerated PDF text, restarts the executable, recovers the persisted receipt, and performs checked Undo. A second real turn is cancelled after its provider turn ID is recorded; the original resume remains unchanged.

The full working-tree UI and isolated staged feature UI both passed this live harness. One earlier cold launch timed out with an empty WebView; subsequent complete runs passed. The latest local receipt and screenshots are under ignored `.verification/native-edits`; the working-tree receipt is also retained as `.verification/native-working-receipt.json`. The verification executable is deliberately separate from the user's running development application:

```powershell
npm run build
cargo build --manifest-path src-tauri/Cargo.toml --bin jobmutt-verification --features native-verification
$env:JOBMUTT_TEST_EXECUTABLE = 'src-tauri/target/debug/jobmutt-verification.exe'
node scripts/verify-native.mjs --edits-only
```

## Limits and retained work

The browser simulation is test-only and does not demonstrate live CLI access. Real qualification covers the installed Windows CLI and synthetic sample template, not every template, font, account, locale, or installer. Some combined printed fields fall back to the containing entry when the renderer provides no independent field bounds.

Short/long date rewrites for non-Gregorian locale calendars return a recoverable guided-editor message rather than deriving incorrect display dates. Other text edits and supported date formats remain available. Formatting validation cannot prove factual truth; the request instructs Codex to preserve facts and avoid invented credentials or metrics.

The required version 2 resume schema and comparison-checked storage foundation are committed separately. Concurrent guided-editor UI, header, viewer control, CSS, migration-script, and related test/document changes remain in the working tree. No remote issue, PR, or push was performed.
