# Source-backed job requirement breakdowns

The original passage-accounting execution below is superseded for new imports by [agent-owned job import](0007-agent-owned-job-import.md). It remains relevant to the saved version-1 analysis format.

Job imports must turn the employer's complete captured description into individual points the user can inspect. Qualifications, preferences, responsibilities, stack mentions, conditions, and other expectations have separate meanings. Their categories must survive extraction, saving, and display.

## Runtime process

1. Capture the public page or explicitly supplied posting text using the existing native importer. Keep immutable source identity, URL, capture time, and acquisition warnings.
2. Number every nonempty source line, splitting passages longer than 1,800 Unicode characters. Review at most 400 passages; larger sources fail with a request to paste the selected description rather than silently discard content.
3. Supply evidence and numbered passages to the existing tool-free Codex extraction turn. The authoritative runtime instructions are [job-import-v2.md](../../src-tauri/src/prompts/job-import-v2.md), bundled into the native binary. The UI-selected model and effort remain in effect.
4. Extract independently meaningful points and exact supporting quotations. Preserve alternatives, minimums, equivalents, exceptions, and required/preferred distinctions. Review prose as well as bullets. Exclude unrelated recommended jobs and generated job-board summaries. Deduplicate repeated structured/visible text without dropping its source references.
5. Return a coverage disposition for every numbered passage: extracted, or context with a reason. Native validation rejects absent/repeated passages, unknown references, unsupported quotations, duplicate identities/statements, and contradictory dispositions. Existing factual, compensation, and date checks still apply.
6. Atomically publish the job and its versioned `requirementAnalysis` only after validation. Existing cancellation, recovery, retry, immutable source history, and navigation-independent execution remain application-owned.
7. Display points under **What they're looking for**. Filter categories, search both statements and quotes, expand original wording, and inspect context dispositions. Show empty/search-empty states and retained acquisition warnings. Older jobs retain their existing grouped facts and an explicit notice; opening a job never starts inference or silently rewrites it.

## Categories

| Category | Meaning |
| --- | --- |
| Required qualifications | Explicit applicant requirements, including "what you'll need" |
| Preferred qualifications | Nice-to-haves, bonuses, and "Special Sauce" |
| Responsibilities | Work performed by the hired person |
| Technology & tools | The environment, without inventing an applicant prerequisite |
| Conditions & application rules | Location, eligibility, schedule/travel, and hiring obligations |
| Other expectations | Explicit behavior/delivery expectations outside those categories |

One compound language alternative stays one point: "Go, Java/Kotlin or another modern language". "Mentor and coach engineers" can become two points sharing the original quotation. Stack mentions alone never establish that a candidate must know every tool. Posting closure is an availability fact, not a qualification.

## Acceptance and limits

- A new native import cannot publish without the breakdown and full passage accounting.
- Every point exposes supporting wording from its cited captured passages.
- An audit must exercise alternatives, split conjunctions, preferred experience, stack-only tools, prose conditions, unrelated recommendations, and repeated text.
- Filter/search, keyboard expansion, narrow/desktop layout, light/dark, persisted reopening, and legacy imports must remain usable.
- Coverage proves that passages were accounted for and references match, not that a model's interpretation is exhaustive or correct. Context classification and paraphrase meaning still require semantic evaluation. The UI states this limitation. A partial capture cannot establish completeness of the original live page.

The stored-details schema accepts old records without `requirementAnalysis`; the provider-output schema requires it. Both are generated from [model.ts](../../src/jobs/model.ts). The request fingerprint includes extraction/prompt version 2.

## Visual scope

Extend the existing job detail reading column and green/cream semantic tokens. Preserve the shell, title, compensation, overview, and activity column. The incumbent reference is retained at `.verification/requirements-baseline-1505x1045.png` (1505 × 1045). Add a reading section with compact filter/search controls, category headings, restrained bullet rows, and inline source disclosures. No shell redesign or new imagery is needed.
