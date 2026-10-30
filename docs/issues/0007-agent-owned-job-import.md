# Agent-owned job import

The URL and task go to a Codex agent. The agent owns identifying the selected vacancy, deciding which sources to read, following the employer's posting, recovering from retrieval failures, extracting every expectation, and reviewing its draft. JobMutt owns the durable queue, source archive, progress, cancellation, validation, and atomic publication.

## Execution

- The bundled [job-import skill](../../src-tauri/skills/job-import/SKILL.md) is materialized into JobMutt's managed Codex work folder and passed explicitly as a skill input. The user-selected model and reasoning effort are retained.
- The import-specific app-server configuration enables live web search and handles client-executed tools. Resume editing retains its existing execution configuration.
- `jobmutt_fetch_page` retrieves a public page using the existing native source provider and immediately archives immutable evidence. It returns source identity, URL, capture time, warnings, and an excerpt.
- `jobmutt_read_source` continues a long capture or finds a phrase at a character offset. There is no global 400-passage preflight or requirement to classify every line of unrelated website text.
- `jobmutt_check_job` validates the agent's draft against the final schema and archived quotes without publishing it. The agent can repair errors and check again.
- Validation feedback names the affected field. A final identifiable record is also checked inside the agent runner; if rejected, the same thread continues with the error and can repair it up to three times within the original ten-minute deadline. Every provider turn ID is retained. Publication still waits for native validation.
- Web search can locate sources and alternatives. Final factual quotations must reference archived source IDs. Sources the agent could only see through hosted search still need a recoverable capture before those facts can pass native validation.
- If available retrieval methods cannot recover an identifiable vacancy, the agent returns an explanation and the app offers explicit pasted text. Retrieval-tool errors are returned to the agent as recoverable tool results.

The installed binary's generated experimental protocol types are the reference for dynamic function specifications, tool requests/responses, and skill input envelopes. The official [App Server documentation](https://learn.chatgpt.com/docs/app-server) describes those capabilities; [web search documentation](https://learn.chatgpt.com/docs/web-search) distinguishes hosted search from command-network permissions.

## Data and evidence

New provider output uses `requirementAnalysis.version = 2`: individually categorized points with quotations, a list of reviewed source IDs, and review notes. The old passage-accounting format and jobs with no breakdown remain readable. The old v2 extraction prompt is historical; new runs use the bundled skill and request fingerprint version 3.

Each attempt retains metadata for every archived capture. Selecting a different primary source does not discard earlier captures. Source IDs are authorized against that attempt history when read, and the final quotes are checked against the corresponding captured source, including when title, company, requirements, and compensation come from different pages. Source warnings survive publication.

Publication, cancellation, retry identity, duplicate reconciliation, source access, and restart recovery remain native-owned. An interrupted agent is not automatically replayed on restart. Opening a saved job starts no new inference. The requirements UI keeps filtering, search, exact quotations, and source review; it also shows links and archived captures from multiple sources.

## Acceptance

Verify that the agent is invoked before any URL-fetch gate; can recover from a blocked submitted page using another source; can find the actual role in a page containing more than 400 passages; validates and repairs drafts; preserves required/preferred and language alternatives; archives and reopens multiple sources; and cannot publish a late result after cancellation. Qualify the installed protocol with an actual Codex run, then inspect the native requirements UI at desktop and narrow widths.

The ten-minute provider deadline and existing capture/activity size limits remain operational bounds. They do not impose a website passage count. Citation checks validate the archived wording; they do not prove perfect semantic interpretation.
