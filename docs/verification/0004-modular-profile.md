# Profile verification — local issue 0004

Verified on Windows on 2026-10-24 against the approved [specification](../issues/0004-modular-career-profile.md).

## Delivered behavior

Profile is a separate destination from My resumes. It begins with blank personal details and offers incremental section discovery, repeatable entries, optional fields, typed custom sections, rich text, photographs, private notes, and section navigation. The section registry covers every adopted resume content type except document-specific cover letters.

Experiences, subordinate roles, and custom experience sections use ordered plain-text bullet arrays. Draft controls support add, move, remove, undo, ordinary paste normalization, explicit list paste with preview, Enter insertion, and IME composition. Blank bullets are omitted on save without changing surviving row identities.

One workspace draft owns all changes. Save, discard, leave confirmation, failed-save retry, lost acknowledgments, conflicting edits, and malformed stored records have distinct behavior. Native persistence uses the full generated content validator, a cross-process file lock, snapshot comparison, and atomic replacement. Browser storage uses a separate namespace and Web Locks. Saved resumes are independent.

## Source and automated checks

| Check | Result |
| --- | --- |
| Full frontend suite, Vitest with thread pool | 7 files, 37 tests passed; includes 14 Profile workflow tests |
| Full native suite, Cargo offline | 23 tests passed; 1 existing live Codex test intentionally ignored |
| Profile native integration tests | 6 passed, including real Windows replacement denial and successful retry |
| TypeScript check and production frontend build | Passed |
| Rust formatting and debug desktop build | Passed |
| Isolated staged-source checkout | TypeScript and production frontend build passed without the pre-existing uncommitted changes |
| Standards and specification review | Both finished with zero unresolved findings |

Frontend checks cover complete editable content round trips, optional fields, untouched rich text and metadata, incomplete entries, enabled empty sections, stable identities, bullet ordering/undo/paste, nested roles, invalid dates and bullets, original date text, IME, dirty keywords, modal focus, recovery, conflicts, and browser first-save races.

Native checks cover fresh repositories, reloads, stale writes, concurrent writers, idempotent saves, malformed/future records, complete validation, unavailable directories, immutable identity, and preservation of original bytes when Windows denies atomic replacement.

## Desktop and browser engine evidence

Run native tests before rebuilding the executable, then run **node scripts/verify-native.mjs --profile-only**. The harness copies the real debug executable and uses synthetic data in its own resume, Profile, and WebView2 directories. External page/worker requests are blocked. It never uses the person's normal Profile store.

The passing journey establishes:

- Blank first use, personal details, multiple experiences, subordinate roles, ordered bullets, education, and rich project content save through the UI and native commands.
- The executable closes through its normal window-close path, exits successfully, relaunches, and reopens identical values and ordering. A dirty normal-close request offers the editing guard.
- A photograph survives removing the source file. Replacement, discard, invalid-file recovery, saved replacement, and saved removal work.
- Keyboard events navigate into Profile, edit a name, traverse controls, and save; Enter also creates the next experience bullet. Section creation focuses its first field.
- A fixture with 50 experiences and 20 bullets each, plus other sections, supports opening, editing, reordering, and saving while preserving all untouched entries. Collapsed entries do not mount their text inputs.
- Actual browser Web Locks defer a save while another same-origin context holds the lock. Competing first saves yield one successful writer and one conflict.
- The unrelated saved resume's bytes remain unchanged. The receipt contains no JavaScript exceptions.

The ignored .verification/native-profile directory contains receipt.json and screenshots at 800×600, 1280×800, and 320-pixel width. Visual inspection checked the personal-details form, experience form, long bullet list, section dialog, light/dark themes, visible focus, persistent save actions, and absence of horizontal page overflow.

The collaborative preview's snapshot operation timed out twice; verification continued through the repository's documented native WebView2 workflow. The harness now waits for the initial navigation to commit and for WebView2 shutdown before relaunch, and uses a bounded startup wait. Keyboard activation includes the Enter character event required by the native browser.

## Standards review

Five initial correctness findings were fixed: modal completion focus, invalid hidden date remnants, bullet error association/focus, keyword edits outside the workspace draft, and cross-tab save races. A later custom-dialog cancellation fallback was also fixed. The final standards review reported **0 unresolved findings**.

## Specification review

Four initial findings overlapped the storage/focus/date corrections above. A later check found missing focus for subsequent entries in custom Summary sections; the first-editable focus path now covers them. The final specification review reported **0 unresolved findings**, with no substantive scope creep.

Both review axes used the implementation's starting commit, 5f9c7da69e20dfa06d7cf69f01a510a3c0c91751, and the scoped staged changes. No review changes were made to unrelated work.

## Boundaries

No live provider inference or account connection is required for Profile editing or its acceptance tests. The existing paid Codex integration test was not run. Browser preview data remains separate from desktop files. Normal save/close persistence was verified; unsaved crash recovery and automatic conflict merging remain outside the specification.

Existing working-tree changes to the theme, guided resume editor, viewer, migration script, package settings, and their verification files remain uncommitted. The App integration is staged separately from those edits.

## Multiple profiles — 2026-10-30

The workspace now supports named profiles. **New profile** creates blank career details, **Current profile** switches between saved profiles, and **Profile name** renames the current profile through the existing Save/Discard flow. Switching a dirty profile offers Keep editing, Save and switch, or Discard and switch. The selected profile survives app restart.

The native store publishes one versioned `profiles.json` collection with an active profile ID. Browser preview uses `jobmutt.preview.profiles.v1`. Both read the original singleton when no collection exists and carry it forward on the first successful write, leaving the original saved data intact. Per-profile snapshot checks prevent stale edits; a save to another profile preserves the latest active selection and unrelated profiles. Collection writes retain the existing cross-process file lock or browser Web Lock and atomic publication boundary.

Validation for this change:

- All 49 frontend tests passed with `npm test -- --maxWorkers=2`, including 18 Profile workflow tests. The first unrestricted run had one resume-edit activity timeout; that test passed in isolation and in the complete two-worker run.
- All 10 native Profile integration tests passed, covering legacy migration, independent profile edits, persisted selection, concurrent additions, stale writes, malformed collections, and real Windows replacement failure/retry.
- TypeScript and the production frontend build passed. A separate `jobmutt-verification` executable exercised the real native application with isolated files.
- `node scripts/verify-native.mjs --profile-only` passed: creation, rename, isolated details, keep/save/discard before switching, close/relaunch with the last profile selected, original Profile preservation, unchanged saved-resume bytes during the profile-switching journey, and real browser Web Locks. The receipt contains no JavaScript exceptions.
- Visually inspected the actual native captures at 1280×800 and 320×740, including the creation dialog at 320px. The selector, name field, dialog controls, and save actions fit without horizontal overflow and use the existing interface styles.

Evidence is in ignored `.verification/native-profile/receipt.json`, `profiles-switcher-1280x800.png`, `profiles-switcher-320.png`, and `profiles-create-320.png`. The harness takes the switching journey's resume-byte baseline after the resume library's normal fixture normalization, so the assertion measures writes caused by profile operations.
