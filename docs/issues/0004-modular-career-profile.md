# Local issue 0004: Modular Profile with complete resume fields and guided experience bullets

Status: Implemented and verified.
Triage label: `completed`.
Created: 2026-10-24.
Publication: Local issue tracker.

## Problem Statement

A JobMutt user needs one place to maintain their career information without repeatedly editing individual resume documents. The current app provides a resume library, a viewer, and a guided work experience editor, but no standalone Profile containing the full set of resume content fields.

A large form that exposes every possible field at once would be difficult to use. People need to start with their basic details, add relevant sections such as Education, Projects, or Portfolio and links, and add as many entries as their background requires. Work experience must be structured around individual responsibilities and achievements: each bullet is its own editable value, with no free-form experience body and no fixed number of bullets.

## Solution

Add a top-level **Profile** workspace containing a single reusable career profile stored on this device. Open a new Profile on Personal details, with blank fields for full name, headline, email, phone, and location. Show compact shortcuts for adding Work experience, Education, Skills, and Portfolio and links. An **Add section** control reveals the remaining supported resume sections when the user needs them.

Each section has a clear purpose, repeatable entries, and a compact summary when collapsed. Adding an entry opens its essential fields and places focus in the first input. Optional fields are available through **More details**. Work experience uses a repeatable bullet editor, including for additional roles at the same company. Users can add, edit, reorder, and remove entries and bullets without editing JSON or composing one large description.

Use an explicit **Save profile** and **Discard changes** flow with visible unsaved, saving, saved, and failure states. Allow incomplete profiles and partially filled entries. Saving and reopening preserves content, order, section membership, and stable identities. The Profile remains independent of existing resumes and can serve as a source for later resume-generation features.

## User Stories

1. As a job seeker, I want a clearly named Profile destination, so that I can find my reusable career information without opening a resume.
2. As a returning user, I want My resumes and Profile to be distinct destinations, so that I understand which information I am editing.
3. As a new user, I want to begin with a short Personal details form, so that I can get started without confronting every resume section.
4. As a new user, I want blank fields and useful examples, so that sample credentials are never mistaken for my own background.
5. As a user, I want to enter my name and headline, so that my profile identifies me and my professional focus.
6. As a user, I want to enter email, phone, and location, so that my contact information is available with the rest of my resume content.
7. As a user, I want optional contact fields, so that I can include relevant information beyond the default inputs.
8. As a user, I want an optional profile photograph, so that I can retain that resume content when I choose to provide it.
9. As a user, I want an optional Summary section, so that I can write a professional introduction when it is useful.
10. As a user, I want visible shortcuts for common sections, so that I can find where to add work, education, skills, and portfolio information.
11. As a user, I want an Add section menu, so that I can grow the Profile as my needs change.
12. As a user, I want sections that I have not added to stay out of the main form, so that the workspace remains focused.
13. As a user, I want an added section to open immediately, so that the next action is obvious.
14. As a user, I want section navigation with entry counts, so that I can find information in a long profile.
15. As a user, I want to rename and reorder sections, so that the workspace reflects how I organize my background.
16. As a user, I want to collapse sections and entries without losing changes, so that I can concentrate on one part at a time.
17. As a user, I want to add multiple work experiences, so that my complete employment history fits in the Profile.
18. As a user, I want separate company, job title, location, dates, and company link fields, so that each experience is structured and easy to update.
19. As a user, I want year-only dates, month-and-year dates, and a current-role option, so that I can describe my history accurately without inventing precision.
20. As a user, I want to retain unusual date text, so that approximate periods such as Summer 2024 are not silently rewritten.
21. As a user, I want a separate input for every experience bullet, so that I can write and revise one achievement at a time.
22. As a user, I want to add as many bullets as I need, so that a preset form size does not limit my history.
23. As a user, I want bullets to wrap visibly while remaining individual items, so that longer achievements remain readable.
24. As a user, I want to reorder bullets, so that I can prioritize the most relevant achievements.
25. As a user, I want to remove and immediately undo removal of a bullet, so that mistakes are easy to recover from.
26. As a user, I want to paste an existing list into separate bullets, so that transferring my authored content is efficient.
27. As a user, I want empty bullet inputs omitted when saving, so that blank placeholders do not become resume content.
28. As a user, I want guidance that does not invent accomplishments or metrics, so that my profile remains truthful.
29. As a user, I want multiple roles under one company, so that I can represent promotions and career progression.
30. As a user, I want each subordinate role to have its own title, dates, and bullets, so that responsibilities remain associated with the correct position.
31. As a user, I want shared company achievements to remain distinct from role-specific bullets, so that adding a role never moves or duplicates existing content.
32. As a user, I want to add multiple education entries, so that I can retain degrees, courses, and other qualifications.
33. As a user, I want institution, qualification, study area, grade, location, dates, link, and additional details fields, so that my education information is complete.
34. As a user, I want to add multiple projects with names, dates, links, and descriptions, so that I can maintain work outside formal employment.
35. As a user, I want to store my main website and multiple named portfolio or social links, so that my online work is easy to find.
36. As a user, I want project case studies to remain associated with their projects, so that I do not have to repeat project content in a second portfolio database.
37. As a user, I want skill names, keywords, and optional proficiency, so that I can represent both individual skills and skill groups.
38. As a user, I want language names and optional fluency levels, so that I can record language ability without being forced into a numeric rating.
39. As a user, I want certifications and awards with their issuers, dates, links, and details, so that I can maintain my credentials.
40. As a user, I want publications with publisher, date, link, and details, so that I can include published work.
41. As a user, I want volunteer entries with organization, location, dates, link, and details, so that unpaid experience can be included.
42. As a user, I want interests with optional keywords, so that I can retain relevant personal interests.
43. As a user, I want references with contact details and optional notes, so that my resume information can be maintained in one workspace.
44. As a user, I want typed custom sections, so that I can add categories such as Additional experience using familiar fields.
45. As a user, I want optional private notes, so that supporting information can stay with my Profile without being treated as public resume content.
46. As a user, I want More details to reveal less common inputs, so that complete field coverage does not make everyday editing overwhelming.
47. As a user, I want consistent add, move, collapse, and remove controls across sections, so that I only need to learn the editing pattern once.
48. As a user, I want concise entry summaries, so that I can recognize a job, school, or project without opening every entry.
49. As a user, I want partially completed entries preserved, so that I can fill out my Profile in several sessions.
50. As a user, I want a clear save status, so that I know whether my latest edits are stored on this device.
51. As a user, I want Save profile to save all edited sections together, so that I do not have to track several unrelated save buttons.
52. As a user, I want Discard changes to restore my last saved Profile, so that I can abandon an unwanted editing session.
53. As a user, I want a choice to save, discard, or keep editing before leaving with changes, so that navigation does not silently lose my work.
54. As a user, I want inline feedback beside invalid inputs, so that I can fix a problem without searching a long form.
55. As a user, I want my draft retained when a save fails, so that I can retry without retyping.
56. As a user, I want a conflicting save to preserve my draft and the newer stored version, so that neither is silently overwritten.
57. As a user, I want confirmation before deleting a populated entry or section, so that I understand what will be removed.
58. As a user, I want removing an empty entry to be immediate, so that experimenting with the form does not create unnecessary friction.
59. As a user, I want to reopen the app and find my saved content in the same order, so that I can continue building my Profile over time.
60. As a user, I want editing the Profile to leave saved resumes unchanged, so that previously prepared applications remain stable.
61. As a user, I want the Profile to work offline without an AI connection, so that basic editing is always available.
62. As a keyboard user, I want every add, reorder, remove, expand, and save action to be accessible, so that I can complete the whole workflow without a mouse.
63. As a screen-reader user, I want contextual labels, error messages, and focus announcements, so that repeated fields remain distinguishable.
64. As a user in a small window, I want fields and controls to reflow without horizontal scrolling, so that I can edit comfortably at the app's default size.
65. As a user with a long career, I want many entries and bullets to remain responsive and navigable, so that adding information does not make the workspace unwieldy.
66. As a user, I want useful loading, empty, and recovery states, so that a storage problem is never presented as an empty Profile.
67. As a product owner, I want new section types to reuse the same editing and persistence patterns, so that the Profile can grow without inconsistent UX or duplicated data models.

## Implementation Decisions

### Domain and scope

- Use **Profile** for the single reusable career document and **resume document** for a saved resume. Retain the existing vocabulary of section, item, resume library, resume viewer, and subordinate experience role. The existing canonical Profiles section means online identities; label its editor **Portfolio and links** to avoid confusing it with the whole Profile workspace.
- Provide one Profile per local application data store. Multiple people, accounts, and named profile variants are outside this milestone.
- Cover all career-content fields in the adopted resume model. Formatting settings such as templates, typography, page margins, icons, colors, and PDF layout are retained with safe defaults but are not presented as career-information inputs. Document-specific cover letters are outside the Profile content scope.
- Keep Profile editing separate from the resume viewer's existing manual and Codex editing workflows. Reuse compatible form controls and schema rules, with no incidental rewrite of those workflows.
- Keep My resumes as the launch destination and add a visible Profile navigation action. Profile has its own heading and a route back to My resumes. Navigation and save state belong to the application, so switching between Profile sections does not remount or reset the draft.

### Complete content coverage

Every supported field must have a usable named control, either in the section's essential form or its More details area. Internal identity fields are generated by the app. Optional display settings are preserved without exposing raw schema or icon identifiers.

| Area | Editable content and interaction |
| --- | --- |
| Personal details | Full name, professional headline, email, phone, location, main website URL and display label; repeatable custom contact fields with text and optional link. Optional photograph with choose, replace, and remove actions. |
| Summary | Section title and professional summary through a human-readable rich-text field. |
| Work experience | Company, position, location, start/end dates or original date text, current-role state, company URL and link label, ordered bullet array, and repeatable subordinate roles. |
| Subordinate role | Role title, dates/current-role state, and its own ordered bullet array. Shared company bullets remain on the parent entry. |
| Education | Institution, degree or qualification, area of study, grade or score, location, dates/current-study state, website URL and label, and additional details. |
| Projects | Project name, dates/current-project state, project URL and label, and description or achievements. |
| Portfolio and links | Repeatable platform or link name, optional username, URL, and display label. The main website control edits the same Personal details website value, with no second stored copy. |
| Skills | Skill or group name, optional written proficiency, optional numeric level from 0 to 5, and repeatable keyword tags. Level 0 means no numeric indicator. |
| Languages | Language, optional written fluency, and optional numeric level from 0 to 5. |
| Interests | Name and repeatable keyword tags. |
| Awards | Title, awarding organization, date, URL and label, and additional details. |
| Certifications | Title, issuer, date, URL and label, and additional details. |
| Publications | Title, publisher, date, URL and label, and additional details. |
| Volunteer | Organization, location, dates/current state, URL and label, and additional details. A role title can be recorded in details; this milestone does not invent an incompatible field in the canonical volunteer model. |
| References | Name or availability statement, position, phone, URL and label, and notes or testimonial. Additional contact information such as email can be recorded in details. |
| Custom sections | User-defined title and a chosen supported career-content type, including Summary and each built-in item type. Entries use that type's existing editor and schema. Cover-letter sections are excluded from the add menu. |
| Private notes | Optional notes mapped to the existing nonprinting notes field, clearly labeled as private to the Profile. |

- Projects represent individual portfolio pieces. Portfolio and links represents places where the user's work can be found. A user may add a Projects-type custom section titled Portfolio when they want separately grouped portfolio entries; no parallel incompatible portfolio item model is introduced.
- Rich-text fields outside experience support paragraphs, emphasis, links, and lists through one reusable editor. They store the canonical supported HTML representation and never require typing markup. Merely opening and saving the Profile must preserve existing supported formatting.
- Profile photographs are optional local content. Choosing an image copies or embeds the supported image bytes in app-managed storage; do not persist a temporary picker URL or a dependency on the original file's location. Replace/remove follows the same Save/Discard behavior, and saved photographs remain available offline after relaunch. Preserve existing picture presentation defaults.

### Starting state and section discovery

- A missing Profile opens a blank draft without creating a sample person, resume document, or populated work entry. Saving is available once any persisted value or section selection changes; completion of every section is never required.
- Personal details is always present. Its initial visible fields are full name, headline, email, phone, and location. Website, custom contact fields, and photograph are revealed through More details or the relevant section shortcut.
- Show compact add shortcuts for Work experience, Education, Skills, and Portfolio and links below Personal details. Other sections appear only after selection from Add section. The menu names every available type, explains less familiar choices briefly, and marks already-added built-in sections.
- Selecting a built-in section that already exists moves focus to it instead of creating a duplicate. Explicit custom sections can reuse a type under a different title.
- Adding an item section enables the section and opens one blank entry. Adding Summary or Private notes opens its content field. Expanded and collapsed state is independent of persisted content and does not make the Profile dirty.
- Store which optional sections the user added, and their workspace order, independently of PDF visibility and layout metadata. An enabled empty section remains visible after saving and reopening. Existing nonempty content must always be reachable even if a future UI preference is missing.
- An added section shows its title, entry count, primary Add entry action, and a secondary menu for rename, move, and remove. User-facing actions use specific nouns such as Add experience, Add education, Add project, and Add link.
- Remove section explains that its entries will be removed from the Profile on save. A populated section requires confirmation; an empty section does not. Removing a built-in section clears its content and removes it from the enabled-section list while retaining the canonical section container. Removing a custom section also removes its custom identity and any references to that section in retained layout data.

### Repeatable entries and guided bullets

- Reuse a shared section shell, repeatable-entry list, dates control, link control, and bullet editor. Keep field definitions and entry summaries specific to each section type. A section registry connects types to labels, defaults, fields, and canonical validation without building a user-facing generic form designer.
- A new entry is expanded and focused. Older entries can remain collapsed with a summary such as job title, company, dates, and bullet count. Expanding one entry does not discard another entry's unfinished input. More details remains open when it contains an error; optional populated values remain discoverable in the entry summary or details indicator.
- Entries, subordinate roles, custom contact fields, and custom sections have stable generated identities. Array order records the user's ordering. Provide Move up and Move down controls; dragging may be added as a convenience but is not the sole reorder interaction. Reordering never regenerates identities or silently sorts by date.
- Work experience, subordinate roles, and custom experience sections persist responsibilities and achievements solely as **ordered arrays of plain-text strings**. Do not add a free-form body, a duplicate HTML description, or object-valued bullets. This preserves the existing resume contract and targeted-edit compatibility.
- Each bullet has its own labeled, visually wrapping input with Add bullet, Move up, Move down, and Remove actions. There is no product-imposed count limit. Reuse draft-only stable keys so focus and selection stay with the logical bullet during reordering even though saved bullets remain strings.
- Add bullet appends an empty input and focuses it. Provide an explicit **Paste bullets** action that previews one nonempty line per bullet, strips conventional list markers, preserves wording and duplicates, and appends on confirmation. Ordinary paste into one bullet remains one bullet, normalizing embedded line breaks to spaces; it does not unexpectedly split the whole field.
- Enter in a bullet input adds the next bullet, rather than submitting the Profile or inserting a stored newline. During IME composition, Enter retains its normal composition behavior. Empty rows remain editable until save, when whitespace-only bullets are omitted and surrounding whitespace is trimmed. Do not deduplicate, rewrite punctuation, manufacture metrics, or truncate long content.
- Removing a bullet offers an accessible, session-local Undo action that restores its text and position. Removing a populated entry or role asks for confirmation and leaves the complete draft recoverable through Discard changes before save. Empty entries can be removed immediately.
- Add another role at this company reveals repeatable role forms. Parent company, position, dates, and shared bullets remain intact; no automatic conversion or relocation occurs when the first role is added or the last role is removed.
- Dates use the existing structured date contract and derived display text. Support optional months, year-only values, absent dates, and explicit current states. Preserve original date text when it cannot be represented exactly. Choosing structured dates explicitly replaces the original-text value; editing unrelated fields does not.

### Drafts, validation, and save behavior

- Use one workspace draft and one last-saved snapshot. All edits, including section activation, ordering, removal, and photographs, participate in one dirty state and one Save profile action. Expanding, focusing, and navigating between sections do not mark the Profile dirty.
- Show Save profile and Discard changes in a compact persistent action area. Disable both when there are no changes. Disable repeated submission and content mutations while the current save is in flight, retain scroll/focus, and show Saving until persistence succeeds. Report Saved on this device only after an acknowledged durable write.
- Save stores incomplete but structurally valid profiles. Name, employer, education, summary, dates, and section content are not universal requirements. Partially filled or deliberately added blank entries remain available on reopen; only empty bullet placeholders are dropped. No arbitrary completion score blocks saving.
- Show useful validation on blur or save, rather than disruptive errors on every keystroke. Malformed nonempty links/email and questionable chronology receive inline guidance without making unrelated incomplete information unsavable. Structurally invalid data, unsupported images, invalid typed dates, and violations of the bullet contract block the write with an actionable message. Never replace invalid submitted values with schema defaults silently.
- On a blocking error, preserve the whole draft, expand its section, focus the first problem field, and associate the error with the input. Retrying a persistence error does not require a content edit.
- Discard changes restores the entire last-saved snapshot; for a never-saved Profile it restores the initial blank state. A dirty discard requires confirmation and stays in Profile after completion.
- Leaving the workspace with unsaved changes offers Save and leave, Discard and leave, and Keep editing. Save failure keeps the user in Profile with the draft intact. The same rule applies to normal native window close and browser unload where supported; abrupt process termination is not a saved-draft guarantee. While a save is pending, a normal close waits for its result rather than abandoning it.
- A stale-write conflict retains the current draft and offers an explicit reload of the latest saved Profile with a discard warning. Do not automatically overwrite or merge. A lost save acknowledgment is reconciled against the submitted candidate; if that exact candidate is already stored, return it as the successful save instead of reporting a false conflict or creating another Profile.
- Loading, first-use empty, unavailable storage, malformed record, unsupported version, saving, save failure, conflict, and success are distinct states. An unreadable record is retained and never replaced with a blank Profile. Recovery offers Retry without destructive reset as the default.

### Persistence and extensibility

- Introduce a Profile domain module with a versioned Profile record, canonical career-content payload, enabled section identities, and workspace section order. Reuse the complete adopted ResumeData payload and defaults instead of defining a reduced competing resume schema. Give the Profile its own stable identity, created/updated timestamps, and envelope version; do not confuse that version with the existing resume-record version.
- Expose one typed Profile repository boundary: load the saved Profile or report its confirmed absence; save a candidate against the last-read snapshot; return the canonical stored snapshot. A first save requires that no Profile already exists. Errors distinguish unavailable storage, unreadable/unsupported data, validation failure, and conflict.
- Implement native storage in the app-managed local data area separately from the resume library and edit-job records. Reuse the repository's existing synchronization, validation, atomic replacement, and comparison-before-save approach where appropriate. Profile writes must not depend on a viewer being mounted or on Codex connectivity.
- Native commands validate the Profile envelope and full canonical payload before publication. Use the existing generated resume validation contract; do not trust frontend validation alone or handwrite a partial native resume schema. Return the exact normalized stored snapshot and use it for subsequent comparisons, avoiding conflicts caused solely by read-time normalization.
- Browser development uses its own clearly separated localStorage Profile namespace through the same repository interface. It does not read or claim to update the desktop Profile. Development UI/storage errors remain observable rather than falling back to an empty in-memory profile.
- Persist the complete document, including supported extension fields, optional content, hidden item flags, and untouched presentation metadata. Preserve item identities and data outside the edited field. Hiding in PDF metadata never hides an item from Profile editing or removes it from storage; show a contextual indicator for retained hidden content.
- New Profile storage is additive. Do not automatically import a fictional sample, choose one existing resume as authoritative, rewrite existing resume files, or run another experience migration merely because Profile was opened. Reuse the existing bullet-only schema and existing migration behavior for resume compatibility.
- Section configuration describes UI behavior, while the canonical content contract owns validation and persistence. Future resume generation can consume a saved Profile snapshot; it must not require extracting information from rendered form controls or maintain a second copy of each field.
- Any necessary shared-schema changes must cover read/write validation, native validation artifacts, canonical date and bullet normalization, fixtures, and consumers together. Preserve the current legacy resume migration, backups, renderer behavior, and Codex targeting contracts.

### Interaction quality and accessibility

- Match JobMutt's existing typography, spacing, themes, and shared controls. Use clear headings, short helper text, visible labels, and restrained secondary controls. Avoid raw schema names, provider settings, JSON editors, and dense tables as the primary form UI.
- Use a compact section navigator on wide windows and a section chooser on narrow windows. Keep one main reading/editing column. Personal details can use two columns when space permits; long descriptions and bullets occupy the full form width.
- The primary acceptance size is the actual 800 by 600 desktop window, with an additional 1280 by 800 check and a 320-pixel browser-width reflow check. Long URLs, titles, and bullet text must wrap without horizontal page scrolling. Persistent save actions leave enough content clearance to reach the last input and action.
- Provide visible keyboard focus, proper heading order, associated errors, announced save/error status, and context-specific accessible names such as Remove bullet 2 from Software Engineer at Example Studio. Controls cannot rely on hover, color, drag gestures, or icon appearance alone.
- Adding an entry, role, or bullet focuses its first field. Removing or moving one retains predictable focus on the nearest relevant control or the moved item. Opening and dismissing menus and confirmations restores focus to the invoking control. Keyboard shortcuts do not override text selection or IME behavior.
- Collapse long sections and entries without losing values. Verify a stress fixture with 50 experience entries and 20 bullets per entry, plus other sections; this is a practical regression fixture, not a product limit or an unmeasured performance promise. Avoid rerendering rich-text editors unrelated to the changed entry when it produces observable input lag.

## Testing Decisions

- **Proposed primary seam:** the user-visible Profile workflow through the application and its Profile repository: open Profile, edit content and structure, save, leave, remount or relaunch, and reopen. This extends the existing app-to-repository workflow seam. The native packaged run exercises the same journey against real local storage rather than a second product interface.
- Good tests assert observable behavior: visible fields and states, focus and keyboard actions, persisted/reopened content and ordering, absence of lost text, rejected stale writes, and unchanged existing resumes. Avoid testing private hooks, registry structure, component decomposition, or incidental function call counts.
- Use the existing frontend application-workflow tests, guided experience editing tests, browser repository restart tests, native isolated-directory repository tests, canonical snapshot tests, and packaged WebView2 verification harness as prior art. Add controllable failures at the repository/storage boundary rather than mocking each field or UI component.
- Test the Profile workspace, canonical content validation through its repository, and native load/save integration. Add focused lower-level contract tests only for invariants that a full workflow cannot establish precisely, such as atomic-write failure preservation, stale-snapshot protection, and native/frontend agreement on the bullet-only contract.
- Cover first launch without samples or unintended writes; incremental section discovery; enabling an empty section; one example of every supported content type; custom sections; populated optional fields; stable identities; section/item/role ordering; save/reopen; and untouched metadata and extension fields. Assert every supported content field survives a round trip, not merely that a schema accepts the payload.
- Cover adding, editing, removing, undoing, and reordering bullets in normal experience, subordinate roles, and custom experience sections; duplicate bullet text; many bullets; blank cleanup; punctuation; literal special characters; ordinary multiline paste; explicit Paste bullets; keyboard Enter; and IME composition. Verify persisted bullets remain string arrays without legacy description fields.
- Cover current roles, year-only dates, month precision, partial dates, original date text, and invalid structured input without fabricated precision. Cover rich-text preservation in non-experience fields, project/portfolio mapping, keyword editing, optional numeric levels, and references.
- Cover partial-entry saves, dirty versus clean state, full-session discard, leave/save/discard/stay choices, save deduplication, storage failure followed by retry, lost acknowledgment reconciliation, and conflicts with a newer saved Profile. Verify neither errors nor retries alter the draft unexpectedly or overwrite another saved version.
- Cover malformed and unsupported saved records, missing/unavailable storage, first-save races, atomic replacement failures, and round trips using a newly constructed repository. Preserve the original bytes on failed validation/publication. Corrupt Profile state must not prevent access to healthy saved resumes.
- Verify photograph choose/replace/remove with Save and Discard, persistence after the original selected file is unavailable, and native offline relaunch. Use a synthetic test image and synthetic career data.
- Exercise keyboard-only completion, contextual accessible labels, focus after add/reorder/remove, confirmation dismissal, status/error announcements, light and dark themes, the default desktop size, narrow reflow, and the long-profile fixture. Include actual visual inspection; DOM assertions alone do not establish usable layout.
- Extend the existing packaged Windows harness with an isolated Profile journey: create content across several sections, add multiple experiences and bullets, save, close the real executable, relaunch, and verify identical saved values and order through the UI and native storage. Ensure the Profile store and assets use an explicit isolated test directory; the existing resume-only override is not sufficient by itself. Verify the saved resume library remains unchanged.
- Required implementation checks: focused frontend workflow/contract tests, native persistence tests, TypeScript checking, production frontend build, Rust formatting/build, and the packaged native Profile journey. Rebuild the debug executable after native tests before running the harness, following the repository's existing verification order.
- Report source/test results, browser layout inspection, and packaged/native persistence evidence separately. This feature requires no live provider request or account connection. Existing Codex behavior needs regression coverage where shared code changes, not a new paid inference run merely to qualify Profile forms.
- **Testing boundary approved on 2026-10-24:** the user selected "Use this testing boundary" for the Profile workflow from editing through save and reopen, a real desktop close/relaunch persistence check, and keyboard/layout checks. Implementation evidence is recorded in [Profile verification](../verification/0004-modular-profile.md).

## Out of Scope

- Implementing this feature during the specification task.
- Remote issue publication, a pull request, or pushing code; this project uses local Markdown issues.
- Automatically creating, updating, or synchronizing resume documents from Profile; resume generation can build on the saved snapshot in a later issue.
- Resume PDF import, extracting existing resume data into Profile, AI writing or scoring, job matching, application tracking, and cover-letter authoring.
- Cloud accounts, cloud sync, collaboration, multiple Profile identities, and integration with the separate MuttJobs application.
- A complete template/style designer, raw metadata editor, photo cropping studio, or arbitrary custom-field schema builder.
- Migrating non-experience descriptions to bullet arrays or changing the established experience bullet representation.
- Automatic merge of conflicting Profile drafts, autosave, or guaranteed recovery of unsaved edits after a crash or forced termination.
- Unrelated redesign of the resume library, PDF viewer, Codex connection controls, or durable edit-job system.

## Further Notes

- The user's central requirement is usable, modular data entry: start with defaults, add sections and entries when needed, and keep every experience body as an expandable list of independent bullets. These interaction details are acceptance criteria, not optional polish after persistence is complete.
- Explicit Save/Discard, one local Profile, and progressive disclosure are specification decisions chosen to fit the current app. The Profile starts from blank canonical defaults rather than the library's fictional resume generator.
- The existing guided experience editor already demonstrates bullet arrays, subordinate roles, and Save/Discard behavior. Extend its reusable patterns without treating its current layout or focus behavior as the completed UX for this larger workspace.
- Related local issues: [local resume library and viewer](0001-local-resume-library-and-viewer.md) and [targeted resume editing](0003-codex-targeted-resume-edits.md). Related verification: [guided experience](../verification/0002-guided-experience.md).
- Unrelated working-tree changes were preserved. The Profile implementation, checks, review outcomes, and desktop evidence are recorded in [Profile verification](../verification/0004-modular-profile.md).
