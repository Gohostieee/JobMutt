# Agent-owned job import verification

Verified on Windows on October 29, 2026. The [process](../issues/0007-agent-owned-job-import.md) and bundled [job-import skill](../../src-tauri/skills/job-import/SKILL.md) describe the current implementation. This supersedes the passage-accounting runtime described in verification 0006.

## Automated checks

- TypeScript checking and the production frontend build passed.
- The frontend suite passed **45 tests** with `npm test -- --maxWorkers=1`.
- Focused native suites passed **30 tests**: 4 agent-tool/lifecycle, 17 import, 5 legacy requirement-analysis, and 4 source-capture tests. The agent tests cover recovery from a blocked submitted URL before any prefetch gate, finding the actual role beyond 700 unrelated lines, multiple archived sources surviving restart, rejected forged references, precise draft feedback, and cancellation.
- The bundled skill passed Skill Creator's `quick_validate.py`.
- The native verification executable built with `cargo build --manifest-path src-tauri/Cargo.toml --features native-verification --bin jobmutt-verification -j 1`.
- `cargo fmt --check` and `git diff --check` passed. Unrelated dirty workspace changes were retained.

This is focused import verification. The unrelated Windows resume-edit file-replacement failure recorded in [verification 0006](0006-job-requirement-breakdown.md) was not resolved by this change; this is not a claim that the full native suite is green.

## Actual URL and Codex execution

The real Tauri/WebView2 journey passed using the production frontend, isolated native storage, and the connected Codex account. Requested and provider-reported settings were **gpt-6.1-sol, low effort**.

Without supplied posting text, the agent imported the user's [Built In Toast posting](https://www.builtinboston.com/job/senior-software-engineer-release-engineering/11255943). It retrieved the submitted page, inspected an apply redirect, used hosted web search, and retrieved [Toast's matching employer posting](https://careers.toasttab.com/jobs/senior-software-engineer-release-engineering-remote-united-states?gh_jid=8191597). All three captures were archived. The employer capture became the primary source; the reviewed-source list also retained the original Built In capture.

The saved record contains **28 categorized points**: 8 required, 2 preferred, 6 responsibilities, 9 technologies, 2 conditions, and 1 expectation. Assertions and inspection checked the five-year minimum, Go/Java/Kotlin/other-language alternatives, cloud experience as preferred, Backstage as stack context, the on-call duty, and interview-tool restrictions with their advance-authorization exception. The agent retained the employer's posted date and noted the different Built In repost date and generic hybrid wording alongside the remote-US role.

The agent used `jobmutt_check_job` four times within one provider turn. It repaired an ID-pattern violation, a paraphrase marked as literal, and compensation wording before the fourth check passed. Final native validation then allowed publication. Same-thread continuation after a rejected final is implemented, but this successful URL run repaired its draft before final output and did not exercise that continuation path.

The fictional posting was separately qualified with a real agent request, producing 38 points. The final journey reused that saved result for UI checks and retained its actual provider/source history. Equivalent mentoring and coaching language may share a point; acceptance checks preserved concepts and qualifiers rather than forcing an arbitrary point count.

## Desktop and persistence

The journey passed category filtering, searching, quotation expansion with mouse and keyboard, navigation through Profile and Resumes, reopening the saved analysis after native close/relaunch, and the cancellation fence before a second job could publish. Saved source captures remained accessible.

Inspected actual native screenshots at **1505 x 1045** and **320 x 800**, including an expanded Toast quotation and its employer-source link. Layout assertions also covered **800 x 600** and **420 x 800**, light and dark themes, and no horizontal overflow at 320 pixels. The final receipt reports `passed` with no captured runtime errors; the harness closed its own native processes.

Local evidence is under ignored `.verification/`:

- `agent-import-live-receipt.json`: preserved successful receipt, isolated store location, provider settings, URL/source metadata, and UI checks.
- `native-jobs/real-agent-job-requirements.png`
- `native-jobs/real-agent-job-source.png`
- `native-jobs/real-agent-job-320x800.png`
- `native-jobs/requirements-dark-320x800.png`

Verified executable SHA-256: `18144886957ACA942CF0359C00056413C8A645886A6527B9434A1A1425EE1DF3`.

## Limits

Exact quotation validation establishes captured wording, not perfect semantic completeness. The actual Toast captures contained fewer than 400 nonempty lines; the separate 700-line native test verifies that large sources no longer hit the removed passage gate. Blocked-page recovery is covered by a controlled native provider, not a claim that all job boards can be retrieved. Existing capture limits and the ten-minute agent deadline remain. No installer was published as part of this change.
