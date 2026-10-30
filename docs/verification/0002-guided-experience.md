# Guided work experience and resume version 2

Implemented 2026-10-08 at the user's request.

Open a resume and choose **Edit work experience**. Company, title, location and dates have separate fields. Each position's body consists of individual responsibility/achievement bullets, with Add, Move up/down and Remove controls. Nested roles and custom experience sections use the same controls. Save changes persists the document and returns to the PDF; Discard leaves the saved content alone. Navigation out of the editor is disabled until Save or Discard. Storage errors retain the draft.

The resume envelope is now `version: 2`. Experience entries and their nested roles replace the HTML `description` field with `bullets: string[]`, including custom sections whose type is `experience`. Empty arrays are allowed. Every saved bullet must contain nonempty plain text without HTML or line breaks. Other section bodies retain their existing contract. Example position body:

```json
{
  "bullets": [
    "Built accessible planning tools.",
    "Documented decisions to keep projects moving."
  ]
}
```

Version 1 resumes upgrade on library loading or opening, then persist as version 2. The converter keeps paragraph/list/line boundaries and existing wording, removes bullet markers and HTML formatting, and decodes entities. It does not generate accomplishments, metrics or new claims. Hidden entries, nested roles and custom experience sections are visited. Invalid records remain untouched and appear as library warnings.

Native originals are preserved under the resume directory's `backups-v1` folder before a synced temporary file atomically replaces the original. Writes compare the previous record and serialize within the repository so stale edits cannot overwrite a newer save. Browser preview upgrades preserve the original localStorage value under `jobmutt.preview.backups.v1.<id>`; its existing library key namespace remains stable. IDs and timestamps are preserved during migration.

`npm run migrate:resumes` applies the same canonical converter to the desktop library. An absolute directory can be supplied after `--`. This command is for migration while other writers are idle. Already migrated files are skipped. The active sample fixture uses the new contract; `legacy-sample.json` remains a regression fixture for migration.

The PDF templates derive escaped list markup from bullet arrays at rendering time. Existing semantic description/style bindings remain compatible, so bullets participate in the PDF's visibility, styling and pagination. The accessible reading surface renders actual list items directly from the arrays.

Verification:

- 21 frontend tests pass: migration and strict schema validation, hidden/custom/nested content, backups, restart persistence, guided editing and reorder/remove, storage failure retention, stale saves, repeated saves of new positions/roles, accessible list items, semantic PDF bullet nodes, and existing library/viewer recovery flows.
- 7 native repository tests pass, including migration with exact original-byte backups, atomic replacement/reopen, stale-save rejection and legacy-body rejection.
- Production TypeScript/Vite build passes. The existing large-bundle warning remains.
- The existing desktop library contains one version 2 resume with two experience bullets and no experience description. Its backup is version 1; ID, creation time and update time match.
- The connected browser-preview resume migrated to version 2 with two experience bullets. Browser DOM inspection confirms the guided editor's separate fields and bullet controls, with no horizontal overflow at 1280px. Collaborative preview screenshots could not be captured because its snapshot tool failed, so this is DOM evidence rather than a screenshot review.

Native storage tests and inspected disk records establish persistence. A fresh packaged desktop interaction and PDF visual review have not been performed for this change.
