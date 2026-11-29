# Finish a resume

## Establish the content

Read the selected career profile or resume and the user's target role. For a saved job, inspect its requirements and archived evidence. Ground career claims in the user's supplied material: tailoring can change emphasis and wording; additional skills, employers, qualifications, dates, and metrics need supporting information. Keep unresolved facts explicit while asking for the evidence that would resolve them.

Use a separate resume for an application so the source career profile stays reusable. `resumes from-profile` uses the app's conversion, preserves visible sections and supported presentation, and excludes private notes and cover-letter sections. Choose a UUID before submitting, so a lost response can be reconciled using the same identity.

```bash
jobmutt resumes from-profile <profile-id> --id <new-resume-uuid> --name "Company application" --format letter
jobmutt resumes get <resume-id>
```

The command generates an identity when `--id` is omitted. Repeating a request with the same identity reconciles identical output and rejects different content. After an uncertain creation, look up that identity before creating again. Existing source changes require reading the source again.

For a resume from scratch, start with `schema`'s `defaultData`, create a complete version 2 record, and choose a supported `presentation` from `resumeRecordSchema`. Use the checked save procedure in SKILL.md for subsequent changes. Keep the full record, including all presentation settings. Supported styling is determined by the selected renderer and template; saving a metadata field alone does not establish its visual effect.

## Check and inspect the document

```bash
jobmutt resumes check <resume-id>
jobmutt resumes preview <resume-id> /absolute/path/to/new-review-directory
```

`check` renders the saved revision and returns page count, extracted text, errors, warnings, and required reviews. `preview` additionally writes `resume.pdf`, numbered page PNGs, and `report.json` into a new directory. Both return exit code 2 when checks find a defect; preview artifacts remain available for diagnosis. Rendering errors return exit code 1. Inspect the JSON response even when the exit code is nonzero.

Inspect every page PNG. Check readable text, clipping, overlap, heading placement, bullet continuity, whitespace, and page breaks. Compare extracted text against the intended content and verify that hidden sections and private notes stayed out. Resolve warnings such as missing contact information, or explain why they are intentional. Legacy templates have a reduced automatic text-completeness check and need a full content comparison.

The automated report checks extractable text, blank pages, saved visible content for PDFKit templates, and page bounds. It does not certify factual accuracy, visual polish, or acceptance by an employer's applicant tracking system. Correct the saved record and create a fresh preview after a change. Preview directories are revision-specific and are never replaced.

## Deliver the reviewed PDF

The preview's `resume.pdf` is itself an export of the exact bytes used for its report and page images. Deliver that PDF once the checks pass and every page has been inspected. Include its path, any intentional limitations, and whether all content is supported by the available career information.

For a separately named output:

```bash
jobmutt resumes export <resume-id> /absolute/path/application.pdf
```

Export checks the saved revision before writing, blocks failed document checks, and returns the PDF's SHA-256 digest. Existing files are protected; add `--overwrite` only when replacing that destination is part of the user's request. If the output differs from the reviewed PDF, inspect the final PDF before delivery. Re-read the saved resume after the final check and compare `updatedAt` with the report; rerender if it changed. The renderer also rejects a revision that changes while rendering.

A finished resume has supported content, no unresolved document errors, reviewed page images, and a delivered PDF corresponding to the checked saved revision. Report any unfinished part explicitly.
