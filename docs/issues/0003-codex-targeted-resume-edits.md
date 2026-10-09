# Local issue 0003: Codex-powered targeted resume edits with persistent background jobs

Status: Implemented and verified.
Triage label: `done`.
Created: 2026-10-08.
Publication: Local issue only.

Implementation and evidence: [verification record](../verification/0003-codex-targeted-edits.md).

## Problem Statement

A JobMutt user can read a saved resume and use the guided work experience editor, but cannot point to the exact content they want changed and describe that change. Editing one achievement bullet currently requires leaving the document presentation. There is no Codex connection or application-owned AI edit pipeline.

The user wants to hover and click individual lines such as a bullet, a complete job entry, or a whole section, type an instruction in an anchored input dropdown, and have the saved resume change. They also need dependable loading states and a job lifecycle independent of the resume page: navigating elsewhere and returning must show the real progress or saved result.

## Solution

Connect the native desktop app to the user's locally installed Codex CLI. Let users select content directly on the formatted resume, with visible hover outlines and an explicit indication of the selected scope. Clicking opens a compact instruction popover with a multiline input and an Apply change action. Users can expand from a bullet or field to its parent job or section without guessing which nested outline will receive the edit.

Submitting creates a durable edit job owned by the native app. The app shows useful progress, continues processing while the user visits the library or another resume, validates the result against the canonical document contract and selected scope, and saves it before reporting success. Returning to a resume retrieves its current saved content and job state. Errors preserve the document and instruction, with clear retry, cancel, or conflict recovery as appropriate.

### Acceptance criteria

1. The desktop app detects the installed Codex executable and exposes a clear connection state: checking, available and signed in, missing, signed out, or unavailable with a recoverable error. The user can connect or retry without manually editing application files.
2. Existing local create, open, view, and manual editing flows remain usable without Codex or network access. AI editing explains when connection is required.
3. Every supported, visible content section can be selected on the rendered resume, including Basics, Summary, all built-in section types, and custom sections. Whole entries and nested experience roles can be selected independently of their containing section.
4. Individual printed fields and logical text units can be selected, including experience bullets and rich-text paragraphs/list items in other sections. A wrapped bullet selects the full bullet, rather than whichever visual line was clicked. Decorative elements and empty page space do not become editable content.
5. Hover feedback follows the pointer accurately at supported zoom levels, fit-to-width, scrolling, and across physical pages. It does not change the document layout or interfere with text selection and normal link use.
6. Clicking content opens an anchored instruction popover with an understandable scope label, a useful content excerpt, a multiline input, and Apply change and dismiss actions. A scope control allows escalation to the enclosing entry or section, including when nested targets overlap.
7. Selected, hovered, queued, active, successful, and failed states are visually distinguishable. The popover stays within the viewport at the default 800 by 600 window size and remains usable when its target is near a page edge.
8. Keyboard users can select equivalent targets, change scope, submit, dismiss, cancel, and retry with visible focus and accessible status announcements. Focus returns to a meaningful target after dismissal or completion; invisible overlays do not intercept keyboard or pointer input.
9. Empty or whitespace-only instructions cannot be submitted. Repeated submission of the same pending action, lost acknowledgments, and remounting cannot create duplicate jobs.
10. Submission succeeds only after the native service has durably recorded the job. The accepted job has a stable identity, resume identity, selected target, instruction, input snapshot, timestamps, and recoverable state.
11. Jobs continue when the viewer unmounts, the user returns to My resumes, or another resume opens. Navigation is available during AI processing. Discarding or closing an unsent popover does not cancel an accepted job.
12. The library and viewer can retrieve authoritative job summaries and details. A resume with pending or failed work has a concise status indicator; completion does not force navigation or replace the currently open unrelated resume.
13. Returning to a resume loads current persisted content and reconciles its jobs, including when completion occurred off-page or an event was missed. A stale viewer response cannot display another resume's job or result.
14. Progress describes real phases such as Queued, Making changes, Checking changes, and Saving. No simulated percentage or elapsed-time estimate is presented as actual model progress.
15. One selected bullet request changes only that bullet. A job-entry request changes only the selected entry and its selected descendants. A section request changes only that section. The app enforces the boundary rather than trusting the instruction or model to respect it.
16. The model's result passes strict target validation and the canonical write contract before publication. Malformed, incomplete, unsupported, or out-of-scope output is a failed job and leaves the saved resume untouched.
17. Experience and subordinate-role content remains plain-text `bullets` arrays under the existing version 2 contract. AI output cannot reintroduce legacy experience descriptions, HTML bullets, line breaks inside a bullet, or a reduced substitute resume schema.
18. Unselected content, layout and template metadata, visibility, envelope identity, creation time, and existing item identities remain intact. New items receive application-owned identities only when the requested scope and instruction permit additions. No instruction silently changes design metadata.
19. Rewriting does not invent employers, qualifications, dates, achievements, or numeric results. Explicit new facts supplied by the user may be incorporated into the selected content; missing facts are not fabricated to make a rewrite sound stronger.
20. A manual save, migration, reordered bullet, changed parent, deleted target, or competing writer cannot be overwritten by a delayed AI result. The app reports a conflict and offers a fresh retry against the current document.
21. Jobs for a resume execute in order with one active mutating job per resume. If an earlier job changes the input snapshot of a queued request, the later request reports a conflict rather than guessing a new target or silently applying stale text.
22. User cancellation stops a queued request or interrupts an active Codex turn. Partial streamed output never modifies the resume. Cancellation and a completed save have a defined race outcome: a published save remains succeeded; cancellation acknowledged before publication prevents that save.
23. A provider disconnect, timeout, sign-out, rate limit, validation error, or disk failure produces a recoverable state tied to the right job. The instruction remains available for retry and the original resume remains readable.
24. App relaunch preserves job history and finished results. Previously active unfinished runs become interrupted when they cannot be authoritatively reconciled; the UI never implies that the model kept running after the native app exited. Queued jobs can restart when the service is ready and their snapshots still match.
25. A crash or lost acknowledgment between saving the resume and recording final job success is reconciled from a durable publication journal/receipt. A retry cannot apply an already published change twice or incorrectly mark it cancelled.
26. A successful change updates the library modification time, refreshes the visible PDF from the persisted result, and makes Undo change available. Undo uses a checked saved snapshot and reports a conflict if newer work would otherwise be overwritten.
27. PDF regeneration is separate from edit success. A display failure after successful persistence reports that the change was saved and offers a viewer retry; it does not rerun the model or claim the edit failed to save.
28. Browser previews use an explicit simulated job adapter and cannot launch the native CLI. Browser tests or fixtures are not reported as proof of desktop Codex authentication or live inference.
29. Resume content sent for AI editing is disclosed before first use. Credentials stay under Codex's account handling and never enter resume JSON, browser storage, or job logs. Persisted instructions/results stay in application-managed local storage.
30. Verification includes both deterministic workflow coverage and an isolated native live Codex edit. Report separately whether target selection, navigation persistence, restart recovery, safe publication, and actual provider inference were verified.

## User Stories

1. As a resume author, I want to connect JobMutt to my local Codex account, so that I can use AI edits from the resume viewer.
2. As a user who already signed into Codex, I want JobMutt to recognize that connection, so that I do not enter credentials again unnecessarily.
3. As a user without Codex installed, I want a clear setup action and missing-tool explanation, so that I can enable the feature.
4. As a signed-out user, I want an appropriate Codex sign-in flow, so that I can connect without pasting credentials into a resume.
5. As an offline user, I want local viewing and manual editing to remain available, so that an AI outage does not block my documents.
6. As a resume author, I want an outline when I hover a bullet, so that I know exactly what I am about to edit.
7. As a resume author, I want to click one responsibility or achievement, so that my instruction changes that bullet only.
8. As a resume author, I want a wrapped bullet treated as one logical target, so that the entire thought changes coherently.
9. As a resume author, I want to select a whole job entry, so that I can revise that position's wording together.
10. As a resume author, I want to select a subordinate role, so that one promotion or role can change independently.
11. As a resume author, I want to select an entire section, so that I can request a broader rewrite without touching the rest of the resume.
12. As a resume author, I want to select my summary, so that I can improve its tone or focus directly on the page.
13. As a resume author, I want to select contact and headline fields, so that the same interaction works beyond work experience.
14. As a resume author, I want education, projects, skills, and the other built-in sections supported, so that no visible section is excluded from targeted changes.
15. As a resume author, I want my custom sections supported, so that my own document structure remains editable.
16. As a user, I want a readable scope label and excerpt before submitting, so that I can confirm the intended content.
17. As a user, I want to switch from a bullet to its parent entry or section, so that nested content is easy to select.
18. As a user, I want a compact input dropdown near the selected content, so that I can describe a change without leaving the viewer.
19. As a user, I want multiline instructions, so that I can express more than a short command.
20. As a user, I want to dismiss an unsent instruction, so that I can inspect the document without starting a job.
21. As a user, I want blank instructions blocked, so that an accidental click does not start unnecessary work.
22. As a user, I want one submit action to create one job, so that repeated clicks and retries do not duplicate changes.
23. As a user, I want clear submission and processing states, so that I know whether the app accepted my request and is still working.
24. As a user, I want progress based on actual job phases, so that feedback is trustworthy.
25. As a user, I want to leave the resume while an edit runs, so that I can continue using the app.
26. As a user, I want to open another resume while a change is pending, so that unrelated work remains available.
27. As a user, I want pending work visible in the library, so that I can find the resume being changed.
28. As a returning user, I want the right job status restored when I reopen a resume, so that navigation does not lose progress.
29. As a returning user, I want an off-page completion loaded from disk, so that I see the actual saved result.
30. As a user, I want completion to avoid forcing navigation, so that my current task is not interrupted.
31. As a user, I want failure details associated with the original target and instruction, so that I can understand and retry the request.
32. As a user, I want to cancel accepted work explicitly, so that leaving a page and cancelling are separate actions.
33. As a user, I want partial model output kept out of the resume, so that interrupted generation does not leave broken content.
34. As a user, I want invalid AI output rejected, so that the saved document remains valid and readable.
35. As a user, I want the selected scope enforced, so that a one-bullet request cannot rewrite unrelated content.
36. As a resume author, I want my factual background preserved, so that the AI does not add unsupported claims.
37. As a resume author, I want supplied new facts used only where requested, so that I retain control of my representation.
38. As a user, I want my template, layout, and unrelated metadata preserved, so that a wording change does not redesign the page.
39. As a user, I want manual edits protected from delayed AI output, so that concurrent work cannot silently disappear.
40. As a user, I want reordered or deleted bullets detected, so that a request cannot change a different bullet by accident.
41. As a user with several requests, I want their ordering explained, so that changes do not race unpredictably.
42. As a user, I want an explicit conflict recovery action, so that I can retry against the current saved resume.
43. As a user, I want finished jobs and results preserved after app relaunch, so that I can understand what happened to my work.
44. As a user, I want interrupted jobs distinguished from running jobs after restart, so that I do not wait for a process that no longer exists.
45. As a user, I want lost save acknowledgments reconciled safely, so that a retry does not apply the same edit twice.
46. As a user, I want completion reported only after persistence, so that a successful-looking change is actually saved.
47. As a user, I want the updated PDF loaded after a save, so that the document presentation matches its content.
48. As a user, I want display errors distinguished from save errors, so that retrying the viewer does not rerun an edit.
49. As a user, I want Undo change, so that I can reverse an unwanted rewrite safely.
50. As a keyboard user, I want the same target selection and editing actions, so that a mouse is not required.
51. As a screen-reader user, I want meaningful target labels and progress announcements, so that I can understand the workflow.
52. As a user at different zoom levels, I want accurate outlines and readable popovers, so that edits remain usable while reading.
53. As a user with multipage content, I want each fragment to select the same logical entry, so that pagination does not change the edit scope.
54. As a user, I want ordinary text selection and links to keep working, so that AI controls do not obstruct reading.
55. As a user, I want to understand when resume content is sent to Codex, so that local file storage is not mistaken for offline AI processing.
56. As the product owner, I want native and simulated verification reported separately, so that a browser fixture cannot be mistaken for a working Codex integration.

## Implementation Decisions

### Current application and contract

- Use the existing domain vocabulary: resume library, resume document, resume viewer, section, item, and subordinate experience role. Add edit target, instruction, edit job, and Codex connection as the new concepts.
- The application is React and TypeScript inside Tauri 2 with a Rust-owned local resume repository. It currently has a PDF.js viewer, canonical Reactive Resume schema and rendering adaptation, an accessible reading surface, and a guided work experience editor.
- Existing in-progress changes introduce resume envelope version 2 and plain-text experience bullet arrays, including custom experience sections and nested roles. Build against that current contract and preserve the existing migration, backups, and unrelated work.
- Reuse the managed application-local directory and repository's synchronized, comparison-checked atomic save behavior. Native file storage remains authoritative; the browser development library stays separate.
- No new glossary or ADR is required to implement this scope. The local issue convention and `ready-for-agent` triage vocabulary are already established.

### Codex integration

- Prefer a Rust-owned subprocess adapter for Codex app-server over an embedded terminal or an additional Node SDK worker. The protocol provides the product integration capabilities needed here: account state, asynchronous turn lifecycle, progress events, and interruption. Treat this selection as an architecture decision supported by the linked research note, not a claim that the app is connected already.
- Discover a real native executable with a validated explicit override and known installation/PATH candidates. Do not require a terminal-visible window, assume a GUI process has the same PATH as PowerShell, interpolate user instructions into shell commands, or execute a Windows command shim as though it were a native binary.
- Validate the installed protocol version and initialize correctly before enabling editing. Start and supervise the app-server independently of any viewer instance. Keep the JSON-RPC reader active, correlate request, thread, and turn identities, and handle EOF, provider failures, bounded startup/turn deadlines, and orderly teardown.
- Query Codex's account state through the supported account interface. Reuse the existing local login when valid; expose supported sign-in and retry actions if needed. JobMutt does not own or duplicate the user's Codex credential file. API-key auth may be supported through Codex configuration but is not a prerequisite for this ChatGPT-authenticated local CLI integration.
- Use one isolated Codex thread per edit attempt. Provider thread history does not replace the JobMutt job store and does not imply that a process continues after app exit. Do not rely on provider resume as an automatic replay of a partially completed mutation.
- Use a minimal isolated working directory and supported read-only/no-approval execution settings, with tools, external MCP integrations, inherited instructions, and configuration controlled for this feature. Verify the installed version's tool restrictions; read-only filesystem sandboxing alone is not proof that shell commands or external integrations cannot execute. Provider output is data, and only JobMutt publishes resume changes.
- Send the selected content and only the contextual resume data needed for the instruction. Distinguish user instructions from resume content. Explain the remote inference boundary before first use and keep credentials/raw sensitive diagnostics out of persisted jobs and logs.
- Require structured target-replacement output using the installed app-server protocol's supported schema mechanism. Unsupported schema/protocol combinations produce a setup error rather than silently falling back to unconstrained free text or arbitrary document writes.
- Do not hard-code an undocumented model slug or assume the model running this development thread is available to the user's installed CLI. Resolve a usable local Codex configuration/model and validate support during connection.

### Target identity and PDF interaction

- Reuse the renderer's existing page map and semantic node identity. The renderer already exposes physical-page bounds for headers, sections, and items; the current viewer wrapper must return that map together with the PDF. PDF bytes and target geometry must always come from the same render revision.
- Extend the map with canonical field, subordinate-role, paragraph, and bullet addresses rather than matching visible strings, OCR, or guessing PDF text-layer indices. Identical text in two jobs must remain independently addressable.
- Include resume ID, built-in/custom section identity, item ID, role ID when present, field identity, and logical-unit identity/index as needed in a target descriptor. Whole Basics/header and Summary are explicit scopes rather than pretending every target is an item.
- Experience bullets currently have no persisted IDs. Address a bullet with its parent IDs, array index, and captured source snapshot/fingerprint. Because publication checks the exact input document, moving or changing an array element invalidates the attempt; never relocate a bullet by searching for matching text. Do not migrate bullet arrays to object records as incidental implementation work.
- Treat a logical bullet or paragraph spanning visual lines or pages as one target with multiple page fragments. Union fragments only within the correct target and physical page; do not create a rectangle across unrelated columns or page gaps.
- Use PDF page viewport transforms for points-to-screen conversion and update hit testing after zoom, fit, resize, scroll, page creation, and rerender. Discard maps from superseded renders and disable targeting until valid geometry for the current document exists.
- Prefer the deepest eligible target under the pointer. Offer explicit parent selection in the popover and use heading/entry header regions for easy whole-entry or whole-section selection. Selection persists when moving from the page into its popover.
- Use a non-layout-changing visual overlay and shared UI primitives/theme controls for the instruction popover. Pointer drag text selection, links, and page navigation remain functional. Include an equivalent accessible target chooser instead of making every transparent rectangle an unlabeled tab stop.
- This scope is editing authored content, not arbitrary display-line manipulation. A single line produced by wrapping is not a new persisted field; picture pixels, decorations, page margins, and design styles are not AI text targets.

### Durable job service and application state

- Add one native edit-job service with submit, list/query, cancel, retry, and undo operations. The frontend invokes that service through a single typed application boundary. Screens subscribe and query; screen lifecycle hooks never own subprocesses or accepted jobs.
- Persist versioned job records in a separate managed jobs area. Include operation/idempotency identity, job/attempt identity, resume identity, target descriptor and source fingerprint, immutable instruction and input snapshot, status and bounded progress, timestamps, provider correlation IDs where available, checked candidate/result, error category, and publication receipt. Retain only data necessary for operation and undo; no hidden reasoning transcript or credentials.
- The state machine distinguishes queued, running, validating, saving, succeeded, failed, cancelled, conflicted, and interrupted. Only succeeded proves durable publication. Terminal records remain queryable and cannot be changed by a late event from an older attempt.
- A durable submit acknowledgment means the job was recorded, not that inference completed. Repeated submit with the same operation identity returns the same job. Explicit retry creates a linked new attempt with a fresh validated snapshot and never silently reuses outdated target indices.
- Serialize mutating work per resume and bound provider concurrency across the app. Keep the initial global limit conservative and configurable internally; tuning parallelism is not part of the user-facing editing flow. A queued snapshot must still match when work begins.
- Persist transitions before emitting frontend events. Events are an optimization; query-on-mount and reconciliation after gaps are authoritative. Expose enough state for library status and per-resume activity without raw JSON-RPC or provider debugging clutter.
- An application-level subscription/cache can coordinate visible notifications and refreshed records, but it is not the source of durable truth. Successful off-page work refreshes the library and the appropriate document without navigating away from another resume.
- On restart, reconcile publication receipts first, reload queued work, and classify stranded active attempts as interrupted unless a supported provider reconciliation can establish their outcome. Never repeat remote work just because a page remounted or the frontend missed a notification.

### Validation, publication, cancellation, and undo

- Output is a scoped replacement, not a complete AI-authored envelope or unrestricted patch. Each target kind defines writable fields. Construct the new document by applying the validated replacement to the input snapshot, leaving all fields outside its scope unchanged.
- Preserve existing item and role IDs. Generate any explicitly requested new entities in the application; removing or adding whole entries requires an instruction at a scope that owns those entries. A bullet replacement cannot add siblings or change company, dates, visibility, or layout.
- Run canonical strict write validation at a route-independent boundary available to the native job runner. Generate a versioned JSON Schema artifact from the existing canonical TypeScript write contract and validate candidates natively, with equivalence fixtures for constraints not fully represented in JSON Schema. Preserve the canonical date/bullet rules and explicit normalization behavior; do not introduce a reduced handwritten document schema. The service must finish even when no viewer is mounted. Native repository checks alone currently do not cover the complete canonical payload.
- Before publishing, compare the current saved record to the immutable input snapshot through the existing repository save semantics. Use whole-document conflict checking initially. Automatic rebase across unrelated manual edits is deferred; safe rejection is preferable to an unreviewable merge.
- Keep the model result separate from the resume until validation completes. Stage a durable publication journal with the checked before/after fingerprints and job identity; publish through the existing atomic save boundary; then finalize the receipt and job state. Startup can distinguish an uncommitted candidate from an already committed result without applying it again.
- Coordinate cancellation with publication under the service's synchronization boundary. Cancellation must be checked before a commit begins. Once a durable replacement wins, report success and make undo available; do not retroactively report cancelled content that was actually saved.
- Store enough checked before/after state for one safe undo per successful job. Undo compares against the expected current after-state and refuses to overwrite newer manual or AI changes. Undo follows the same atomic repository boundary and does not call Codex again.
- Preserve user facts and wording outside the requested change. Prompt constraints help guide writing, while schema/scope validators enforce structure and mutation boundaries. Semantic truth cannot be guaranteed by JSON validation; explicit fabrication checks and manual live review remain part of qualification.
- Save failure and rendering failure are distinct. The persisted job outcome reflects publication; the viewer can independently retry rendering a saved result.

## Testing Decisions

- Proposed primary seam: the complete targeted-edit workflow through the native edit-job service and existing resume repository, observed from target selection, submit, navigation away, completion/failure, and reopening the saved document. Add one controllable Codex adapter beneath that service to exercise asynchronous provider outcomes deterministically; do not scatter mocks across screen internals.
- Test external behavior: visible scope and feedback, accepted job identity, queryable persistent state, cancellation outcome, saved document contents, unchanged unrelated fields, restart reconciliation, and safe recovery. Avoid assertions about private hook order, internal RPC allocation, or component decomposition.
- Reuse frontend application workflow and viewer-recovery test patterns, the guided editor's schema/bullet regression fixtures, native isolated-directory repository tests, and the real packaged WebView2 verification harness. Existing tests already cover comparison-checked saves and native reopen; extend those patterns instead of constructing another independent persistence system.
- Deterministic workflow tests cover bullet versus entry versus section selection; nested roles/custom sections; duplicate text; wrapped/multipage targets; submit de-duplication; real phase feedback; navigation during processing; late events for a different resume; querying after missed events; success, timeout, invalid output, sign-out, storage failure, cancellation, conflict, retry, and undo.
- Native integration tests exercise service persistence across recreation/restart, per-resume sequencing, model output scope checks, canonical validation without a mounted page, snapshot conflicts after manual changes or bullet reordering, and fault injection immediately before and after atomic publication. Verify no duplicate application and no success before durable save.
- Browser/native UI checks exercise 800 by 600 and larger windows, multiple zoom levels, fit-to-width, text selection, normal links, keyboard focus, scope escalation, page-edge popovers, and page-map invalidation during rapid document switching. Geometry checks must use actual rendered pages rather than fabricated rectangles alone.
- Run one controlled live native Codex edit against an isolated fictional resume: submit a selected bullet instruction, leave the viewer, reopen during/after execution, verify the new content on disk and in the PDF, and confirm all unrelated data stayed unchanged. Exercise cancellation with a real turn if feasible. Do not send the user's existing resume for a smoke test.
- The existing native browser harness blocks external WebView requests. Codex inference is performed by the native subprocess and needs its own controlled live verification setup; do not mistake WebView network blocking for offline provider execution.
- Required implementation checks are focused frontend tests, native service/repository tests, TypeScript and production build, Rust formatting/build, packaged native workflow checks, and the isolated live provider receipt. Static or simulated checks do not establish account entitlement, model availability, remote inference, or production packaging behavior.
- Test-boundary confirmation: the user's subsequent `$implement` instruction authorizes this proposed seam and implementation.

## Out of Scope

- Remote issue creation, GitHub publication, a pull request, or remote code push.
- Migrating/importing MuttJobs or another application's provider stack or resume library.
- Cloud job runners, execution while JobMutt is fully closed, remote sync, collaborative editing, or a hosted backend.
- Full conversational AI sidebar, generalized coding agent UI, provider/tool selection panels, autonomous job application workflows, job matching, or cover-letter generation.
- Free-form document redesign, template or style picker, picture generation/editing, arbitrary PDF markup, or editing decoration pixels.
- Replacing the adopted Reactive Resume contract, restoring legacy experience descriptions, or changing the existing bullet representation merely to implement targeting.
- Automatic conflict rebasing, unrestricted JSON Patch, direct model writes to the local resume store, or exposing a general shell to resume instructions.
- Multi-provider support or a separately bundled Node runtime unless later evidence makes the selected native app-server approach unsuitable.

## Further Notes

- The user requested both programmatic Codex research and a local to-spec issue for this feature. This issue was written as the reviewable plan before implementation; the linked verification record now documents the delivered workflow.
- Research evidence and version-specific protocol/setup details are captured in [Codex programmatic integration research](../research/codex-programmatic-integration.md). This issue intentionally avoids prescribing source paths and snippets in its implementation decisions.
- The initial environment check found Codex CLI 0.159.2 with a ChatGPT login. Operational connection and real model requests were subsequently verified separately in the native desktop harness.
- Preserve all existing dirty source changes. The prior local issue and current guided-editor verification describe the base workflow this feature extends.
- The useful default is immediate application after strict scope/contract validation and successful persistence, with safe undo. A mandatory preview/approval step for every AI result is not requested.

### Test-boundary confirmation

- Proposed: the app-to-native edit-job workflow through the existing resume repository, with one controllable Codex adapter for deterministic outcomes, plus actual PDF selection checks and one isolated live native Codex run.
- Confirmation: User invoked `$implement` after reviewing the concrete local issue.
