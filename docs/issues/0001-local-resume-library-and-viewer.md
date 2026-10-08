# Local issue 0001: Local resume library, sample creation, and document viewer

Status: Completed locally.
Triage label: `done`.
Created: 2026-10-08.
Completed: 2026-10-08.
Publication: Local issue only.

## Completion

Implemented the default local library, saved randomized fictional resumes, and an offline vector-PDF viewer using the pinned Reactive Resume contract and rendering pipeline. The user subsequently authorized implementation with `$implement`.

Verification passed: 12 frontend workflow/recovery tests, 5 native repository integration tests, TypeScript and production builds, Rust formatting, and the real packaged WebView2 create/open/close/relaunch flow against isolated local files. Browser and native layout checks cover selectable text, zoom, fit width, A4/Letter/free-form pages, complete multipage content, and recoverable rendering failure. Standards and spec reviewers confirmed their findings were resolved. See the [verification record](../verification/0001-resume-library.md) for evidence, reference adaptations, and limits.

## Problem Statement

When someone opens JobMutt, they currently see a starter greeting screen. They cannot find resumes saved on their device, create a resume, select an existing resume, or read it as a properly formatted document.

The first useful product workflow must let a person open JobMutt, see their local resume library, create a resume containing fictional placeholder information, and open any saved resume in a document viewer. The reference is Reactive Resume. Its main branch was inspected at revision `190825ccfabb8a0e8c77620230ec9714b4e469cb`, which describes itself as the upcoming v6 release. This issue uses that revision rather than assuming older Reactive Resume behavior.

## Solution

Make the resume library the app's default screen on every launch. Show the resumes saved locally by JobMutt, with a clear **New resume** action and an informative empty state when the library has no documents.

Creating a resume generates coherent, randomized fictional content, saves the complete document locally, and then opens the saved resume in the viewer. The same resume appears in the library when the user returns and after the app restarts. Clicking an existing library entry opens that specific saved document.

The viewer presents a readable resume on document pages, with clear typography, headings, spacing, and supported sections. It includes a return-to-library action and basic viewing controls. Follow the reviewed v6 approach: generate a vector PDF locally from the resume's structured data and template, then display it with PDF.js, including selectable text and accessible content. Zoom redraws the page at the appropriate resolution.

Use Reactive Resume's canonical ResumeData contract, save-before-navigation creation behavior, and rendering pipeline. Adapt its authenticated server persistence to JobMutt-managed local files. Upstream sample creation clones a fixed sample payload and generates a random document title; JobMutt additionally randomizes coherent fictional resume information because the user explicitly requested it. This issue covers the requested resume workflow; broader reference-product features need separate scope.

### Acceptance criteria

1. Every normal app launch opens the resume library, including launches after a resume was previously viewed.
2. The initial library loads from durable local storage. An empty installation displays an empty state and **New resume** action; opening the app does not silently create sample resumes.
3. Loading, empty, populated, and failed-to-load states are visibly distinct. A storage failure is never presented as an empty library.
4. Library entries display a meaningful resume title and enough saved-document information to distinguish entries. Ordering is deterministic, with the most recently updated resumes first.
5. One completed **New resume** action creates one uniquely identified local document. Repeated submissions while creation is pending do not create duplicates.
6. A new resume includes coherent fictional contact information, a summary, experience, education, and skills within the complete Reactive Resume v6 document contract. Additional built-in and custom sections retain their defined structure and defaults.
7. Different creations can produce different fictional information. Reopening, navigating, or restarting never regenerates a saved resume's content.
8. Creation is successful only after durable storage succeeds. The new document opens automatically and is present in the library on return.
9. Clicking or keyboard-activating a library entry opens the persisted document associated with its identity, even when two resumes have the same display title.
10. The viewer renders a local vector PDF from the persisted ResumeData and the declared template. It does not use raw JSON, a debug panel, or a fixed screenshot as the document viewer.
11. The viewer respects the contract's print rules: Basics, Summary, the twelve built-in section types, supported custom sections, section order, item/section visibility, rich text, and page metadata. Empty or hidden content is not printed; author-only notes and check metadata remain unprinted.
12. Content exceeding one page remains visible and accessible on subsequent document pages. The layout handles long names, URLs, and descriptions without clipping or unreadable overlap.
13. The viewer provides zoom, a fit-to-width option, and a clear way back to the library. Text remains selectable and sharp at supported zoom levels.
14. The library and viewer remain usable at the current desktop window size of 800 by 600 and at larger window sizes. Scrolling makes the full document reachable.
15. Closing and reopening the native app preserves resume identities, document content, and library membership. This is verified against native local storage.
16. Creating, listing, and viewing resumes works offline without requiring an account, an AI provider, or a backend service. Required viewer assets are available locally.
17. One malformed or unreadable resume does not prevent valid resumes from being listed. The app reports skipped records and leaves their files intact.
18. A resume that becomes unavailable between listing and opening produces a recoverable error. The user can return to the library and refresh it.
19. A failed creation produces an actionable error, preserves existing documents, and creates no successful-looking library entry. A retry cannot replace another resume or duplicate an already completed creation after a lost acknowledgment.
20. Reference parity is documented below with an exact repository revision and source links for the relevant library, creation, schema, and viewer behavior. Adaptations and intentional exclusions are explicit.
21. A PDF-generation, font-loading, or page-rendering failure is reported separately from missing or unreadable document data. The user can retry or return to the library, and the saved resume remains intact.
22. The initial sample design follows upstream's Azurill sample template and A4 page metadata. Layout and typography remain driven by saved metadata, including supported Letter and free-form page formats; there is no template-picker UI in this milestone.

## User Stories

1. As a JobMutt user, I want the app to open directly to my resume library, so that my saved work is the first thing I see.
2. As a returning user, I want my existing resumes loaded from my device, so that I can continue using them after closing the app.
3. As a new user, I want an informative empty state, so that I know how to create my first resume.
4. As a user, I want a prominent New resume action, so that starting another resume is easy to find.
5. As a user, I want saved resumes shown with recognizable titles, so that I can choose the document I need.
6. As a user with several resumes, I want identifying information and consistent ordering, so that I can distinguish similar documents.
7. As a user, I want loading feedback while my library is read, so that I know the app is working.
8. As a user, I want a storage error to be distinguishable from an empty library, so that I do not think my resumes disappeared.
9. As a user, I want to retry a failed library load, so that a temporary problem does not require restarting the app.
10. As a user, I want creating a resume to produce useful example content immediately, so that I can see how the finished document will look.
11. As a user, I want new resumes to contain randomized fictional information, so that repeated creations provide varied placeholders.
12. As a user, I want the fictional information to be internally coherent, so that each example looks like a plausible resume.
13. As a user, I want placeholder information clearly identified as sample content, so that I do not mistake it for my own information.
14. As a user, I want a new resume saved before the app reports success, so that I can trust it will still exist later.
15. As a user, I want the newly created resume to open automatically, so that I can immediately inspect its contents.
16. As a user, I want pending creation feedback and duplicate-submission protection, so that one click does not accidentally create several resumes.
17. As a user, I want a failed creation to explain what happened and offer a retry, so that I can recover without losing existing work.
18. As a user, I want every resume to retain its own identity, so that documents with matching names remain separate.
19. As a user, I want to click a resume and open its saved contents, so that the viewer shows the document I selected.
20. As a keyboard user, I want to create and open resumes using focused controls, so that the workflow is accessible without a mouse.
21. As a user, I want the viewer to display a polished resume layout, so that I can assess the document as a reader would.
22. As a user, I want contact information and section headings presented clearly, so that the resume is easy to scan.
23. As a user, I want all supported populated resume fields displayed appropriately, so that saved information is not silently omitted.
24. As a user, I want empty optional sections omitted from the page, so that the document avoids unnecessary gaps.
25. As a user with a long resume, I want all content accessible across pages, so that nothing is clipped or hidden.
26. As a user, I want zoom controls and fit-to-width viewing, so that I can read comfortably at different window sizes.
27. As a user, I want document text to stay sharp and selectable, so that enlarging the page remains useful.
28. As a user, I want a clear return-to-library action, so that I can open another saved resume.
29. As a user, I want returning to the library to preserve my saved resumes, so that navigation never changes document content.
30. As a user, I want reopening a sample resume to show the same fictional information, so that sample generation does not alter saved documents.
31. As a user, I want my resumes stored on my device, so that this workflow does not depend on a remote account or service.
32. As an offline user, I want to create and view resumes without a network connection, so that my local documents remain usable.
33. As a user, I want one damaged file to leave the rest of my library usable, so that an individual error does not block all resumes.
34. As a user, I want inaccessible documents reported without being overwritten or deleted, so that I retain the possibility of recovering them.
35. As a user, I want a recoverable response when a selected file is missing, so that I can return to my remaining resumes.
36. As a user, I want document links and content rendered safely, so that opening a locally stored resume does not execute unexpected content.
37. As a user, I want the library and viewer to work in the default desktop window, so that I can use the app without resizing it first.
38. As the product owner, I want applicable behavior traced to the reference repository, so that parity claims can be reviewed against its actual implementation.
39. As a user, I want a viewer-rendering failure to leave my saved resume intact, so that a display problem does not destroy the document.
40. As a user, I want hidden sections and author-only notes kept out of the rendered resume, so that the page reflects the document's intended presentation.
41. As a user, I want section ordering, rich text, and page settings respected, so that the viewer preserves the saved document's design.

## Implementation Decisions

### Existing application and vocabulary

- The inspected application is a React 19 and TypeScript frontend using Vite, Tailwind CSS 4, and shadcn/ui, hosted by Tauri 2 with a Rust backend.
- The current frontend is a greeting example. The native backend exposes only a greeting command and initializes the opener plugin. There is no resume model, persistence service, viewer, navigation framework, or test suite in the inspected source.
- The app identifier is `com.jobmutt.app`; existing window dimensions are 800 by 600.
- No project domain glossary, ADRs, agent instructions, or local issue-tracker convention were found in the workspace or its instruction-bearing ancestors. The workspace also has no Git repository initialized at the time of inspection.
- Use **resume library** for the default screen, **resume document** for persisted content, **sample resume** for fictional seeded content, and **resume viewer** for the formatted reading screen.
- Reuse the installed shadcn/ui primitives and theme variables for application controls. Document typography and page styling belong to the viewer and must remain readable independently of app chrome.

### Local persistence and document contract

- Store resumes in a JobMutt-managed resumes directory under Tauri's application-local data directory for `com.jobmutt.app`. Development assets and browser storage are not the authoritative desktop library.
- Persist one complete JSON record per resume, with a stable unique ID, display name, UTC creation and modification timestamps, local record version, and canonical ResumeData payload. Keep these library fields in a local envelope outside the resume payload.
- Preserve the upstream payload's six top-level areas: picture, basics, summary, sections, customSections, and metadata. Use the complete pinned schema and its defaults, date normalization, and write-validation behavior. Do not substitute the separate JSON Resume standard for Reactive Resume's own schema.
- Retain all twelve built-in section types: Profiles, Experience, Education, Projects, Skills, Languages, Interests, Awards, Certifications, Publications, Volunteer, and References. Keep typed custom sections, custom contact fields, item IDs, subordinate experience roles, rich descriptions, and supported level displays.
- Retain section and item visibility, heading visibility, columns, keep-together and new-page behavior; ordered main/sidebar page layouts; page format and margins; locale and structured dates; typography and colors; picture settings; and supported style metadata. Author-only notes and check choices are persisted without being printed.
- Use one canonical TypeScript validation/normalization boundary for payloads entering sample creation, repository results, and the renderer. Rust validates the local envelope, JSON serialization, and filesystem boundaries; do not create a second handwritten, reduced resume schema in Rust.
- Unsupported local record versions must produce an explicit error rather than being interpreted as an empty document. Reading normalizes compatible payloads for use without rewriting the original file as an incidental side effect.
- Rust owns filesystem access. The frontend requests list, create, and open operations through one resume repository interface backed by the existing Tauri invocation boundary.
- Listing returns successful library summaries together with per-record warnings. A directory-level read failure returns an error. Opening returns the validated persisted document for its ID.
- Creation returns the saved document and library metadata only after successful persistence. Generate fictional data once per creation operation and retain it unchanged after saving.
- Filename and path construction use validated IDs inside the managed storage directory. Frontend-supplied absolute paths and parent-directory traversal are outside the interface.
- Publish complete records safely, prevent replacement of existing resume IDs, and avoid exposing partial writes as valid resumes. Creation retries use the same operation identity when reconciling an uncertain prior result.
- Preserve malformed or unreadable records; report them without destructive repair. A missing resumes directory on first launch is a valid empty library and is created when needed.
- A browser preview may use an explicitly separate development adapter for inspecting UI behavior. Its data must remain isolated, and its persistence must never be presented as proof that the native app saves files correctly.

### Library and navigation

- Replace the greeting screen with the resume library as the root application screen. Do not restore the last-opened viewer as the next app launch's initial screen.
- Support library loading, empty, populated, and failure states; create pending and failure states; and document loading, ready, and failure states.
- Display a resume title, a secondary identifying detail such as the sample person's name or headline, and modification information. Sort by modification time descending with a stable identity tie-breaker. A list presentation fulfills the initial request; upstream's grid/list switch, thumbnail cards, search, and tag filters are deferred.
- Start creation directly from New resume; do not require personal information, account setup, AI generation, or a separate naming form in this milestone. Derive a meaningful title from generated sample content.
- After persistence succeeds, open that document in the viewer. When returning to the library, refresh saved summaries so the new resume is available.
- Open documents by their IDs rather than by array position or title. Ignore stale asynchronous responses when the active selection changes.
- Use accessible buttons or links for actions, visible focus indicators, announced errors, and busy-state feedback. Restore useful focus when returning from the viewer.

### Fictional sample generation

- Start from a fresh deep clone of canonical defaults or the upstream sample structure and produce meaningful fictional content. The baseline includes identity/contact details, summary, employment history, education, and skills. Preserve valid structure for the remaining built-in sections and typed custom sections.
- Use coherent sample profiles or compatible content pools, with realistic chronology and descriptions. Contact details use clearly fictional values and reserved example domains.
- Make the sample nature apparent in application chrome. Do not add a placeholder badge to the document body unless the reference behavior or a later product decision calls for it.
- Persist generated content rather than deriving it during render or open. Rendering and reloading cannot trigger regeneration.
- Assign independent resume identities and new item/custom-field/custom-section IDs when adapting sample structures. If a custom section ID changes, update all layout references to it in the same generated document.
- Use the sample's Azurill design, A4 pages, IBM Plex Serif body typography, and Fira Sans Condensed heading typography as the initial source-derived design. Bundle the required font weights and any sample image locally; omit the portrait intentionally if no suitable local placeholder is included.
- Tests assert schema validity, coherent required content, independent resume IDs, and unchanged reopened content. They do not depend on a lucky random draw or promise that all fictional names will be unique.

### Document viewer

- Render from the same validated payload returned by the repository using the reviewed browser-capable Forme pipeline and upstream template/section semantics. PDF bytes are a derived view, not the authoritative saved resume.
- Display those bytes with PDF.js. Preserve selectable text, an accessible text representation, page surfaces, margins, section hierarchy, and readable type. Redraw at supported zoom and device-pixel ratios; do not simply enlarge a fixed thumbnail.
- Provide a clear back action, document title, zoom controls, and fit-to-width viewing. Viewing preferences do not modify the resume payload.
- Preserve upstream's declared page layout, section ordering, column placement, and automatic overflow pagination. The renderer supports A4, Letter, and free-form according to saved metadata. Show page counts and make every produced page reachable.
- Distinguish the editor's PDF-canvas preview from the public PDF.js reading viewer: JobMutt is building a reading surface, so it should include the reading viewer's selectable text and fit-to-width behavior while using the same document-generation method.
- Move expensive document generation off the main UI thread where the upstream worker approach is compatible. Cancel or ignore stale generation/load results when switching documents, and release PDF tasks, worker requests, and object URLs on disposal.
- Preserve the renderer's text-loss/font diagnostics. Show a recoverable rendering error instead of treating an incomplete, blank, or stale PDF as a successful display of the selected resume.
- Do not embed the reference application's server, authentication, analytics, or remote rendering requirements to implement this local workflow.
- Use upstream's applicable rich-text parsing and safe accessible-text rendering rules. Never execute document-supplied scripts or allow unsafe link schemes.
- Bundle the Forme WASM binary, PDF.js worker, required fonts/weights, icons, and selected sample-image assets locally. Override upstream's remote font/resource resolution where necessary so the first offline launch works without a warmed network cache.
- Upstream's schema and PDF modules are private workspace packages. Reuse the required source subtree at the pinned revision or adapt it into local modules, resolving its workspace imports and aliases. Do not assume those private package names can be installed as published npm dependencies. Check React, reconciler, WASM, worker, and WebView2 compatibility during implementation without transplanting the upstream server application.

### Reference parity and deliberate adaptations

- Reference: Reactive Resume main at `190825ccfabb8a0e8c77620230ec9714b4e469cb`, inspected on 2026-10-08. The commit is titled "fix: repair v6 PDF and builder regressions (#3600)". Its README identifies main as upcoming v6.
- Match the canonical document schema and supported rendering semantics, the distinction between library summaries and full document reads by ID, and creation that completes before navigating to the new document.
- Use the upstream sample's initial Azurill design and the Forme-to-PDF.js method. This preserves an inspectable route to document/layout parity instead of approximating the source with a generic HTML resume.
- Adaptation: the upstream documents dashboard is authenticated and uses server APIs and database persistence. JobMutt launches directly to a resumes-only library and uses native local files, with no account requirement.
- Adaptation: upstream offers blank, sample, import, and letter creation. JobMutt's New resume action always creates a fictional sample in this milestone.
- Adaptation: upstream sample data is a fixed persona; the random generator names the document, and server initialization may substitute the account holder's name. JobMutt has no account holder and generates varied coherent fictional data as explicitly requested.
- Adaptation: clicking an upstream document opens its builder/editor. JobMutt initially opens a read-only viewer; editing is a later feature.
- Adaptation: JobMutt initially uses a list and the installed app theme. Upstream grid/list switching, thumbnails, search, tags, and other library tools are outside this milestone. Broader visual parity of the application shell is not claimed.
- Preserve compatible schema metadata even when its editing controls are deferred. There is no template gallery or style editor in this issue; do not silently replace a saved template with a different layout.
- Retain the upstream MIT notice when copying its source. Font, image, icon, WASM, and other dependency assets retain their own applicable notices. The inspected license is recorded in the source evidence below.
- This parity boundary was defined during specification. Implementation results and qualified fixtures are recorded in the linked verification record.

## Testing Decisions

### Approved test seam

- Prefer one feature boundary: the complete resume-library workflow through the resume repository interface, covering list, create, and open. The production adapter uses Tauri commands and the native filesystem.
- Exercise the workflow against an isolated temporary resume directory, never against the user's real library. A storage-root override, if needed, belongs to test initialization rather than an exposed user-facing command.
- Verify the high-level sequence: launch to empty library, create a sample, view it, return to the library, create another sample, open either document, restart, and reopen the same saved content.
- Keep browser presentation checks and native persistence checks explicitly identified. Browser mocks cannot establish that the Tauri app writes, reloads, or preserves files.
- The user approved this test boundary on 2026-10-08: "Yes, use this test boundary." Approval covers the full library → create → open → restart flow against isolated local storage, plus browser checks for viewer layout, zoom, and text selection.

### What makes a good test

- Assert behavior a user can observe or a caller can rely on: saved identity and content, correct selected document, visible states, safe recovery, and complete readable rendering.
- Avoid assertions about internal component state, hook calls, helper implementation, exact random selections, or incidental CSS class names.
- Use deterministic input or a reproducible generation seed for sample checks, including a guaranteed distinct pair of fixture profiles. Do not make probabilistic uniqueness tests.
- Use the same valid document fixtures for the repository contract and viewer workflow so drift between saved content and displayed content is detectable.

### Coverage and verification

1. Fresh library: launch with no managed directory, display the empty state, and create no document before an explicit action.
2. Existing library: list multiple persisted resumes in deterministic order, including duplicate display titles, and open the correct content by ID.
3. Creation: save a valid complete fictional document, open it only after success, show it on return, and prevent duplicate pending submissions.
4. Persistence: restart the native application using the isolated storage root and confirm unchanged IDs and payloads for both created resumes.
5. Recovery: exercise directory access failure, a corrupt record beside a valid record, a missing selected record, creation failure, and retry after an uncertain creation result. Confirm existing files remain intact.
6. Storage confinement: reject invalid IDs and traversal attempts; prove creation cannot overwrite a different existing document.
7. Viewer completeness: render a representative fixture containing every supported populated field and a sparse fixture without empty optional headings.
8. Viewer layout: inspect short, long, and multipage documents at the default window size and a larger size; verify scrolling, zoom, fit-to-width, page counts, and PDF text selection without clipping. Include A4, Letter, and free-form fixtures and rich-text/visibility cases.
9. Navigation and accessibility: open by mouse and keyboard, return to the library, verify useful focus and error announcements, and confirm the next launch starts at the library.
10. Offline behavior: verify the native create/list/open/view workflow without network access and without remote asset dependencies.
11. Reference parity: compare the reviewed source behavior and representative fixtures with JobMutt's defined subset. Record the revision and all deviations.
12. Rendering recovery: simulate PDF generation, font, and page-load failures and rapid resume switching; verify a recoverable error or the correct current document, never another resume's stale output. Check generated PDF text so a visual page cannot hide lost content.

- Prior art: the current codebase has no automated test suite or configured test runner. Its frontend build includes TypeScript checking; that build alone cannot verify this feature.
- Reference prior art includes library-load failure/retry tests, sample creation followed by builder navigation, safe accessible-text tests with nested rich lists and subordinate roles, and PDF text-extraction checks. Reuse these behavioral patterns at JobMutt's workflow boundary rather than copying upstream's account/server fixtures.
- Add only the harness needed for the approved workflow boundary. Use native repository contract tests where required to exercise file behavior and browser workflow/layout checks for the visible UI. Avoid creating a large set of disconnected low-level test seams.
- Implementation verification should include the frontend build, relevant Rust checks, the approved workflow tests, and a recorded native restart/persistence check. Report any unavailable native or visual verification explicitly.
- At specification time, no application tests had been run and no resume feature had been implemented. Subsequent implementation verification is recorded above.

## Out of Scope

- Resume editing, inline rich-text editing, undo/redo, or autosave of user edits.
- Import from JSON, PDF, Word, or another application's live resume library.
- Export, standalone PDF-generation tools, printing, sharing, public resume links, or cloud sync. Internal PDF generation for the viewer is included.
- Rename, duplicate, delete, archive, bulk actions, search, and filtering.
- Template-selection controls, a template gallery, a style editor, or full parity with every reference-product capability. Rendering support follows the adopted template pipeline; omitting picker controls does not authorize changing saved metadata.
- AI assistance, job matching, cover letters, job search, subscriptions, authentication, or provider setup.
- Migrating data from MuttJobs or another checkout without a separate instruction.
- Creating a remote issue, opening a pull request, or publishing code.
- Implementing the feature during the initial spec-writing phase; the later `$implement` instruction authorized the implementation and local commits.

## Further Notes

- The user's three goals are: the local resume library as the app's first screen; creation of resumes containing randomized fictional placeholders; and opening saved resumes in a proper viewer. All three belong to this one initial vertical slice.
- The user explicitly requested a local issue. This Markdown issue is the local tracking artifact; publication to GitHub or another remote tracker is not authorized by this request.
- The reference repository review, test-boundary confirmation, implementation, and verification are complete. This local issue is labeled `done`.
- The detailed stories and reliability criteria clarify the requested workflow. They do not expand this milestone into an editor or an import/export product.

### Reference evidence

All source links are pinned to the inspected revision, so they remain reviewable if upstream main changes. Specific source paths here are evidence references, not prescriptions for JobMutt's implementation file layout.

1. [Repository and v6 description](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/README.md): product scope and the current browser PDF-rendering approach.
2. [Documents library](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/apps/web/src/features/documents/documents-page.tsx) and [document activation](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/apps/web/src/features/documents/document-card.tsx): loading/error states, list/grid behavior, identifying metadata, and navigation by document ID.
3. [Creation and sample navigation](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/apps/web/src/features/documents/new-document-dialog.tsx#L419-L466) and [random naming](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/packages/utils/src/string.ts): sample creation completes before navigation; adjective/color/animal randomness names the document.
4. [Canonical schema](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/packages/schema/src/resume/data.ts), [write validation](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/packages/schema/src/resume/write.ts), and [default payload](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/packages/schema/src/resume/default.ts): the complete resume contract, normalization, and Onyx blank defaults.
5. [Sample payload and Azurill configuration](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/packages/schema/src/resume/sample.ts) and [initialization](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/packages/api/src/features/resume/initial-data.ts): fixed persona, cloned initial data, name/locale overrides, and semantic stylesheet initialization.
6. [List/get/create operations](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/packages/api/src/features/resume/crud.ts): summary listing, full reads by ID, authenticated persistence, and initialization before creation.
7. [Browser PDF entry point](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/packages/pdf/src/browser.tsx), [render pipeline and text checks](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/packages/pdf/src/forme/render.ts), and [worker orchestration](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/apps/web/src/features/resume/export/pdf-document.ts): local Forme WASM generation, diagnostics, and worker fallback.
8. [PDF.js reading viewer](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/apps/web/src/features/resume/public/pdf-viewer.tsx), [editor canvas preview](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/apps/web/src/features/resume/preview/pdf-canvas.tsx), and [accessible text tests](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/apps/web/src/features/resume/preview/resume-accessible-text.test.tsx): reading versus editor surfaces, fit-to-width, redraw on zoom, cleanup, and safe semantic content.
9. [Azurill template](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/packages/pdf/src/templates/azurill/AzurillPage.tsx), [section filtering](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/packages/pdf/src/templates/shared/filtering.ts), and [page dimensions](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/packages/pdf/src/templates/shared/page-size.ts): main/sidebar layout, hidden/empty-item rules, A4/Letter/free-form support.
10. [Library error/retry tests](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/apps/web/src/features/documents/library-loading.test.tsx) and [PDF text checks](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/tests/e2e/specs/pdf-text.spec.ts): reference behavioral verification patterns. Their source was inspected; these upstream tests were not executed during this task.
11. [Glossary](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/GLOSSARY.md) and [MIT license](https://github.com/reactive-resume/reactive-resume/blob/190825ccfabb8a0e8c77620230ec9714b4e469cb/LICENSE): Resume, Section, Item, Page, Template, and source-reuse notice.

### Test-seam confirmation

- Approved: application library-to-viewer workflow through one resume repository interface, using isolated native storage, with separate browser checks for viewer layout, zoom, and text selection.
- User confirmation: "Yes, use this test boundary" on 2026-10-08.
