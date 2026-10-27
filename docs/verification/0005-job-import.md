# Job-based homepage and durable Codex import

Date: 2026-10-27. Specification: [local issue 0005](../issues/0005-job-based-homepage-and-durable-import.md).

## Implemented behavior

- My jobs is the launch destination. Profile and the existing resume library/viewer remain available through the main navigation. Profile's dirty-state guard also protects navigation through the new toolbar.
- URL import uses the connected Codex catalog and supported thinking levels. Native capture reads structured JobPosting data, readable paragraphs/lists and div/span content, and relevant public links without executing scripts. Blocked or ambiguous pages offer explicit pasted-text recovery.
- Extracted Jobs retain original compensation/date wording, facts and evidence, unknowns, warnings, source receipts, and additional details. Native validation checks the final schema, quote references, stated literal facts, compensation amounts/currency/period, and posted-date normalization. Source-reference validation is not a general proof that every generated paraphrase is semantically correct.
- Rust owns accepted work, bounded activity, retries, immutable capture history, cancellation fences, atomic publication and recovery. Navigation does not own execution. Process exit interrupts active inference; uncertain work requires explicit retry. A store-level owner lock prevents two native workers using the same store.
- Activity renders provider summaries/commentary/plans, reported settings and usage, source capture, errors and application stages. Raw internal reasoning is excluded. Markdown rendering disables HTML, links and images in the activity body. Completed items reconcile streamed drafts; item expansion/reading position survives navigation.
- Exact/normalized URLs, corroborated canonical aliases and employer requisitions reconcile existing opportunities. Canonical metadata remains an identity hint; the receipt identifies the page actually retrieved. The importer does not crawl canonical links or external company pages automatically.

## Automated checks

- Frontend: full suite passed, **8 files / 39 tests**. Focused job workflow tests passed again after the Markdown presentation change, including navigation, off-page completion, saved-job reopening, Profile leave protection, safe Markdown formatting and suppressed remote images.
- Native: the full suite passed **41 tests**, with the separate opt-in live resume-edit test ignored. The final focused import/source run passed **15 import tests and 4 source tests**, including the additional div/span fixture added after the full run. That is **42 distinct passing native cases** across the full and focused runs.
- Native coverage includes cancellation versus late results, idempotent and duplicate submissions, blocked-page paste recovery, restart reconciliation after a lost acknowledgement, interrupted work without automatic inference replay, damaged run/source isolation, immutable provenance for identical text, owner locking, forged salary/date rejection, canonical/requisition deduplication, structured/readable capture, private/reserved addresses and bounded content.
- TypeScript checking and a production frontend build passed. The frontend build was also run from a source snapshot containing only the feature's staged tree, excluding unrelated working-tree changes. Vite retains its existing large-chunk warning for the resume/PDF stack.
- Rust formatting and a rebuilt explicit Windows verification executable were checked. The normal running development executable was left intact.

## Native and live-provider evidence

The actual packaged WebView2 application was exercised with isolated resume, Profile, import and browser data directories. All posting content was fictional; no employer was contacted and no application was submitted.

The fresh live run used **gpt-6.1-sol / medium**. The runtime reported the same effective model and effort. It emitted **one readable reasoning summary**, which was retained and displayed; an earlier low-effort run legitimately emitted none. The live run completed schema/evidence validation and saved one Job, continued through Profile and Resumes navigation, fenced a second actual provider turn after cancellation, and reopened the same saved Job/source/history after normal native close/relaunch.

Evidence is retained locally under `.verification/native-jobs`. `live-medium-receipt.json` preserves the fresh live run. A subsequent UI replay uses that already qualified saved import to check presentation without repeating inference; its receipt identifies the reuse explicitly. Captures cover 800x600, 1505x1045, and 420x800 in light/dark modes. The final replay/visual inspection result is recorded below once complete.

The generated direction image is `.verification/job-import-ui-target.png` at 1505x1045. The implemented layout retains the existing app's compact type scale and reading density rather than claiming pixel-for-pixel reproduction of the generated image. Native screenshots, not the direction image, establish actual layout evidence.

## Standards review

The Standards axis reviewed the feature against starting commit `d0d17eab37cd698edabdbbeed427361f6966466c`. It found **0 hard documented-standard violations and 3 judgement-call findings**:

1. A damaged source archive could abort the whole import service. Source recovery is now scoped to the affected run, with healthy Jobs readable and original files preserved; a native corruption fixture checks this.
2. Successful library polling erased action errors. Load and action errors now have separate ownership; an action error clears on an explicit retry/action rather than background polling.
3. Unchecked lifecycle strings could strand an unknown saved state. The frontend exports a closed state contract and exhaustive labels; generated native state values reject unsupported states during record loading and preserve those records for recovery.

All three were addressed. The most serious original Standards finding was global service failure from one damaged source.

## Spec review

The separate Spec axis found **6 material findings**, all addressed:

1. Compensation/date fields could cite unrelated real quotes. Native checks now validate original wording and structured numbers/date transformations against the selected evidence, with forged-value fixtures.
2. Identical body text shared the first capture's metadata. Capture identity now includes provenance metadata and a separate content hash; each attempt retains its own immutable receipt.
3. Effective settings were missing. The adapter consumes the installed protocol's thread-start response and settings notifications and records reported model/effort separately from requested settings. The live medium-effort run checked the reported values.
4. Off-page completion had no visible destination. A persistent, dismissible saved-job notification opens the correct opportunity without forcing navigation.
5. Posting aliases/requisitions were not reconciled. The source adapter retains validated same-origin canonical metadata and explicit publisher identifiers; the native service matches corroborated identities without merging distinct requisitions or overwriting a saved Job.
6. DNS time was not deducted from the HTTP timeout. Remaining acquisition time is now recomputed after address resolution, within the same overall fetch deadline.

The most serious original Spec finding was unsupported salary/date publication. No material scope creep was reported.

## Build isolation and limits

The running normal debug executable initially blocked replacement. A subsequent static-library build hit disk pressure. Recursive cache removal was rejected automatically as blocked by policy; no cache purge was performed. After space became available, verification continued from a feature-only source snapshot with explicit binaries and an rlib-only library configuration, preserving the actual application's manifest and the running process. The executable uses the real Tauri application and bundled frontend, not a browser imitation.

Live qualification covers controlled supplied text and the native Codex path. Source fixtures cover capture and destination rules; this does not claim universal real-site, authenticated-site or JavaScript-rendered job-board coverage. Those sources use the documented paste fallback. The UI and data remain local; cloud execution, post-exit inference and resume generation are outside this milestone.

Final replay and Profile integration checks: **passed**. The rebuilt feature-only executable rendered the retained real reasoning summary as formatted Markdown, preserved source/attempt history across close/relaunch, and passed the job journey at all recorded sizes. Its SHA-256 is `4E7014248D5111988DE4605C01E8BDC89B9459DD8E0406591ABE764BCC0F79FB`.

The separate packaged Profile journey also passed: blank start, editing/bullets/nested roles, managed photograph persistence, normal close protection, relaunch, keyboard-only navigation/save, light/dark and 320/800/1280px layouts, 50 experiences with 20 bullets each, and browser Web Locks concurrency. Its receipt is `.verification/native-profile/receipt.json`.

The final native executable is `src-tauri/target/debug/jobmutt-verification.exe`. Source/test checks, the fresh paid-provider run, the final saved-data UI replay, and the existing Profile regression journey are distinct evidence above. No claim is made that every source website or every optional Codex event type was live exercised.
