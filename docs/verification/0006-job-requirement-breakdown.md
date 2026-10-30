# Job requirement breakdown verification

Verified on Windows on October 29, 2026. Feature scope and the runtime contract are in [issue 0006](../issues/0006-job-requirement-breakdown.md); the authoritative bundled instructions are [job-import-v2.md](../../src-tauri/src/prompts/job-import-v2.md).

## Source and contract checks

- Production TypeScript/Vite build passed (`npm run build`).
- Frontend suite passed: **44 tests in 9 files**, using `npm test -- --maxWorkers=1`. Two viewer-recovery checks failed in the initial parallel run; both passed in the isolated rerun and the final full serial run. The import workflow test was updated to distinguish the overview from repeated source wording.
- Native import tests passed: **17 cases**, including persistence/recovery, unsupported output, cancellation, missing requirement analysis, and legacy saved-job compatibility.
- Native requirement tests passed: **5 cases**, including omitted/duplicate/invented passages, wrong-source/wrong-passage quotations, duplicate/empty points, contradictory coverage, Unicode splitting, and refusing silent source truncation.
- Other native suites passed 4 source-capture, 6 Profile, and 7 resume-library cases. The resume-edit suite passed 9 of 10; `entry_section_role_custom_section_and_rich_units_preserve_sibling_data` repeatedly failed at file replacement with Windows `Access is denied (os error 5)`. That path was not changed by this feature. The existing paid live resume-edit test stayed ignored. Full native regression status is therefore **48 passed, 1 failed, 1 ignored**, not an all-green suite.
- `git diff --check` passed. Pre-existing unrelated workspace changes were retained.

## Live extraction and desktop workflow

Built the separate native verification executable with `cargo build --manifest-path src-tauri/Cargo.toml --features native-verification --bin jobmutt-verification -j 1`, using the production frontend. The test harness launched the actual Tauri/WebView2 app with isolated import/Profile/resume storage and a fresh WebView2 profile.

The live run used the connected Codex catalog and **gpt-6.1-sol, low effort**. The provider-reported settings matched the requested settings. It imported a clearly labeled fictional release-engineering posting, producing **40 points from 39 source passages**, across all six categories. This was a real provider request, not a simulated extraction, and was not a live qualification of the Toast URL.

Semantic assertions and inspection confirmed the experience threshold, a single preserved Go/Java/Kotlin/other-language alternative, separate preferred cloud experience, Backstage as a stack tool, distinct mentoring/coaching duties, interview authorization exceptions, and exclusion of an unrelated Python/PhD vacancy. Both mentoring and coaching linked their repeated source passages (`b14`, `b38`) to the same respective points.

The native journey passed navigation through Profile/Resumes during import, source-backed publication, category filtering, search of points/source wording, expansion of exact quotations, cancellation of a second accepted provider turn, and close/relaunch with the same saved analysis/source/history. A subsequent replay of that live-qualified saved result verifies keyboard source expansion without purchasing a second extraction.

Both the original live receipt and final keyboard/reopening replay report `status: passed`, with no captured runtime errors. The verified executable's SHA-256 is `40A4A4E2F30A119043985198EA583D7FF588C484DD6F0006FBE6AE0B5B814BAE`.

Inspected native screenshots at **1505 × 1045** (reading view and expanded source) and **320 × 800** (dark mode). Automated layout checks also covered **800 × 600** and **420 × 800**. Controls reflow vertically at narrow widths; the requirement section remained contained and readable. Compared the shell and semantic colors against the retained 1505 × 1045 incumbent baseline; this is a scoped UI extension, not a pixel-identical redesign claim.

Ignored local evidence:

- `.verification/requirements-live-receipt.json`: original live inference receipt.
- `.verification/native-jobs/receipt.json`: latest complete native UI/reopening journey.
- `.verification/native-jobs/requirements-desktop.png`
- `.verification/native-jobs/requirements-source-expanded.png`
- `.verification/native-jobs/requirements-tools-filter.png`
- `.verification/native-jobs/requirements-dark-320x800.png`
- `.verification/requirements-baseline-1505x1045.png`: retained incumbent visual reference.

## Limits

Passage accounting and quotation validation do not prove semantic exhaustiveness. The live fixture exercises important classification traps but does not establish universal extraction quality across job boards. Partial sources retain their capture warnings. Old saved jobs remain readable with their original grouped facts; they are not silently re-extracted. Existing retrieval restrictions and the explicit paste fallback remain in force.
