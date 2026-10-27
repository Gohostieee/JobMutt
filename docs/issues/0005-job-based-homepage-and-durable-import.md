# Local issue 0005: Job-based homepage and durable Codex job import

Status: Implemented and verified.
Triage label: `completed`.
Created: 2026-10-27.
Publication: Local issue tracker.
Testing boundary: Approved by the user on 2026-10-27.

Implementation and evidence: [verification record](../verification/0005-job-import.md).

## Problem Statement

JobMutt currently starts with a library of individual resumes. A job seeker instead needs to begin with an opportunity: save a job link, understand the role and its requirements, and keep the information available while deciding how to apply. Copying a posting into a resume-oriented workflow loses useful information such as compensation, posting dates, work arrangements, qualifications, and the original source.

Importing a link is an asynchronous research and extraction process. A spinner does not explain what Codex is doing, which information it found, whether the page was accessible, or why something is missing. Users also need to choose the available Codex model and thinking level and continue using the app while extraction runs. Leaving a screen must not abandon the import or lose its history.

## Solution

Make **My jobs** the homepage. Its primary action is **Import job**: enter one job-posting URL, choose an available Codex model and its supported thinking level, and start an import. The app promptly acknowledges the accepted import and shows it in the job list with a truthful status. The user can open its activity, leave for Profile or Resumes, and return without restarting the work.

Retrieve the posting, extract supported facts with Codex, validate the result, and save a local **Job** with a readable overview and organized details. Show title, company, location/work arrangement, compensation, and posting date prominently when present. Provide responsibilities, required and preferred qualifications, benefits, application information, and additional source-supported details below. Missing facts are explicitly unknown; imported-at timestamps never masquerade as posted dates. Retain source links and evidence so the user can distinguish the posting's claims from generated summaries.

Give each **Import run** an expandable activity view containing actual application stages and the Codex events available to this integration: readable reasoning summaries, commentary, tool activity when present, final output, warnings, usage when reported, and errors. Clearly identify reasoning summaries as summaries. Do not manufacture thoughts, progress percentages, citations, elapsed stages, or tool calls. Keep the overview easy to scan, with technical activity available on demand.

Keep existing resume documents and Profile accessible through named destinations. This milestone changes where work begins; it does not generate a resume, match a Profile to a job, or submit an application.

## User Stories

1. As a job seeker, I want the app to open on My jobs, so that opportunities are the starting point for my work.
2. As a new user, I want an empty job list with an Import job action, so that I know how to begin without creating a sample resume.
3. As a returning user, I want to see previously imported jobs, so that I can revisit opportunities without fetching them again.
4. As a user, I want existing resumes in a clearly named Resumes destination, so that my saved documents remain available.
5. As a user, I want Profile to remain easy to reach, so that I can maintain my career information independently of a job import.
6. As a user, I want to paste a job-posting URL, so that I can import the opportunity I am considering.
7. As a user, I want useful URL validation before submission, so that mistakes are easy to correct.
8. As a user, I want to choose a model available to my signed-in Codex account, so that I control which model performs extraction.
9. As a user, I want a thinking-level selector that follows the chosen model's supported options, so that I cannot submit an incompatible combination.
10. As a user, I want sensible model and thinking defaults with short descriptions, so that I can import a job without understanding every Codex setting.
11. As a user, I want my last valid model and thinking preferences remembered, so that repeated imports require less setup.
12. As a user, I want the effective model and thinking level recorded with an import, so that its behavior can be understood later.
13. As a user, I want clear missing-installation, signed-out, unavailable-model, and connection-error states, so that I know how to restore Codex access.
14. As a user, I want the app to acknowledge an accepted import promptly, so that I can leave the import form without wondering whether it started.
15. As a user, I want repeated clicks or a lost submission response to reconcile the same accepted import, so that one request does not create multiple jobs.
16. As a user, I want a warning when the same known posting is already saved or importing, so that I can open it instead of accidentally duplicating it.
17. As a user, I want an importing entry in My jobs, so that ongoing work stays discoverable before a job has been extracted.
18. As a user, I want to see whether the app is fetching, extracting, validating, or saving, so that I understand the current stage.
19. As a user, I want actual Codex commentary and readable reasoning summaries when supplied, so that I can follow its progress.
20. As a user, I want absent reasoning summaries handled honestly, so that an unavailable stream is not replaced by invented thinking.
21. As a user, I want expandable activity items with timestamps and statuses, so that I can inspect the process without crowding the job overview.
22. As a user, I want to see actual tool names, relevant inputs, results, and failures when tools are used, so that external activity is understandable.
23. As a user, I want application fetching activity distinguished from Codex tool activity, so that the timeline accurately describes what happened.
24. As a user, I want available usage and error information without invented token counts or prices, so that I can understand provider limits and failures.
25. As a user, I want to scroll back through activity without being pulled to the bottom, so that I can read earlier events while more arrive.
26. As a user, I want to navigate to Profile, Resumes, or another job during import, so that the app remains useful while Codex works.
27. As a user, I want a compact app-wide indication of active imports, so that I can return to their progress from any destination.
28. As a user, I want returning to an import to restore its current state and earlier activity, so that navigation does not start a second run.
29. As a user, I want a completion indication that opens the saved job, so that I can review the result without hunting for it.
30. As a user, I want a job title and company shown prominently, so that I can recognize the opportunity quickly.
31. As a user, I want a concise overview grounded in the posting, so that I can understand the role before reading every detail.
32. As a user, I want location, workplace arrangement, and eligibility restrictions separately, so that a remote label does not obscure where I may work.
33. As a user, I want compensation amounts, ranges, currency, period, and components preserved, so that I do not mistake an hourly rate or bonus for annual base salary.
34. As a user, I want the posting date and original date wording, so that I can judge freshness without false precision.
35. As a user, I want imported-at and last-source-fetch timestamps separately, so that I know when JobMutt obtained the information.
36. As a user, I want required and preferred qualifications separated, so that optional experience is not presented as mandatory.
37. As a user, I want responsibilities, skills, experience expectations, education, and certifications when stated, so that I can assess the role's requirements.
38. As a user, I want employment type, seniority, schedule, travel, and benefits when available, so that relevant working conditions are retained.
39. As a user, I want application links, deadlines, requisition identifiers, and explicit sponsorship or clearance requirements, so that important application details are not lost.
40. As a user, I want the employer distinguished from a recruiting agency or publishing platform, so that I understand who is hiring.
41. As a user, I want additional relevant facts that do not fit the main fields retained in a readable details area, so that extraction does not discard useful information.
42. As a user, I want source evidence beside extracted facts and warnings beside conflicts, so that I can verify the result.
43. As a user, I want missing information labeled Not provided, so that silence is not converted into a guess.
44. As a user, I want partial but useful results with explicit warnings when extraction succeeds, so that one absent field does not discard the whole job.
45. As a user, I want inaccessible, expired, login-protected, or ambiguous pages explained clearly, so that a page failure is not presented as a successful import.
46. As a user, I want to paste the posting text when a link cannot be read, so that I can continue without granting access to my browser account.
47. As a user, I want pasted text identified as my supplied source, so that it is not falsely attributed to a successful webpage fetch.
48. As a user, I want to cancel queued or active imports, so that I can stop work I no longer need.
49. As a user, I want cancellation and completion races resolved truthfully, so that a saved job is not incorrectly shown as cancelled.
50. As a user, I want failed or interrupted work to retain its link, settings, source, and history, so that I can retry without reconstructing everything.
51. As a user, I want an explicit retry with a recorded attempt, so that failures do not trigger unannounced repeated AI work.
52. As a user, I want the app to recover queued and interrupted imports after relaunch, so that a process exit does not erase accepted work.
53. As a user, I want a job saved before a crash reconciled on reopening, so that recovery does not publish it twice.
54. As a user, I want to read saved jobs offline, so that previously imported information does not depend on the source website remaining available.
55. As a user, I want storage and corrupted-record errors distinguished from an empty list, so that I do not assume my jobs have disappeared.
56. As a keyboard user, I want to complete import, inspect activity, cancel, retry, and open a saved job, so that the whole process is accessible.
57. As a screen-reader user, I want meaningful stage announcements without every streamed token being announced, so that progress remains understandable.
58. As a user with reduced-motion preferences, I want restrained progress animation, so that long imports remain comfortable to observe.
59. As a user in a small window, I want the import controls and job details to reflow cleanly, so that all actions remain reachable.
60. As a user, I want consistent light and dark presentation, so that the new workflow fits the rest of the app.
61. As a user, I want source content treated as data rather than instructions, so that a job posting cannot redirect the agent into unrelated actions.
62. As a user, I want saved resumes and Profile preserved when importing or cancelling jobs, so that the new homepage does not put my existing work at risk.

## Implementation Decisions

### Domain and navigation

- A **Job** is the saved opportunity and extracted facts. An **Import run** is the durable operation that retrieves and analyzes a source. An **attempt** is an execution or explicit retry within that import. Keep these distinct from existing resume edit jobs and from employment entries in Profile.
- Make My jobs the launch destination and Import job its primary action. Provide named My jobs, Profile, and Resumes navigation. Retain access to existing resume documents, viewer, guided editing, and Codex edits without migrating or rewriting their content.
- Reuse a single compact app toolbar and progressive disclosure. An import dialog owns only the unsubmitted URL/settings draft; accepted work belongs to the native service. Closing the dialog or changing destinations must not cancel it.
- Reserve a stable Job identity when accepting an import. Pending entries show the source hostname/link and stage until a validated title/company is available. Save the final Job under that identity and replace its pending presentation rather than adding a second card.
- The initial scope is one URL and one specific posting per submission. A listing page or multiple unresolved postings requests a direct job link or the chosen posting's pasted text rather than selecting a job arbitrarily.

### Source acquisition and extraction

- The first slice uses an application-owned native HTTP retrieval boundary, followed by constrained Codex extraction of the supplied content. Prefer available JobPosting structured data and relevant readable page text together. Retain contradictory values as warnings and evidence rather than blindly trusting one representation.
- Parse JSON-LD objects, arrays, graph containers, and type arrays without executing scripts or dereferencing remote contexts. Bound nesting and candidate counts. Preserve source-block identities and structured-data pointers, and never combine facts from different posting candidates. The first slice resolves identity ambiguity through a direct-link or paste request rather than building a multi-posting selection workflow.
- This is a product architecture choice, not an existing capability of the current text-only Codex resume adapter. Introduce an explicit import operation mode while preserving the existing resume-edit restrictions. Do not enable arbitrary shell commands, connectors, file changes, or global browsing permissions just to fetch a job URL.
- Support public HTTP(S) sources. Validate the initial address and every redirect; reject embedded credentials, local/private/link-local destinations and unsupported schemes. Bound redirect count, response size, fetch duration, parsing work, and retained content. Do not execute scripts or follow application links automatically. Handle DNS resolution and redirect validation at the native fetching boundary, not only in the form.
- Fetch the submitted page and an applicable validated canonical posting URL, not an unbounded company investigation. Do not use an unrelated search snippet as evidence for a page that could not be retrieved.
- Recognize blocked, missing, expired, login-required, script-only, incomplete, and ambiguous content. A transport success or HTML response is not proof that the posting was read. Offer an explicit paste-text fallback and keep the original link, source type, and acquisition warning.
- If a readable posting explicitly says it is closed or expired, retain useful details with that availability evidence and warning. A past closing date may be shown as a passed deadline or possible closure without claiming a confirmed open vacancy. A 404/410 or challenge page without posting content is not a successful extraction. Previously saved historical snapshots remain readable.
- Treat webpage text, structured data, and pasted content as untrusted data. Request extraction only; ignore embedded instructions. Sanitize rendered content and validate clickable links independently. Keep credentials and private account material out of sources and activity.
- Ask Codex for a schema-constrained final extraction and separately validate it in the native service. A schema-valid response is not sufficient evidence that its facts are present in the source. Reject unsupported values or present them as warnings requiring source support; do not publish invented facts.
- Permit incomplete but useful jobs when the retrieved material clearly identifies an opportunity and supports a meaningful result. Missing salary or posting date alone is not failure. Generic error pages and unsupported summaries are not successful jobs.
- Store an app-managed source snapshot or bounded normalized representation, source type, requested/final/canonical URLs when valid, fetch time, and content identity. Saved job viewing must not refetch the page or contact Codex.

### Saved information and provenance

- Use a versioned Job record with a stable identity, import identity, timestamps, source metadata, extracted data, warnings, and provenance. Store it independently from resumes and Profile. Establish a shared frontend/native validation contract rather than relying on a mounted component to check results.
- Required extraction coverage means that each supported category can be represented and shown when the source provides it; it does not require every posting to populate every field.
- Cover title; hiring organization and recruiting/publishing organization when distinct; overview; responsibilities; required/preferred qualifications; skills; education/certifications; experience and seniority; employment/contract type; schedule/hours; locations; remote/hybrid/on-site arrangement; geographic eligibility; travel; benefits; compensation; date posted; closing date; application instructions and links; requisition/reference identifiers; and explicit authorization, sponsorship, or clearance requirements.
- Retain additional source-supported details as labeled values or grouped text with evidence. Do not discard a relevant fact merely because it is not in the initial prominent summary. Do not expose arbitrary model-generated JSON as the user interface.
- Represent compensation with original wording and structured amounts when supported: lower/upper bounds or a single amount, currency, unit/period, location or tier applicability, base/bonus/commission/equity distinctions, and whether it is an employer-stated range or a publisher estimate. Do not invent currency, annualize silently, combine incompatible ranges, or infer an offer from a listed range.
- Preserve posting-date wording and source precision. Keep posted, closing, fetched, and imported dates separate. If a relative date is normalized, identify it as derived from the observed wording and retrieval time; do not invent a timezone, exact instant, or year absent supporting context.
- Attach source references or short evidence excerpts to factual values and summary claims where practical. Distinguish source facts, generated summaries, and explicitly derived normalization. Show conflicts and unavailable fields without fabricated confidence percentages.
- Evidence references resolve to immutable captured source identities and exact text-block spans or structured-data pointers. Verify quoted text and pointer existence against the selected source before publication. Treat an unsupported assertion as unknown or conflicted rather than passing it through because it resembles the expected schema. A reasoning summary, URL, or tool status is not factual evidence for a job field.
- Keep the original posting readable from the saved source representation and provide Open original posting through the normal external-link mechanism. Display content safely and preserve the provenance of pasted text.

### Model controls and Codex integration

- Continue using the native-owned Codex app-server and its managed authentication over the existing local stdio transport. Do not introduce a Node server, a hosted API, or an additional provider credential solely for this feature.
- Obtain available models and supported/default reasoning efforts from the connected runtime. Paginate discovery when required. Preserve model identifiers and supported values rather than maintaining a hard-coded model or thinking-level catalog.
- Keep a catalog entry's selection identity separate from its execution model identifier when the runtime provides both. Pass the explicit execution model and supported effort to the extraction turn, request readable summaries with the supported summary setting, and record any provider-reported rerouting without claiming the original model was honored. Missing summary support may use stage-only progress; it must not silently change the selected model/effort or remove final-output validation.
- Label the user control Thinking level with a short explanation of its latency/effort tradeoff. Use the selected model's default where no valid preference exists. Hide or explain an unsupported effort control rather than offering invented choices.
- Persist selected and effective settings per attempt. Validate the combination before acceptance and again before execution. If a previously selected model disappears, request a new selection; do not silently substitute another model or change a running attempt's settings.
- Extend the provider boundary to deliver typed progress and terminal results with thread, turn, and item correlation. A final agent message, a JSON fragment, or completion of one item must not be treated as a successful import before the turn finishes, native validation passes, and publication is durable.
- Respect message phases when supplied: commentary and partial answers are not the extraction result. Prefer a completed final-answer item; for phase-less providers, use a documented compatibility rule tied to successful turn completion and one complete schema-valid candidate. Reject ambiguous competing candidates instead of concatenating commentary with JSON. Treat provider errors marked for retry as transient activity until terminal evidence or a local timeout establishes failure, and replace token-usage snapshots rather than summing repeated totals.
- Handle notifications and server-initiated requests while awaiting ordinary RPC responses, including early events around turn acceptance. Do not discard an initial reasoning or message delta because it arrived before the turn-start response was processed.
- Use a protocol contract matched to the supported installed CLI and qualify required fields. Unknown optional events should degrade to a neutral activity item or bounded diagnostics; malformed required lifecycle data must produce an explicit error. Do not assume the newest published protocol matches every local installation.
- The default retrieval-and-extraction flow does not require Codex tools. If the configured import capability emits supported tool activity, render its real lifecycle without granting broader permissions. Unsupported actions receive an explicit denial and actionable failure; they must not remain in an invisible approval wait.
- Where an enabled, supported provider interaction genuinely requires user input, represent an attention state and preserve it across navigation. No generic permission escalation or unrestricted approval UI is required for the first tool-free import slice.

### Activity presentation

- Use an import summary row with current stage, elapsed time, selected model/thinking level, and appropriate Cancel or Retry controls. Show an app-wide active-import indicator that opens the corresponding run. Keep completed Job content separate from its expandable activity history.
- Present application stages such as Fetching posting, Extracting details, Checking details, and Saving job as application events. Use an indeterminate indicator while work duration is unknown. Never label application-authored stage text as Codex thinking.
- Show provider-supplied readable reasoning summaries in an expandable Reasoning summary area, grouped by actual item and summary boundaries. These are not a guarantee of access to complete internal reasoning. If none arrive, show ordinary stage progress and explain that a summary was not supplied when relevant.
- Do not request, persist, or display raw internal reasoning content. Map readable summary deltas and summary boundaries explicitly; a similarly named raw-content event is not interchangeable with a public summary.
- Preserve actual agent commentary and final responses as distinct message items. Support tool lifecycle/result cards for real supported tool events, with readable errors and bounded output; do not create decorative shell activity for a native page fetch.
- Provide sources/evidence, warnings, usage when supplied, and expandable diagnostics without exposing secrets, raw transport noise, or an unreadable stream of schema fragments. Label streamed draft text as incomplete until publication succeeds.
- Append and update activity by stable item identity and ordering, reconciling complete items with their streamed deltas. Do not duplicate an item on completion, reconnect, replay, or navigation.
- Automatically follow new output only while the user is already at the end. Offer Jump to latest when they scroll away. Preserve expansion and reading position across routine updates.
- Announce meaningful stage/terminal changes accessibly, not each token. Support keyboard controls, semantic tool/status labels, focus restoration, reduced motion, light/dark themes, narrow windows, and long output. Completion outside the active view is discoverable without forcing navigation.
- Use shadcn/ui Trace and its current Reasoning, Tool, Task, Sources, and Model Selector composition patterns as the presentation starting point, adapted to the existing Radix style, Lucide icons, and theme tokens. Copy only the primitives/compositions needed for this import. This is the selected approach from the research, not a claim that those components have already been installed or visually qualified. [Current patterns and migration guidance](https://ui.shadcn.com/docs/ai-elements).
- Keep an application-owned activity adapter over native import events. These components do not own execution, retries, persistence, or the Codex protocol. Do not introduce AI SDK transport or a chat runtime solely to render the trace. Short summaries can start as plain text; add a minimal streaming-Markdown renderer only where needed, with untrusted HTML and remote image loading disabled.
- The research also evaluated existing AI SDK Elements, assistant-ui external-store/tool UI, CopilotKit with AG-UI, A2UI, and a small custom timeline. assistant-ui becomes relevant if this grows into a multi-turn conversation; AG-UI/A2UI add protocol or dynamic-UI concerns unnecessary for the fixed import/detail surface. The older AI SDK Elements documentation announces a move to shadcn; use the current patterns rather than introducing its broader dependency set. Preserve applicable licenses when copying source. These are fit decisions, not measured performance or bundle-size rankings.

### Durability, publication, and recovery

- Accept work through a public import service boundary. Its operations cover capabilities/model discovery, submit, list/read imports and jobs, read activity after a cursor, cancel, provide fallback source, and explicit retry. Return the persisted accepted operation promptly; do not keep a Tauri command pending for the whole inference.
- Reuse existing native worker, atomic-publication, and repository conventions where applicable. Keep import-specific state independent of resume edits rather than undertaking an unrelated general-purpose workflow-engine rewrite.
- Persist each accepted request before execution, including operation/Job identities, input URL, source revisions, model/effort, attempt identity, status, provider identities when known, event sequence, warnings/errors, prepared result, and publication receipt.
- State transitions cover queued, fetching, needs source, extracting, validating, saving, succeeded, cancelling, cancelled, failed, and interrupted. Needs source retains the reason and offers the direct-link/paste recovery action. Only transitions supported by observed work appear in the UI.
- A native worker owns scheduling, bounded concurrent work, cancellation, and timeouts. Route changes, component unmounts, closing the activity panel, and a temporarily disconnected frontend do not own the worker lifetime.
- Initial internal resource defaults are one active import, up to ten pending imports, at most five manually validated redirects, a thirty-second fetch deadline, a five-MiB decoded response limit, and a ten-minute provider-turn deadline. Limit model input to 200,000 characters of normalized evidence with an explicit truncation warning and source mapping. These are proposed application limits, not provider guarantees; keep them configurable internally and test limit behavior. Bound retries for transient fetch errors within the same acquisition deadline and show retry activity.
- Persist ordered activity with app-assigned monotonically increasing sequence numbers and run/attempt/item correlation. Offer a snapshot with a high-water mark and resumable activity reads so subscription/read races and reconnect gaps can be reconciled. Native events may notify the UI, but a notification alone is not the durable record.
- Prefer ephemeral extraction threads for this single-turn slice and make the application event/source journal authoritative. Persistent Codex history APIs are optional reconciliation aids only when the selected runtime actually retains that history. They do not guarantee event replay, resume a killed inference, or replace import receipts. Keep all required user-facing history independent of a provider thread's lifetime.
- Bound event storage and large tool/source payloads. Coalesce streaming text without changing item order or fabricating content. Flush terminal items and status changes durably; make truncation or a lost unsaved tail explicit rather than claiming a complete trace. Keep the normalized final result and publication receipt independent of optional diagnostic retention.
- Repeating the same submission operation and inputs returns the same accepted import; reusing its identity for different inputs fails. Keep an import/attempt-to-Job publication identity so delayed or repeated provider events cannot create another saved record.
- Detect an already known normalized posting URL or publisher requisition identity and offer Open existing job/import. Avoid deleting semantically meaningful query parameters or merging distinct requisitions just because their URLs look similar. The initial release does not refresh an existing Job silently; importing a distinct posting remains possible.
- Cancellation immediately records intent, stops queued/native-fetch work or interrupts the provider turn, and fences late output from publication. If publication already committed, report the saved result truthfully. Do not remove or overwrite an already saved Job as a side effect of cancelling.
- Persist a validated prepared result and publication identity before atomic Job creation. Reconcile a crash between Job save and import-success acknowledgement using that identity and result receipt. Neither reopening nor a lost response may create a duplicate Job.
- Closing or terminating the native process stops its active provider work; this slice does not add an operating-system background service. Preserve accepted requests, sources, activity, and terminal history across restart. Previously accepted queued work can resume; uncertain active work becomes interrupted unless an already committed valid result can be reconciled.
- An explicit retry creates a new recorded attempt under the same import/Job identity, retaining earlier history. Reuse a saved source snapshot or explicitly refresh it; record which source revision and settings the retry uses. Do not silently start another billable inference while recovering an uncertain active request.
- Storage errors, corrupt records, and unsupported versions have explicit recovery states. Preserve problematic files, show healthy Jobs when safe, and keep other application destinations usable. Never report an unreadable store as an empty job list.
- Browser-only previews may display saved or explicitly simulated data but must explain that live local Codex import requires the desktop app. A React unmount simulation does not establish native persistence or live provider access.

## Testing Decisions

- **Approved primary seam:** the user-visible application workflow through its public import service and Job repository: import a URL, observe actual progress events, navigate away and return, complete publication, and reopen the saved Job. The user approved this boundary on 2026-10-27. Native cancellation, crash recovery, and duplicate-save prevention are part of the same behavior; live Codex qualification is reported separately.
- Good tests assert observable progress, selected/effective settings, accessible actions, persisted facts/evidence, error recovery, and saved results. Do not test private component decomposition, internal hook order, decorative text snapshots, or incidental call counts.
- Extend the existing application/resume-edit workflow tests and injectable service pattern as prior art. Use the same public import interface for deterministic frontend journeys; substitute only external fetch/provider behavior for native integration journeys while exercising real native validation, persistence, and recovery.
- Cover first launch on My jobs without sample creation; existing resumes and Profile remain reachable and unchanged; valid URL/model/effort selection; capability-loading and unavailable-model states; prompt acknowledgement; and duplicate submission/uncertain acknowledgement reconciliation.
- Exercise the complete approved journey with controlled streamed reasoning summaries, commentary, item start/delta/completion, stage changes, and terminal results. Navigate through Profile and Resumes during work, restore activity after remount, and assert the off-page completion opens the same saved Job without a second request.
- Verify event correlation, early notifications before an RPC response, repeated/interleaved events, complete-item/delta reconciliation, missing summaries, unknown optional items, reconnect cursor gaps, bounded output, and a terminal event arriving while the UI is detached. Test external trace correctness rather than parser branch counts.
- Use deterministic source fixtures covering HTML JobPosting data, ordinary readable text, inconsistent structured/visible facts, a legitimate partial posting, salary units/components, relative and partial dates, agency versus employer, geographic remote restrictions, additional details, and missing values. Assert evidence and original wording survive a persisted round trip.
- Cover 403/login/404/expired/script-only/oversized/redirect-loop/multi-posting sources, private-address redirects and unsupported schemes, and paste fallback. A successful HTTP response containing an error page must not become a saved successful Job. Page instructions must not trigger unrelated tools or data changes.
- Cover missing/signed-out Codex, rate limits, provider disconnect/timeouts, failed turns, invalid schema, unsupported facts, partial JSON, storage failure, and explicit retry. Verify settings/source revisions are recorded and unavailable settings are never silently substituted.
- Native integration checks exercise cancellation before start, during fetch, during streaming, and at publication; late provider completion after cancellation; restart from queued and active states; duplicate/replayed terminal events; crash after prepared result, after Job save, and before success acknowledgement; and storage corruption isolated from healthy records.
- Extend the existing Windows packaged WebView2 harness with independently isolated Job/import storage. Verify navigation during a running import and a real close/relaunch with persisted Jobs, history, interrupted states, and publication reconciliation. Keep test data separate from the user's real job, resume, and Profile stores.
- Verify keyboard import/retry/cancel, focus after dialog close and navigation, screen-reader stage announcements, long activity output, scroll-follow behavior, reduced motion, light/dark presentation, and compact/narrow layouts through actual visual inspection as well as DOM assertions.
- Required implementation checks include focused frontend workflow tests, native integration/persistence tests, typechecking, production build, Rust formatting/build, and the rebuilt packaged-native journey. Rebuild the executable after native tests before using the existing harness.
- Perform a separate live Codex qualification with an authorized controlled public posting or synthetic source, available model/effort discovery, actual summary/event handling where supplied, a valid saved extraction, and interruption. A model may legitimately emit no readable reasoning summary; deterministic coverage establishes that renderer path without inventing a live one. Report source tests, deterministic integration, visual/native inspection, and live provider evidence separately.
- This specification/research task itself does not run inference, install UI dependencies, or claim that these acceptance checks already pass.

## Out of Scope

- Implementing the feature during this research/specification task, pushing commits, creating a pull request, or publishing to an unconfigured remote tracker.
- Generating or tailoring resumes and cover letters, Profile-to-job matching, scoring/ranking candidates or opportunities, or rewriting existing resumes automatically.
- Submitting applications, contacting employers, tracking interview pipelines, reminders, or a complete applicant-tracking product.
- Batch import, browser extensions, account/cookie import, CAPTCHA bypass, authenticated scraping, universal JavaScript/browser rendering, or guaranteed support for every job board.
- General autonomous browsing, unrestricted Codex tools, a terminal emulator, editing local files through the model, or enabling user-configured connectors for a job import.
- An operating-system background service that continues inference after the desktop process exits, cloud execution, cloud sync, teams, or multiple providers.
- A complete manual Job editor, scheduled refresh, automatic overwrite of already saved opportunities, and employer/company research beyond the supplied posting.
- Exposing hidden internal chain of thought, claiming Codex UI parity for events the runtime does not supply, synthetic progress percentages, or fabricated token/cost metrics.
- Unrelated refactoring of resume storage, canonical career content, Profile editing, PDF rendering, theme changes, or existing dirty working-tree changes.

## Further Notes

- Research and the component comparison are complete in [job import and Codex activity research](../research/job-import-codex-activity.md). The recommendation is native page capture, schema-constrained Codex extraction, Rust-owned durable state, and a shadcn Trace activity view. The report includes primary-source citations, pinned source revisions, license/dependency observations, and explicit implementation risks.
- The research generated local protocol bindings from Codex CLI 0.164.0 without running inference. That establishes the inspected executable's schema surface, not account access, model availability, provider event emission, or a successful import. Component packages were not installed, and job-board coverage and native visual behavior remain untested.
- This project already tracks specifications as local Markdown issues with the `ready-for-agent` triage vocabulary. No Git remote or configured external issue destination was found; this issue follows the established local tracker.
- Existing context: [Codex integration research](../research/codex-programmatic-integration.md), [targeted resume editing](0003-codex-targeted-resume-edits.md), and [modular Career Profile](0004-modular-career-profile.md). Current source inspection confirms the native-owned edit queue and atomic persistence pattern; its present Codex adapter selects a default model and consumes final text rather than exposing the rich import activity specified here.
- Product wording deliberately distinguishes an opportunity's Job from an Import run and from a Profile work-experience entry. Durable means navigation-independent execution and persistent recovery state; it does not promise uninterrupted inference after process termination.
