# Issue 0001 verification

Verified on Windows with WebView2 on 2026-10-08. The approved boundary is the library → create → open → restart workflow with isolated native files, plus browser layout, zoom, and text selection.

## Automated checks

- `npm test`: 9 tests pass. Real preview storage exercises creation, complete schema validation, stable content after reopening, matching titles with distinct IDs, deterministic ordering, idempotent retries, corrupt records, failed reads/saves, and a selection that disappears before opening.
- `npm run test:native`: 5 integration tests pass against temporary folders and the public Rust repository. They cover persistence across repository restart, corrupt/unsupported files, interrupted writes, reconciliation without replacement, folder failures, missing files, and traversal rejection.
- TypeScript checks and the Vite production build pass. The debug Tauri executable builds successfully. Rust formatting passes.

## Native workflow and layout

`scripts/verify-native.mjs` launches a copy of the embedded-asset debug executable with `JOBMUTT_TEST_RESUME_DIR` and a fresh `WEBVIEW2_USER_DATA_FOLDER`, closes it, and launches it again. Tests use a temporary folder, never the normal application library. Screenshots, extracted PDF text-layer content, and the detailed receipt are generated under ignored `.verification/native`.

Observed outcomes:

- First launch shows an empty library without creating a file. Two immediate creation clicks publish one document. The saved sample opens automatically.
- Returning lists the saved document. Closing and reopening the executable starts on the library, retains identical file bytes and identity, and permits keyboard opening.
- The sample renders as a selectable, locally generated vector PDF. Zoom redraws the page; fit width avoids horizontal overflow at 800 × 600. The page scrolls fully. The viewer also works at 1280 × 800.
- The representative upstream Azurill fixture renders three A4 pages, containing all twelve built-in sections and a custom experience section. Rich nested list text is present. Hidden-item and author-note sentinels are absent from the PDF text layer.
- Letter and free-form metadata are honored. A longer name fits; long descriptions remain reachable. Long A4 content flows onto additional pages, and the final continuation paragraph is present. Free-form content extends the page vertically.
- Blocking font requests produces a separate preview error with the saved-data assurance. Restoring those requests and retrying displays the document; the stored record remains identical.
- External page requests are blocked through WebView2 request interception. Worker targets lack that interception API, so their `fetch` is guarded before module execution. Only embedded `tauri.localhost` asset requests and local `ipc.localhost` calls are allowed. The cold-profile run passes without any external request or runtime exception. This is an app-level network boundary check; it does not disable the computer's network adapter.

## Collaborative browser

T3 preview checks confirmed creation, return to the populated library, reload starting on the library, selectable PDF text, zoom, fit width, and layout at 800 × 600 and 1280 × 800. PDF.js rebuilt the canvas when zoom changed. Native screenshots independently establish the packaged WebView2 layout and bundled-asset behavior. The preview library is separate browser storage and is not evidence of native file persistence.

## Reference parity and adaptations

The adopted source is Reactive Resume revision `190825ccfabb8a0e8c77620230ec9714b4e469cb`. `vendor/reactive-resume/UPSTREAM.json` lists 133 files from its schema, templates, semantic styles, Forme pipeline, font catalog, and supporting utilities. Comparison with the pinned checkout found one change: a tuple type annotation in `stylesheet/values.ts` for TypeScript 6 compatibility, with no runtime change. The MIT notice is retained. Source links and the detailed parity boundary remain in the local issue.

JobMutt changes persistence from an authenticated server to native JSON files; adapts sample creation to four coherent fictional personas; omits the sample portrait; uses the upstream Azurill/A4 typography with a green accent; and provides a reading viewer rather than an editor. Search, grid thumbnails, tags, editing, template selection, import/export, and cloud features remain outside this milestone.

Fonts are bundled for IBM Plex Serif, Fira Sans Condensed, Noto Serif, Noto Sans, Noto Sans Symbols 2, and Noto Emoji, alongside their OFL notices. Standard PDF fonts are supported. Other saved font families produce an explicit display error rather than a remote download. Broad international-script and every-template visual qualification are not claimed by these fixtures.

The build reports large lazy renderer chunks; the WASM engine, PDF.js worker, and required font files ship locally. Existing dependency audit findings in the starter's shadcn CLI toolchain were not changed by this feature.

## Review

Standards and spec reviews run independently against the starter/spec baseline `23203396c290faa6a6726609823b172075fbd0ee`. Findings and their resolutions are recorded below after review.
