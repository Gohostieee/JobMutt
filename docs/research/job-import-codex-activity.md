# Job import, Codex activity, and durable native execution

Research date: **2026-10-27** (America/New_York). Research only; this document is input to a separate local specification. No application implementation, package installation, inference run, or issue publication was performed.

**Recommendation:** Make Jobs the landing destination, with a compact Import job dialog. Use a native, bounded HTTP retriever to capture the submitted page, then a separate text-only Codex extraction turn over that captured evidence. Persist job records, import attempts, normalized activity, and publication receipts in Rust. Render activity with the existing shadcn/Radix vocabulary, preferably the current shadcn Trace patterns. Keep resume editing's tool restrictions intact. These are design recommendations, not descriptions of shipped behavior.

## Evidence and version boundaries

Statements labeled **Observed** describe inspected source or a local read-only probe. Statements labeled **Recommendation** describe proposed behavior. **Open risk** identifies something documentation or source inspection did not establish. External citations are official documentation, first-party source, or the publisher of the relevant schema/security/accessibility guidance.

**Observed local probe:** `Get-Command codex` resolved `C:\Users\jerry\AppData\Local\Programs\OpenAI\Codex\bin\codex.exe`; `codex --version` returned `codex-cli 0.164.0`. `codex app-server generate-ts --out <OS-temp-directory>` generated protocol types without starting inference. The generated `Model`, `TurnStartParams`, `ThreadItem`, `MessagePhase`, history-list, usage, and error types were inspected. `generate-ts --help` documents `--experimental` for including gated methods/fields. This is a local binary observation, not proof of account access or successful provider execution. The official documentation likewise says generated schemas match the binary that generated them. [Codex protocol/schema generation][codex-doc]

First-party source snapshots used below:

| Repository | Inspected revision | Boundary |
| --- | --- | --- |
| OpenAI Codex | `fab1a5754558ec90f27efa9b3bc4a1159802bc03` | Source snapshot, not an assertion that the installed executable was built from this exact commit. [Commit][codex-commit] |
| Vercel AI Elements | `ca8be600bfd01b3131f9bf6134b51602a71f4374` | Existing Elements implementation and license. [Commit][elements-commit] |
| shadcn/ui | `96da9cc7f1aa10580a3741664e2a77c721206c00` | Current Radix Trace source and license. [Commit][shadcn-commit] |
| assistant-ui | `8a280e0af3191950f84fe283cdc17303a54a66c7` | Package manifest and license. [Commit][aui-commit] |
| CopilotKit | `6bc87e7f37229b558c7507ed8eaab90569a85995` | React core manifest and OSS license. [Commit][copilot-commit] |
| AG-UI | `10c5dc27ea2d52600b82788983d22610b14ee227` | Protocol package and license. [Commit][agui-commit] |
| A2UI | `abdd66beede058f620f9d14ac053b70d150d421a` | License snapshot; current docs link to the a2ui-project organization. [Commit][a2ui-commit], [official overview][a2ui-overview] |

**Open risk:** Documentation and source are evolving independently of local installation. For example, the documentation's overview of user questions mentions timeout behavior, while the inspected source's `ToolRequestUserInputParams` marks `autoResolutionMs` deprecated and adds `isBlocking`. The inspected `MessagePhase` explicitly warns that providers do not emit phases consistently. Generate bindings from the selected executable, include experimental bindings only when intentionally using them, and test the actual emitted envelopes before locking a spec to newer examples. [Question schema][codex-question], [phase schema][codex-phase]

## 1. Existing seams to preserve

**Observed:** The frontend uses React 19, Tailwind 4, shadcn/Radix, Zod, and Tauri 2; `components.json` selects `radix-nova`, client-side TSX, semantic CSS variables, and existing `@/components/ui` aliases. The Rust manifest already includes JSON Schema validation, UUIDs, timestamps, and temporary-file support; it does not currently declare a native HTTP client. [Frontend manifest](../../package.json), [component configuration](../../components.json), [CSS](../../src/index.css), [Rust manifest](../../src-tauri/Cargo.toml)

**Observed:** `codex.rs` launches supervised JSONL stdio app-server processes. It disables shell/execution, browsing, apps/plugins/hooks, multi-agent and other tools, disables configured MCP servers for the edit thread, uses ephemeral text-only turns, selects the catalog default model (or first entry), requests schema-constrained output, and consumes completed agent messages rather than publishing streaming activity. Its generation deadline is 300 seconds. `approvalPolicy: never` accompanies these separate restrictions; it is not itself a substitute for removing tool capabilities. [Runner and process configuration](../../src-tauri/src/codex.rs)

**Observed:** `edit_jobs.rs` owns durable queue ordering, operation identity checks, provider thread/turn IDs, retries, cancellation, validation, saving journals, and restart reconciliation. Records are written through a temporary file, synced, then persisted. On startup, queued work remains queued; previously active work becomes interrupted unless a saving journal matches the already saved result. A native worker in `lib.rs` owns processing independently of mounted React pages. [Native jobs](../../src-tauri/src/edit_jobs.rs), [worker](../../src-tauri/src/lib.rs)

**Observed:** The public frontend boundary is `EditService`; browser preview explicitly cannot run local native Codex. The navigation test uses a simulated service, while `verify-native.mjs` is a separate Windows executable/WebView2 harness. Those sources provide extension points, not current acceptance evidence for job import. [Adapter](../../src/resume/edit-service.ts), [navigation test](../../tests/edit-workflow.test.tsx), [native harness](../../scripts/verify-native.mjs)

**Recommendation:** Add job-import domain types/services alongside resume editing. Reuse the proven native ownership, supervision, validation, and publication concepts without turning `EditJob` into a record for unrelated domains or changing resume-edit permissions. Keep existing resume/profile destinations reachable when changing the landing page. The project's existing issue documents are local Markdown; this research does not create or publish a new issue. [Existing local tracker](../issues/0003-codex-targeted-resume-edits.md)

## 2. Codex contract: selection, output, and truthful activity

### Model and effort selection

**Observed protocol:** `model/list` is paginated (`cursor`, `limit`, `includeHidden`). Model entries distinguish `id` and `model`, and provide `displayName`, `isDefault`, `defaultReasoningEffort`, and `supportedReasoningEfforts` with descriptions. The generated effort type is a string, not a permanent list of levels. [List params][codex-model-list], [model schema][codex-model], [effort type][codex-effort]

**Recommendation:** Load every catalog page from the native connection, exclude hidden entries for the normal picker, and use the returned supported efforts for the selected model. Initialize from the returned default; remember preferences only while they remain valid. Treat picker identity and the model execution identifier as separate fields. Persist the requested model/effort on acceptance, and pass explicit `model` and `effort` to `turn/start`. Revalidate before execution; a removed selection needs an actionable error, not a silent substitution. Empty catalogs, missing defaults, authentication failure, and unsupported efforts need explicit states. Do not assume that any named model or effort is available to this account. [Official catalog guidance][codex-doc], [turn params][codex-turn-start]

**Observed protocol:** `turn/start` accepts model, effort, summary, policy overrides, and `outputSchema`; the schema constrains the final assistant message. Its model/effort overrides can carry into subsequent turns. [Turn params][codex-turn-start]

**Recommendation:** Give each extraction attempt its own thread, so settings/history do not bleed between unrelated jobs. Request `summary: auto` when supported, with an explicit capability/error fallback. Do not retry by silently dropping the selected effort or output schema. Summary availability is not listed as an effort capability, so do not infer it from the effort picker.

### Reasoning summaries are not hidden chain of thought

**Observed:** OpenAI's reasoning guide distinguishes summaries from raw reasoning tokens, which it does not expose through the Responses API. App-server separately defines summary deltas and raw reasoning deltas when supported by a model/provider. Its presence in the protocol is not a promise that a particular account/model will emit it. [Reasoning summaries][reasoning-guide], [app-server events][codex-doc]

**Recommendation:** Render only provider-supplied summaries as **Reasoning summary**. Never invent thoughts, ask for private chain of thought, or claim that a summary is the full internal reasoning trace. Do not request, persist, or display raw reasoning content. If no summary arrives, show the real execution state and elapsed time, with no fabricated transcript. Distinguish native activity (fetching, validating, saving) from Codex commentary and summaries.

### Event mapping

The protocol provides the following inputs. The proposed UI interpretations in the right column are recommendations, not additional protocol guarantees.

| Protocol input and primary source | Recommended handling |
| --- | --- |
| `turn/started`, `turn/completed`; terminal statuses include completed, interrupted, failed. [Turn][codex-turn], [completion envelope][codex-turn-completed] | Update only the correlated run. Turn completion means provider work finished; JobMutt still validates and saves. |
| `item/started`, `item/completed` carry typed items. Completion carries `threadId`, `turnId`, item and timestamp. [Item schema][codex-item], [completion envelope][codex-item-completed] | One stable row per item. Replace accumulated draft data with the authoritative completed item; do not append completed text a second time. |
| `item/agentMessage/delta` carries thread/turn/item IDs and appended text. Completed `agentMessage` includes nullable phase. [Delta][codex-agent-delta], [item][codex-item], [phase][codex-phase] | Display commentary separately from result data. `partial_answer` is not final. Phase can be unknown until item completion or remain absent. |
| `item/reasoning/summaryTextDelta` includes `summaryIndex`; `summaryPartAdded` marks sections. [Text delta][codex-summary-delta], [section event][codex-summary-part] | Accumulate by item plus summary index; preserve boundaries and order. Show the latest actual summary above the expandable history. |
| Plans and tool types are part of the item union; `webSearch` describes provider search/open/find actions. [Items][codex-item], [web-search item][codex-web-item] | Render only actual events. A search action or URL by itself is not captured source text or proof that a fact was retrieved. |
| `thread/tokenUsage/updated` carries thread/turn IDs and usage; usage includes `total`, `last`, optional context window, and token categories. [Usage envelope][codex-usage-event], [usage][codex-usage], [breakdown][codex-token-breakdown] | Optional diagnostics with correct scope; replace snapshots rather than summing repeats. Tokens measure usage, not task completion or dollar cost. |
| `error` carries `willRetry` as well as thread/turn/error data. [Error envelope][codex-error] | Show provider retrying as transient activity when indicated. Do not declare final failure until terminal evidence or local transport/deadline failure. |
| JSON-RPC responses echo request IDs; notifications and server requests have different shapes. [Protocol][codex-doc] | Separate RPC responses, server requests, and notifications before dispatching; retain request correlation independently of event correlation. |

**Recommendation:** Use a native adapter with envelope-specific decoders. `turn/completed` has its turn ID inside `turn.id`; not every event has a top-level `turnId`. Do not route events to whichever job is currently on screen. Normalize to `(runId, attemptId, providerThreadId, providerTurnId, itemId, summaryIndex)` as applicable. Buffer early events received before the `turn/start` response, then bind them to the attempt. Uncorrelated late events may be logged safely but must not update another run. [Completion envelope][codex-turn-completed], [existing RPC buffering](../../src-tauri/src/codex.rs)

### Tools, approvals, and questions

**Observed:** Approval requests, permission requests, MCP elicitations, and dynamic-tool requests are bidirectional JSON-RPC exchanges. Request IDs must be answered; `serverRequest/resolved` clears pending requests. User questions carry thread/turn/item correlation. Dynamic tools are experimental. [Approvals and dynamic tools][codex-doc], [question schema][codex-question], [resolution schema][codex-request-resolved]

**Recommendation for the first slice:** Native retrieval occurs before the Codex turn. Keep that turn tool-free. Explicitly decline/reject unexpected tool or permission requests through a version-correct response and terminate the attempt safely; never leave a spinner waiting forever. Do not expose shell execution, `thread/shellCommand`, filesystem methods, process-spawn methods, general MCP tools, or approval controls as a way to fetch a job page. The official protocol describes `thread/shellCommand` as running outside the thread sandbox. [API overview][codex-doc]

**Recommendation for a future interactive version:** Persist a question's request ID, attempt, options, and pending/resolved state. Show **Needs your input** across navigation; validate that the same live request still exists before answering. Treat stale responses after restart as expired. Honor the installed protocol's blocking semantics; do not implement a guessed timeout auto-accept policy. Approvals authorize a specific pending action, not a general grant to the agent.

### Final output and partial results

**Recommendation:** Use a versioned closed JSON schema with explicit nullable fields, bounded arrays/strings, source references, unknowns, and conflicts. Stream commentary/summaries for activity, not the incomplete final JSON into authoritative job fields. On `turn/completed: completed`, parse a complete final candidate, validate JSON Schema and native semantic rules, verify evidence references against the captured source, and only then publish. Schema validity does not prove truth. [Schema-constrained final message][codex-turn-start], [existing native validation](../../src-tauri/src/edit_jobs.rs)

**Recommendation:** Prefer an explicitly completed `final_answer` item. For older phase-less providers, use a documented compatibility rule tied to the completed turn and complete schema-valid message; reject ambiguous competing candidates. Never concatenate commentary with JSON, strip arbitrary surrounding prose to force acceptance, or accept an interrupted/truncated answer. Preserve diagnostics and source capture so retry does not require guessing what happened. A provisional preview, if added, must remain labeled incomplete and must never overwrite the saved record.

## 3. Native persistence and execution ownership

**Recommendation:** Separate these application-owned records:

| Record | Proposed contents and purpose |
| --- | --- |
| `JobRecord` | Stable user-facing ID, schema version, revision, canonical/source identity, validated facts, provenance, conflicts, user corrections, imported/updated timestamps, import status. The landing page lists these records, including pending imports. |
| `ImportRun` | Immutable submitted URL/paste, operation ID, request hash, job ID, requested model/effort, attempt ID, retry parent, state, timestamps, cancellation intent, provider IDs, source snapshot reference, candidate reference, error classification, publication receipt. |
| `SourceSnapshot` | Actual requested/final URL, redirect chain, retrieval status/time, content hash, bounded readable text and selected structured data, stable block/node locators, extraction/truncation metadata. Store snapshots independently of model prose. |
| `RunEvent` | Schema version, run/attempt IDs, monotonic sequence, event kind, provider correlation, observed/provider timestamps, bounded payload, omission/truncation markers. Native events and Codex events have explicit origins. |
| `ActivitySnapshot` | Latest durable state and item projections, checkpoint cursor, retained cursor floor, pending questions, latest summary, terminal outcome. Lets a returning page render without replaying all deltas. |

**Recommendation:** Accept and persist the run before acknowledging submission. Keep execution in a native worker; React owns subscriptions and presentation. Unmounting a route or closing the import dialog detaches the view, not the run. Use command queries for snapshots and an ordered Tauri channel or small invalidation events for live updates. Tauri documents channels as ordered streaming transport, whereas its general event system is intended for small messages and is not optimized for high throughput. Neither transport is documented as an application-owned durable job journal. [Tauri channels/events][tauri-streams], [existing worker](../../src-tauri/src/lib.rs)

### Navigation, disconnection, and process exit are different

**Observed:** Windows process supervision in the current runner uses `KILL_ON_JOB_CLOSE`; dropping the RPC kills/waits for its child. Native startup reconciles previously active jobs as interrupted. These mechanisms support work across page navigation and recovery after exit, not uninterrupted execution with JobMutt closed. [Process supervisor](../../src-tauri/src/codex.rs), [startup recovery](../../src-tauri/src/edit_jobs.rs)

**Observed protocol:** Persistent threads have read/resume/history APIs; ephemeral threads are explicitly not materialized on disk. `thread/read` is not resumption or subscription. Turn listing defaults to descending order, item listing to ascending; item anchors are exclusive and require a turn ID, while opaque cursors continue pagination. History APIs concern stored items/turns, not a promised replay of every live delta. [Thread schema][codex-thread], [read params][codex-thread-read], [turn-list params][codex-turns-list], [item-list params][codex-items-list]

**Recommendation:** Keep ephemeral Codex threads for the initial one-shot extraction, while persisting all accepted input/evidence, final output, and bounded activity in JobMutt. This preserves the existing runner's isolation and avoids depending on provider history for the job record. On subprocess disconnect or app exit, mark unfinished attempts interrupted/unknown and offer an explicit new attempt over the preserved snapshot. Do not promise to reconnect to an ephemeral thread. If persistent Codex threads are later required, treat history as an additional reconciliation source and disclose its separate retention; do not read Codex's private rollout files directly.

**Open risk:** The documentation does not establish exactly-once turn creation or resumable replay of every notification across a dropped connection. An acceptance response can be lost after work starts. Never blindly resend `turn/start` in that situation. Reconcile a persistent thread if supported, otherwise record an uncertain interrupted attempt. Restarting work is a new attempt that can consume more provider usage. Execution after full process exit would require a separately managed service/helper, authentication/lifecycle design, and native acceptance tests; it is a separate scope decision.

### Required invariants and race handling

All rules below are **recommendations**, informed by the existing native journal and cancellation/publication gate. [Current implementation](../../src-tauri/src/edit_jobs.rs)

1. **Idempotent acceptance:** Repeating an operation ID with identical normalized input returns the same run. Different input under that ID fails. The hash covers URL/paste, model/effort, schema/prompt versions, and options. URL deduplication is separate from operation idempotence; a deliberate refresh is allowed.
2. **Attempt ownership:** One worker lease/generation owns an attempt. Persist that generation; late events or results from a superseded attempt cannot change the current job. A retry has its own ID, provider IDs, events, and `retryOf` relationship.
3. **Cancellation gate:** Persist cancellation intent and block publication before requesting provider interrupt/terminating retrieval. Stop queued work immediately. A late complete answer cannot revive a cancelled run. If publication already committed, return the saved outcome rather than falsely claiming that nothing was saved.
4. **Atomic publication:** Save a validated candidate and intended job revision in a durable saving journal; compare-and-swap against the prior revision; commit a receipt keyed by run/attempt. Repeated reconciliation must not create a duplicate job or overwrite user edits. On restart, inspect the receipt/result before marking a saving run interrupted. Two file renames are not a transaction; use a recovery journal or one database transaction.
5. **Result isolation:** Validation failure or source failure leaves any prior job revision intact. A fresh failed import may retain a failed/pending job shell, without inventing extracted facts. Disk-full or journal failure stops acceptance/publication and is visible in the UI.
6. **No automatic spending on recovery:** Replay stored activity and finish a proven already-committed publication without a new Codex turn. Interrupted extraction needs a deliberate retry policy; do not repeatedly restart it whenever a page mounts.
7. **Bounded work:** Limit concurrent imports, queue length, HTTP bytes/time/redirects, protocol-line bytes, per-item text, event retention, and total stored snapshots. These are configurable product limits, not measured optimal values.

### Cursors, retention, and unknown events

**Recommendation:** Offer a snapshot-plus-cursor contract and `listEvents(afterSeq, limit)` from native storage. Either subscribe first and buffer while loading the snapshot, or query after its committed watermark and let the native service replay before switching to live delivery. Deduplicate by sequence, apply in order, and request missing events on a gap. Ignore events already covered by the snapshot. If a requested cursor is below retention, return an explicit gap and a newer snapshot; do not fabricate missing activity or endlessly retry an expired cursor.

**Recommendation:** Persist terminal transitions, completed item snapshots, approvals/questions, source receipts, and publication outcomes immediately. Coalesce text deltas on a bounded cadence and at item/turn boundaries. Separate retained completed text from discardable transport chunks. Keep a checkpoint and explicit truncation/omission markers; page older activity instead of mounting every row. A crash can lose a small buffered live tail: disclose incomplete activity while preserving the durable run outcome. Stronger per-delta durability is possible but needs measured write behavior, not a claimed performance score.

**Recommendation:** Unknown provider notifications become a bounded **Additional Codex activity** row with safe metadata, or a diagnostic counter if they have no useful UI. Do not crash deserialization or render raw HTML/opaque payloads. Unknown permission/tool requests fail closed; an unknown notification is not itself a reason to grant capabilities. Redact secrets and authentication material, avoid persisting raw stderr, and keep source text out of routine diagnostic logs. The current runner already drains stderr without storing it; extending activity must preserve that boundary. [Runner diagnostics](../../src-tauri/src/codex.rs)

## 4. Retrieval grounded in the submitted page

### Native retrieval versus Codex browsing

| Approach | Evidence and implications | Recommendation |
| --- | --- | --- |
| Managed Rust HTTP retrieval, then text-only extraction | A Rust client such as reqwest exposes redirect policy, timeouts, TLS and DNS configuration. Fetching still requires an HTML/text/structured-data extraction layer; the HTTP client does not execute a website's JavaScript. [Redirect policy][reqwest-redirect], [client builder][reqwest-client] | First slice. Capture exactly what the model sees, keep permissions narrow, make failures deterministic, and expose a paste path. Adding a client/parser is implementation work, not completed by this research. |
| Codex built-in browsing | Codex exposes `webSearch` items/actions; that is an activity interface, not a guarantee of complete page text or coverage for every submitted site. Existing resume execution explicitly disables it. [Search item][codex-web-item], [current runner](../../src-tauri/src/codex.rs) | Consider later in a separate retrieval policy. Require captured evidence and URL constraints; do not weaken resume editing or grant shell/network broadly. Cached snippets alone cannot establish a comprehensive current job description. |
| Client-executed bounded fetch tool | App-server has experimental dynamic-tool calls with client responses. [Dynamic-tool protocol][codex-doc] | Later option for agent-directed follow-up retrieval. Still use the native URL validator, quotas, source receipts and no shell. Adds protocol/approval/recovery complexity without being necessary for one URL. |

### Proposed practical pipeline

All steps are **recommendations**. Schema rationale follows the official JobPosting definitions and Google's publisher guidance; neither requires an importer to reject a useful posting merely because it lacks search-eligibility fields. [JobPosting][job-schema], [Google job structured data][google-jobs]

1. Accept the URL/model/effort as a durable run. Validate the public URL before any request. Fetch it with a normal identifiable HTTP client, bounded redirects/time/decoded body size, and capture status, final URL, timestamp and body hash.
2. Parse `application/ld+json` blocks without executing scripts. Handle an object, arrays, `@graph`, and type arrays. Select JobPosting candidates, preserve original nodes and JSON pointers, and bound nesting/node counts. Do not dereference arbitrary remote JSON-LD contexts. Relative references may be resolved only against the captured final page URL.
3. Extract readable listing text while retaining headings, lists, and source block IDs. Remove navigation, script/style and unrelated page chrome without discarding the job description. Preserve sanitized text from a structured HTML description as its own evidence. Label extracted text as server-returned content; it was not browser-rendered or visually verified.
4. Match the listing's job identifier/URL/title to a single candidate. If several plausible postings remain, persist **Needs listing selection** and let the user choose; never merge several jobs' salary, title and requirements. A search/results URL can instead request the individual listing URL.
5. Send the selected structured node plus bounded readable content to Codex as untrusted data, with source IDs and an extraction schema. Instructions demand only supported facts, explicit unknowns, source references, and disagreements. The URL alone is insufficient input to a tool-free model.
6. Validate the complete returned object and cited spans/pointers. Save a useful partial fact set with explicit missing fields if the source is sparse; distinguish that from malformed/truncated model output. Publish only after the native journal commits. Retain source/extraction versions and a completeness warning if input was truncated.

### Expected failure and fallback behavior

These are **recommended product behaviors**, not claims of tested site coverage. Google explicitly documents that expired listings may remain accessible or return 404/410 and that structured data may remain stale; a 200 response alone therefore cannot establish an open vacancy. [Expired job guidance][google-jobs]

| Situation | Proposed behavior |
| --- | --- |
| JavaScript shell, empty body, login page, consent gate, or bot challenge | Show **Could not read the listing** with the observed reason. Offer Open original page and **Paste job description**. Do not summarize the login/challenge as a job or automatically launch a browser automation stack. |
| 401/403 | Classify as access denied; no credential/cookie harvesting or bypass attempts. Preserve URL and allow explicit paste. |
| 404/410 | Report missing/removed source. An existing imported record remains an historical snapshot; do not erase it or invent the last listing content. |
| 429, timeout, transient 5xx | Bounded retry with backoff; expose the retry state and preserve source/run identity. Stop at a configured cap. |
| Expiration text or past `validThrough` | Preserve available details with **Expired / possibly closed** evidence; conflicts remain visible. Do not label a vacancy definitely open because its page loads. |
| Several jobs or contradictory JSON-LD and visible text | Require selection for identity ambiguity; retain field-level conflicts for a selected listing. Never silently choose whichever salary looks better. |
| Non-HTML download or unsupported content type | Explain unsupported format and offer paste; do not execute/download-open arbitrary content. |
| Explicit pasted text | Store a separate user-provided source snapshot and its capture time. Associate the submitted URL as context, not as proof that the text was fetched from that URL. Mark source verification accordingly. |

### Public URL and redirect controls

**Observed guidance:** OWASP identifies redirects and DNS rebinding as ways to bypass URL checks and recommends connection-time destination validation. Reqwest provides redirect policy controls and configurable resolution rather than an importer-specific SSRF policy. [OWASP SSRF guidance][owasp-ssrf], [reqwest client][reqwest-client]

**Recommendation:** Prefer HTTPS; allow HTTP only by an explicit product policy. Reject userinfo, local file/data/javascript schemes, localhost names, non-public IP destinations, loopback/link-local/private/unspecified/multicast ranges in IPv4 and IPv6, and unusual ports for the first slice. Validate every redirect and every resolved destination, bind the connection to a validated address while preserving hostname/TLS verification, and avoid a second unchecked resolution. Apply the same rule to retries, proxy routing, and any follow-up fetch. Disable automatic redirects initially and follow them manually under this policy. Do not forward cookies or credentials across origins, inherit browser sessions, ignore certificate errors, or route an untrusted URL into a shell command.

**Recommendation:** Do not auto-fetch logos, images, scripts, apply links, or all links on the page. Treat canonical/apply URLs as untrusted metadata until independently validated; a canonical tag must not replace the actual retrieval receipt. Strip only explicitly recognized tracking parameters for deduplication, preserve identity parameters, and retain the submitted URL. Use the provider's job identifier plus organization/final URL as corroborating identity, not title/company alone.

**Open risks:** No importer or destination resolver was built or exercised. DNS pinning, decompression limits, proxies, anti-bot behavior, content truncation, site terms, and native TLS/HTML parsing choices require implementation review and fixtures. No universal retrieval success rate or named-site compatibility is established here.

## 5. Job fact model and provenance

**Observed standards:** JobPosting includes employment, organization, location, responsibilities, qualifications, experience, education, skills, benefits and compensation properties. Schema.org separates bonus/commission text from base salary and estimated salary; MonetaryAmount/QuantitativeValue support amounts/ranges, currency and units. [JobPosting][job-schema], [money][money-schema], [quantity][quantity-schema], [estimated salary][estimated-salary]

**Recommendation:** Model a field as a value plus evidence and quality state, rather than just a plausible string. A proposed common shape is `value | null`, `status: stated | normalized | inferred | unknown | conflicted`, `sourceRefs[]`, `rawText`, and optional alternatives/normalization notes. Do not show numerical confidence scores without calibration. Keep user corrections separate from imported assertions so a refresh cannot silently replace them.

| Fact group | Proposed representation and truthfulness rules |
| --- | --- |
| Identity | Title, company/hiring organization, agency versus employer if stated, requisition/provider ID, source/apply URL, department, employment types, seniority. Preserve source labels; do not infer seniority solely from salary. |
| Overview | A concise evidence-backed summary; responsibilities, required and preferred qualifications separately; skills, experience thresholds, education, certifications, languages, schedule/hours, travel, contract term. Summaries must retain qualifiers such as preferred, equivalent experience, and up to. |
| Location | Multiple locations with original text and optional structured address; remote/hybrid/on-site as stated; applicant eligibility geography, timezone, travel and relocation separately. A remote role can still have geographic restrictions. Google's guidance distinguishes `jobLocationType` and `applicantLocationRequirements`. [Remote job guidance][google-jobs] |
| Compensation | An array of components/ranges, with exact decimal value/min/max, currency, unit, raw label/text, type (base, bonus, commission, equity, total, estimate, unknown), employer/third-party attribution, applicable location/level and evidence. Preserve multiple region-dependent ranges and open-ended limits. |
| Dates | Original posted value/text, normalized date or datetime only when supported, precision, timezone if present, relative-date anchor and approximation status; expiration/closing date independently. `importedAt` is JobMutt's own UTC receipt, never a substitute for posted date. |
| Additional details | Benefits, visa/work authorization/sponsorship, clearance, application process/deadline, interview details, equipment, union/EEO/accessibility statements where supplied. Add bounded labeled details with evidence so uncommon but useful facts survive the fixed schema. |
| Completeness | Explicit missing fields, source-access limitations, truncation warnings, conflicts and extraction version. Unknown salary/date is a valid extraction outcome, not a reason to fabricate one. |

**Salary semantics:** Google defines `baseSalary` as the employer-provided actual base salary, with case-sensitive HOUR/DAY/WEEK/MONTH/YEAR units and min/max for ranges. [Google salary guidance][google-jobs] **Recommendation:** Never annualize without explicit user-visible assumptions, interpret a bare `$` as USD without support, confuse bonus-inclusive compensation with base, or treat an external salary estimate as an employer promise. Preserve `competitive`, `DOE`, `up to`, and ambiguous periods as raw text with unknown numeric parts. Validate nonnegative values and min <= max only when units/currencies/components are comparable.

**Date semantics:** `datePosted` is a publication date and can be a Date or DateTime; `validThrough` is a separate validity boundary. [Posted-date definition][posted-schema], [validity definition][valid-schema] **Recommendation:** Preserve date-only precision; do not append midnight UTC then shift the displayed calendar day. Keep `3 days ago` anchored to the captured page's retrieval date/time and timezone if known. If normalized, mark it approximate and retain the original phrase; `30+ days ago` is a bound, not an exact date. Reposted/updated dates should remain separately labeled. Do not turn uncertain relative dates into falsely precise timestamps.

**Recommendation for evidence:** Source IDs resolve to immutable content hashes, retrieval/paste metadata, and exact text block spans or JSON pointers. Validate that a referenced quote exists in the selected source snapshot. Small exact evidence snippets support facts; reasoning summaries and tool statuses do not. A displayed fact can have multiple disagreeing assertions. Prefer explicitly attributable listing content for its own job over generic metadata, but preserve discrepancies for review rather than declaring either JSON-LD or visible text universally authoritative. Check that title/company and all source references belong to the selected posting.

## 6. First-party React UI options

### What each layer supplies

**Observed:** AI Elements/shadcn patterns are presentation compositions; assistant-ui adds React runtime/state integration; AG-UI is an event protocol; A2UI describes agent-generated UI as data. Those categories are not interchangeable with a native execution queue or publication journal. [shadcn patterns][shadcn-elements], [assistant-ui architecture][aui-architecture], [AG-UI events][agui-events], [A2UI overview][a2ui-overview]

| Option | Verified capability and dependencies | Fit and migration cost (recommendation) |
| --- | --- | --- |
| Existing AI SDK Elements | Reasoning is collapsible; Chain of Thought composes steps; Tool accepts AI SDK tool-part types; Task composes workflow details; Sources lists links; Model Selector is a searchable command palette. Source imports include shadcn/Radix, Lucide and React; Reasoning imports Streamdown plus code/math/diagram/CJK plugins; Tool uses AI SDK types and CodeBlock. [Reasoning][elements-reasoning], [steps][elements-chain], [tool][elements-tool], [task][elements-task], [sources][elements-sources], [selector][elements-selector], [source imports][elements-source] | Useful references, but do not adopt the whole suite for this import. Map native events explicitly; examples using `useChat` do not require moving Codex execution into AI SDK. Copying these files makes JobMutt responsible for their upkeep and dependency/license notices. |
| Current shadcn AI Elements / Trace | October 2026 docs introduce Trace and copyable AI patterns. Reasoning/Tool/Task/Sources/Chain of Thought are composed from existing primitives; the current selector uses a DropdownMenu radio group rather than the old command dialog. Trace's Radix source uses React, `cn`, and Collapsible and includes reduced-motion styling. [Announcement/migration][shadcn-changelog], [patterns][shadcn-elements], [Trace source][shadcn-trace-source], [reasoning][shadcn-reasoning], [selector][shadcn-selector] | Best match. Add a small activity wrapper using this repo's Radix style and native event types. No chat provider or AI SDK transport is needed just to render Trace lines. Exact registry dependencies and icon substitution must be inspected when installing. |
| assistant-ui ExternalStoreRuntime | `useExternalStoreRuntime` accepts externally owned messages, conversion and callbacks, including cancellation; features depend on supplied handlers. Its architecture distinguishes internal LocalRuntime state from externally owned state and optional hosted persistence. [External store][aui-external], [architecture][aui-architecture] | Viable if imports grow into a multi-turn assistant conversation. Keep native state authoritative and translate snapshots/events into message parts. Adds runtime/provider trees, ID/status conversion and thread synchronization; it does not replace run recovery. Avoid a LocalRuntime-owned in-memory generation loop for required native durability. |
| assistant-ui Tool UI | Toolkits with renderers are the current API; the older `makeAssistantToolUI`/`useAssistantToolUI` family is deprecated. Rendering can attach to tools that execute elsewhere. [Tools API][aui-tools-api], [Tool UI][aui-tool-ui] | Useful for rich future tool interactions. Register a renderer for already executed native tools; do not accidentally expose a second frontend executor. Current import has no model tools and gains little from adopting the tool runtime first. |
| CopilotKit + AG-UI | CopilotKit supplies React integration and a runtime/backend path; supported self-managed agents exist, while its documented direct development connection is not a supported production shortcut. AG-UI defines run/text/tool/state/activity events with snapshots/deltas. [Copilot runtime][copilot-runtime], [AG-UI events][agui-events] | Substantial adapter work: translate JSON-RPC items/requests into AG-UI, preserve native correlation/cursors, and add the runtime or implement secured self-managed integration. Consider for a broader multi-provider agent platform, not as a dependency to display this one import. |
| A2UI | Declarative component descriptions, separate bound data and streamed surface updates, rendered by a client catalog. [Overview][a2ui-overview], [renderers][a2ui-renderers] | Low fit for a fixed job/detail/activity surface. Requires catalog, renderer and action lifecycle plus protocol adaptation; it supplies neither extracted-job truth nor Rust persistence. Do not give the model control over arbitrary UI/code merely to show progress. |
| Small shadcn timeline plus Markdown | Can compose existing primitives and render plain summary text. Streamdown is a dedicated React streaming-Markdown renderer; react-markdown is a general Markdown renderer with default security guidance. [Streamdown][streamdown-doc], [react-markdown security][react-markdown] | Lowest coupling. Start with plain text for short activity; use a minimal Streamdown configuration only where streaming Markdown improves readability. Do not render final extraction JSON as chat. Preserve this wrapper if a richer runtime is adopted later. |

**Time-sensitive finding:** The current `elements.ai-sdk.dev` component pages announce deprecation at the end of November 2026 and a move to shadcn/ui. shadcn says installed copied components keep working and documents rebuilding wrappers while retaining exports/props. This is an announced migration, not evidence that existing copied code has stopped functioning. [Current banner][elements-reasoning], [migration explanation][shadcn-changelog]

### Licensing and compatibility

These are source/manifest observations, not a transitive license audit or an installation/build result.

| Candidate | License and declared compatibility | Dependency/coupling consequence |
| --- | --- | --- |
| AI Elements repository | Apache-2.0. [License][elements-license] | Do not label older copied Elements source MIT merely because it uses shadcn. Its workspace manifest runs React 19, but is not a published package peer-compatibility promise. [Manifest][elements-package] |
| shadcn/ui | MIT; official v4 guidance states React 19/Tailwind 4 support. [License][shadcn-license], [v4 guidance][shadcn-v4] | Already aligned with this repo's stack. Trace and chosen primitives still need the actual `radix-nova` registry output and native visual checks. |
| `@assistant-ui/react` inspected manifest | MIT, version 0.15.31, React/ReactDOM `^18 || ^19`. [Manifest][aui-package], [license][aui-license] | Dependencies include core/store/tap, Zustand, Radix, Zod, assistant-stream and assistant-cloud. A declared cloud package dependency does not mean the external-store runtime requires purchasing/using hosted cloud. Tailwind integration still depends on chosen copied components/theme. |
| `@copilotkit/react-core` inspected manifest | MIT, version 1.81.0; React 18/19 peer range. [Manifest][copilot-package], [license][copilot-license] | Adds AG-UI client/core, several CopilotKit packages/renderers, RxJS and UI/Markdown dependencies. React peer support alone does not establish native WebView/Tailwind theme compatibility. |
| `@ag-ui/core` inspected manifest | MIT, version 1.0.3, Zod 3/4 peer range. [Manifest][agui-package], [license][agui-license] | Protocol/core types, not a React timeline or database. |
| A2UI inspected repository | Apache-2.0. [License][a2ui-license] | Renderer/package selection has its own dependency and compatibility checks; this research does not certify every renderer's React 19/Tailwind 4 support. |
| Streamdown inspected manifest | Apache-2.0, version 2.7.1; React/ReactDOM 18/19 peers. [Manifest][streamdown-package], [license][streamdown-license] | Includes Markdown/parser/sanitization packages; optional plugins are separate. Tailwind 4 needs the documented `@source` entry for installed output. [Setup][streamdown-setup] |
| react-markdown inspected manifest | MIT, version 10.1.0; React >=18 peer range. [Manifest][react-markdown-package] | An alternative for completed Markdown; default security can be weakened by plugins/custom URL transforms. [Security guidance][react-markdown] |

**Recommendation:** Use an application-owned `ImportActivity` interface over native events and a small Radix/Trace presentation. Bring in only necessary primitives and, if useful, base Streamdown without math/Mermaid/code plugins. This keeps the domain and event journal independent of AI SDK `UIMessage`, assistant-ui message repositories, or AG-UI state. Future migration then changes the presentation adapter; adopting a chat runtime now would also require translating thread/message identities, cancellation, tool/approval states, history and source models. No bundle-size, latency, or performance ranking was measured.

## 7. Proposed UX

All layout and interaction choices in this section are **recommendations**.

- **Landing:** Jobs with one compact toolbar: Import job, search/filter, and a persistent activity indicator. Keep Resumes and Career Profile in navigation. Pending imports appear as stable cards/rows; preserve the submitted host until a validated title/company exists.
- **Import dialog:** Labeled URL field, Codex model and supported thinking effort, a brief connection/error state, and Import. Model/effort sit in one row when space permits and stack on narrow windows. Explicitly offer paste fallback, with no large permanent settings panel. Say that work continues while navigating and that closing the app may interrupt it.
- **After acceptance:** Close or allow closing the dialog and expose View activity for the stable job/run identity. Do not create a fresh run when the user opens it again. Repeated submission while acceptance is uncertain uses the same operation ID.
- **Job detail:** Title/company, salary, location/work arrangement, posted date and source first; then overview, responsibilities, requirements, benefits, application details and additional facts. Show unknowns and conflicts plainly. Separate imported date from posted date and preserve links to source evidence.
- **Activity detail:** Stable route or durable detail surface keyed by run, reachable from anywhere. Header shows state, requested model/effort, elapsed time and last update; disclose any reported reroute separately. Show the latest real summary/commentary, then expandable per-item history and sources. A collapsed summary must not imply that all underlying steps are complete.
- **Honest states:** Queued, retrieving, extracting, checking, saving, saved; or needs input, interrupted, cancelled, failed. Provider completion precedes saved. Native phase labels reflect actual transitions. No fake percent-complete, staged pretend searches, made-up token counters, or simulated reasoning animation.
- **Quiet streams:** With no new content, show elapsed time and last-event time, not fabricated text. A local heartbeat means the worker is reachable, not that the model is progressing. Keep cancellation available while it can still prevent publication.
- **Scroll:** Follow appended content only while the user is near the bottom and has not deliberately scrolled away. Pause following on user scroll/selection; show Jump to latest. Preserve expansion/scroll state per run; do not repeatedly reopen a section the user closed. Collapse old completed items and page history. The current shadcn reasoning pattern explicitly lets user-chosen open state override automatic behavior. [Reasoning pattern][shadcn-reasoning]
- **Accessible updates:** Announce state changes through a concise polite status region without moving focus; do not announce every token. Give error/actions meaningful text, expandable rows accessible names and `aria-expanded`, and complete keyboard interaction. Modal focus enters the dialog, remains contained, and returns appropriately; closing it never cancels accepted work. [W3C status guidance][wcag-status], [modal pattern][aria-dialog]
- **Motion and safety:** Respect reduced motion for spinners/shimmer, expansion and auto-scroll; use static status text as an alternative. Treat source and Markdown content as untrusted, sanitize/disable HTML, validate outbound links, and avoid auto-loading remote images. [W3C motion guidance][wcag-motion], [Markdown security][react-markdown]

## 8. First-slice boundary and acceptance questions for the spec

**Recommended first slice:** One submitted public job URL; native HTML/JobPosting capture with explicit paste recovery; live account-derived model/effort selection; one constrained Codex extraction over captured content; schema/evidence validation; durable native run/event/snapshot storage; atomic job publication; truthful activity across navigation; interrupted-run recovery after process exit; job-centric landing with existing resume/profile navigation preserved.

**Defer:** Browser automation/login sessions, arbitrary agent browsing, shell-based retrieval, multi-page crawling, agent-created UI, multi-agent research, a new chat protocol/runtime, and a service that continues executing after JobMutt fully exits. These are scope recommendations, not unsupported claims that the platforms cannot implement them.

**Recommended verification matrix for implementation:**

1. Fixture-driven native retrieval: valid/malformed/absent JobPosting; arrays/graphs/type arrays; repeated or multi-job nodes; JSON-LD versus text conflicts; sparse listing; relative dates; mixed currencies/units; regional salary ranges; long/decompressed body; unsupported content; expired/login/challenge pages; 403/404/410/429/5xx; redirects to private IPv4/IPv6 and DNS rebinding. Assert actual evidence bytes, not just a pretty result.
2. Protocol fixtures from the selected binary: multiple summary sections, absent summary/phase, commentary then final, complete item differing from streamed draft, provider retry errors, interleaved runs, late events, early completion, unknown notifications, unexpected requests, cancelled/incomplete schema output, token snapshots and transport disconnect. Verify bounded accumulation and no tool execution.
3. Persistence/race checks: duplicate acceptance, conflicting operation payloads, retry attempt identity, missing event ranges, retention gaps, event/snapshot cutover, cancel versus save, lost submit/turn acknowledgments, crash during saving, disk-full/corrupt records, and refresh versus manual user correction. Assert no duplicate publication and no automatic new inference on page mount/restart.
4. Frontend adapter and navigation checks: close dialog, switch jobs/resumes/profile, remount activity, reload snapshot, recover an off-page result, preserve scroll/manual expansion, and show source/unknown/conflict states. Simulation tests establish deterministic UI behavior, not live provider success. [Existing navigation test](../../tests/edit-workflow.test.tsx)
5. Real Windows acceptance using the existing native harness: actual model catalog, model/effort honored or explicit refusal, real summary event rendering if emitted, constrained final result, provider failure, cancellation, native persistence and relaunch recovery. Inspect real WebView2 layout, keyboard/focus, reduced motion, and restricted execution separately from source/schema checks. [Native harness](../../scripts/verify-native.mjs)

**Open decisions for the parent specification:** Choose retention/size/time/concurrency limits; whether sparse facts publish immediately or require review; how explicit expired listings are presented; canonical dedupe versus intentional refresh; and whether later requirements justify persistent Codex history or execution after app exit. The proposed first slice does not require resolving broader assistant/chat architecture first.

**Research limitations:** No package was installed and no UI, build, automated test, live Codex turn, or job-site extraction was run. The installed binary's generated types establish schema availability, not account/model availability or exact runtime event emission. HTTP coverage, model factual fidelity, source-span verification quality, native styling and dependency resolution remain implementation acceptance work. License checks cover the named first-party files/manifests, not all transitive packages. Some obsolete documentation paths failed; recommendations cite the working current pages/source rather than treating a search snippet or a failed fetch as evidence.

## Primary sources

Reference links below resolve the citations next to claims. Local repository links above point to the inspected primary implementation; upstream source links are pinned where available.

[codex-doc]: https://developers.openai.com/codex/app-server
[codex-commit]: https://github.com/openai/codex/commit/fab1a5754558ec90f27efa9b3bc4a1159802bc03
[codex-model-list]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/v2/ModelListParams.ts
[codex-model]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/v2/Model.ts
[codex-effort]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/ReasoningEffort.ts
[codex-turn-start]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/v2/TurnStartParams.ts
[codex-turn]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/v2/Turn.ts
[codex-turn-completed]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/v2/TurnCompletedNotification.ts
[codex-item]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/v2/ThreadItem.ts
[codex-item-completed]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/v2/ItemCompletedNotification.ts
[codex-agent-delta]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/v2/AgentMessageDeltaNotification.ts
[codex-phase]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/MessagePhase.ts
[codex-summary-delta]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/v2/ReasoningSummaryTextDeltaNotification.ts
[codex-summary-part]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/v2/ReasoningSummaryPartAddedNotification.ts
[codex-web-item]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/WebSearchItem.ts
[codex-usage-event]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/v2/ThreadTokenUsageUpdatedNotification.ts
[codex-usage]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/v2/ThreadTokenUsage.ts
[codex-token-breakdown]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/v2/TokenUsageBreakdown.ts
[codex-error]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/v2/ErrorNotification.ts
[codex-question]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/v2/ToolRequestUserInputParams.ts
[codex-request-resolved]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/v2/ServerRequestResolvedNotification.ts
[codex-thread]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/v2/Thread.ts
[codex-thread-read]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/v2/ThreadReadParams.ts
[codex-turns-list]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/v2/ThreadTurnsListParams.ts
[codex-items-list]: https://github.com/openai/codex/blob/fab1a5754558ec90f27efa9b3bc4a1159802bc03/codex-rs/app-server-protocol/schema/typescript/v2/ThreadItemsListParams.ts
[reasoning-guide]: https://developers.openai.com/api/docs/guides/reasoning#reasoning-summaries
[tauri-streams]: https://v2.tauri.app/develop/calling-frontend/
[google-jobs]: https://developers.google.com/search/docs/appearance/structured-data/job-posting
[job-schema]: https://schema.org/JobPosting
[money-schema]: https://schema.org/MonetaryAmount
[quantity-schema]: https://schema.org/QuantitativeValue
[estimated-salary]: https://schema.org/estimatedSalary
[posted-schema]: https://schema.org/datePosted
[valid-schema]: https://schema.org/validThrough
[reqwest-redirect]: https://docs.rs/reqwest/0.13.5/reqwest/redirect/struct.Policy.html
[reqwest-client]: https://docs.rs/reqwest/0.13.5/reqwest/struct.ClientBuilder.html
[owasp-ssrf]: https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html
[elements-commit]: https://github.com/vercel/ai-elements/commit/ca8be600bfd01b3131f9bf6134b51602a71f4374
[elements-reasoning]: https://elements.ai-sdk.dev/components/reasoning
[elements-chain]: https://elements.ai-sdk.dev/components/chain-of-thought
[elements-tool]: https://elements.ai-sdk.dev/components/tool
[elements-task]: https://elements.ai-sdk.dev/components/task
[elements-sources]: https://elements.ai-sdk.dev/components/sources
[elements-selector]: https://elements.ai-sdk.dev/components/model-selector
[elements-source]: https://github.com/vercel/ai-elements/tree/ca8be600bfd01b3131f9bf6134b51602a71f4374/packages/elements/src
[elements-license]: https://github.com/vercel/ai-elements/blob/ca8be600bfd01b3131f9bf6134b51602a71f4374/LICENSE
[elements-package]: https://github.com/vercel/ai-elements/blob/ca8be600bfd01b3131f9bf6134b51602a71f4374/packages/elements/package.json
[shadcn-commit]: https://github.com/shadcn-ui/ui/commit/96da9cc7f1aa10580a3741664e2a77c721206c00
[shadcn-changelog]: https://ui.shadcn.com/docs/changelog#october-2026---trace-code-block-and-ai-elements
[shadcn-elements]: https://ui.shadcn.com/docs/ai-elements
[shadcn-trace-source]: https://github.com/shadcn-ui/ui/blob/96da9cc7f1aa10580a3741664e2a77c721206c00/apps/v4/registry/bases/radix/ui/trace.tsx
[shadcn-reasoning]: https://ui.shadcn.com/docs/ai-elements/radix/reasoning
[shadcn-selector]: https://ui.shadcn.com/docs/ai-elements/radix/model-selector
[shadcn-license]: https://github.com/shadcn-ui/ui/blob/96da9cc7f1aa10580a3741664e2a77c721206c00/LICENSE.md
[shadcn-v4]: https://ui.shadcn.com/docs/tailwind-v4
[aui-commit]: https://github.com/assistant-ui/assistant-ui/commit/8a280e0af3191950f84fe283cdc17303a54a66c7
[aui-architecture]: https://www.assistant-ui.com/docs/architecture
[aui-external]: https://www.assistant-ui.com/docs/runtimes/custom/external-store
[aui-tools-api]: https://www.assistant-ui.com/docs/api-reference/tools
[aui-tool-ui]: https://www.assistant-ui.com/docs/tools/tool-ui
[aui-package]: https://github.com/assistant-ui/assistant-ui/blob/8a280e0af3191950f84fe283cdc17303a54a66c7/packages/react/package.json
[aui-license]: https://github.com/assistant-ui/assistant-ui/blob/8a280e0af3191950f84fe283cdc17303a54a66c7/LICENSE
[copilot-commit]: https://github.com/CopilotKit/CopilotKit/commit/6bc87e7f37229b558c7507ed8eaab90569a85995
[copilot-runtime]: https://docs.copilotkit.ai/a2a/backend/copilot-runtime
[copilot-package]: https://github.com/CopilotKit/CopilotKit/blob/6bc87e7f37229b558c7507ed8eaab90569a85995/packages/react-core/package.json
[copilot-license]: https://github.com/CopilotKit/CopilotKit/blob/6bc87e7f37229b558c7507ed8eaab90569a85995/LICENSE
[agui-commit]: https://github.com/ag-ui-protocol/ag-ui/commit/10c5dc27ea2d52600b82788983d22610b14ee227
[agui-events]: https://docs.ag-ui.com/concepts/events
[agui-package]: https://github.com/ag-ui-protocol/ag-ui/blob/10c5dc27ea2d52600b82788983d22610b14ee227/sdks/typescript/packages/core/package.json
[agui-license]: https://github.com/ag-ui-protocol/ag-ui/blob/10c5dc27ea2d52600b82788983d22610b14ee227/LICENSE
[a2ui-commit]: https://github.com/google/A2UI/commit/abdd66beede058f620f9d14ac053b70d150d421a
[a2ui-overview]: https://a2ui.org/concepts/overview/
[a2ui-renderers]: https://a2ui.org/reference/renderers/
[a2ui-license]: https://github.com/google/A2UI/blob/abdd66beede058f620f9d14ac053b70d150d421a/LICENSE
[streamdown-doc]: https://streamdown.ai/docs
[streamdown-setup]: https://streamdown.ai/docs/getting-started
[streamdown-package]: https://github.com/vercel/streamdown/blob/main/packages/streamdown/package.json
[streamdown-license]: https://github.com/vercel/streamdown/blob/main/LICENSE
[react-markdown]: https://github.com/remarkjs/react-markdown#security
[react-markdown-package]: https://github.com/remarkjs/react-markdown/blob/main/package.json
[wcag-status]: https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html
[wcag-motion]: https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html
[aria-dialog]: https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/
