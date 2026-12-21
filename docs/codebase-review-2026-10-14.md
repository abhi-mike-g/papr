**papr codebase review — 14 October 2026**

The most consequential limitations are in saving, backup integrity, diagram history, and offline operation. Several can lose work or make it appear safely saved when it is not. These deserve attention before adding more writing features.

This review covers the current working tree across routes, the editor and its extensions, binder, corkboard, diagrams, research, snapshots, settings, fonts, persistence, export formats, compiler workers, service worker, build tooling, and test/CI configuration. The source/test/script inventory contains 289 authored files and approximately 32,034 lines, excluding temporary audit probes. Generated bundles and third-party binaries were inspected where relevant, not audited as third-party source code. Existing uncommitted changes were preserved.

“Reproduced” below means an isolated test demonstrated the behavior. “Code finding” means the implementation establishes the limitation, but its complete user flow was not reproduced. “Scope limitation” describes functionality the application currently does not provide; it is not necessarily a defect against the intended MVP.

**Validation and confidence**

- `bun run check`: zero errors and zero warnings.
- `bun run lint` and `bun run check:boundaries`: passed; the report also passes Prettier.
- Existing Vitest suite: **79 files, 488 tests passed**.
- Production build: passed. Its service-worker precache contains **332 entries, 13,344.12 KiB**; this is asset size, not a measured compressed transfer size.
- Selected existing Chromium suites (`pwa`, `research`, `nfr`): **10 tests passed**.
- Seven temporary unit probes reproduced failed-save handling, incomplete flushes, both diagram duplication problems, snapshot-only diagram deletion/omission, metadata overwrites, and partial backup restoration.
- Browser probes reproduced stale-tab overwrites, preview/PDF title differences, and failed offline Typst restart. A regression assertion requiring an offline project deep link to reload successfully **failed**, with a blank page and incorrect asset paths.
- The full browser suite, Firefox, WebKit, mobile devices, and failure behavior on real exhausted disks were not exercised. Persistence failure probes used injected errors and an in-memory OPFS mock.
- The existing 3,000-paragraph performance smoke passed in this run: 283 ms to reopen and 49 ms for its measured keystroke. This is encouraging for that workload, not evidence of unlimited document/project size.

Temporary probes were removed from application/test directories after the review. Copies and logs are under `/tmp/papr-review-*` for this workspace session. No application fixes are included in this report.

**Findings, ordered by practical priority**

**1. High — Save failures can silently discard the pending save. Reproduced.**

The debounced saver clears `pending` before awaiting the storage write. If a write fails, the pending value is gone, `dirty` becomes false, and another `flush()` does not retry it. Timer-triggered saves discard the promise without presenting a save error. The status bar independently says “saved locally” based on whether persistent storage was granted, not whether the current content was written. A quota or I/O failure can therefore leave the editor showing unsaved work under a reassuring status.

There is a second related defect: once a save is in flight, another `flush()` returns immediately instead of waiting for it. Export, snapshot, or navigation code that awaits `flush()` can read the previous stored version. Both behaviors were reproduced with controlled promises/errors.

Evidence: [debounced-saver.ts](../src/lib/editor/debounced-saver.ts:31), [StatusBar.svelte](../src/lib/workspace/StatusBar.svelte:15), [RichTextEditor.svelte](../src/lib/editor/RichTextEditor.svelte:137). Fix direction: serialize writes, retain failed content, make flush wait for outstanding work, and expose actual saving/saved/error states.

**2. High — Project duplication is incomplete, and embedded diagrams are shared between copies. Reproduced.**

`duplicateProject()` copies document records and project metadata but does not copy assets, diagram scenes, or snapshots. A duplicated standalone diagram has no scene; duplicated research documents have no backing files. Embedded diagram IDs remain identical, so the original and copied document refer to the same scene. Editing that drawing affects both projects; removing its stored scene can break both.

Evidence: [project-repo.ts](../src/lib/persistence/project-repo.ts:73). Fix direction: duplicate through a complete project graph, copy blobs, and remap every document, asset, and embed reference.

**3. High — Diagram removal, undo, and snapshots do not preserve drawings safely. Reproduced in repository probes; direct Remove behavior established by code.**

The diagram Remove button immediately deletes the stored scene before deleting the editor node. Ordinary editor undo can restore the reference without restoring the drawing. Keyboard deletion uses a different cleanup path: garbage collection scans current documents but ignores snapshots. Backups also gather diagram owners from current documents only. A drawing present solely in an old snapshot can therefore be omitted from backup and deleted locally.

The advertised five-minute grace period is measured from the drawing’s last save, not from its removal. A long-unchanged drawing can be collected immediately after deletion. Also, snapshots contain document JSON rather than historical copies of scenes, so reverting text does not revert subsequent edits inside an embedded drawing.

Evidence: [DiagramEmbedView.svelte](../src/lib/editor/extensions/diagram/DiagramEmbedView.svelte:52), [diagram-gc.ts](../src/lib/persistence/diagram-gc.ts:22), [export.ts](../src/lib/persistence/export.ts:230), [snapshot-repo.ts](../src/lib/persistence/snapshot-repo.ts:12). Fix direction: preserve references from history and undo, record removal time separately, and version scene payloads where snapshots promise restoration.

**4. High — Two tabs can silently overwrite each other’s work. Reproduced in Chromium.**

Open the same note in two tabs, save changes in the first, then edit the stale second tab. Reloading shows only the second tab’s version. Saves replace the whole content without a revision check, merge, editing lock, or conflict notification. Single-user operation still needs protection against multiple windows.

Evidence: [document-repo.ts](../src/lib/persistence/document-repo.ts:88), [RichTextEditor.svelte](../src/lib/editor/RichTextEditor.svelte:248). Fix direction: add revision-aware writes and either a single-editor lock or an explicit conflict/reload flow.

**5. High — A failed backup restore leaves a partially restored project. Reproduced.**

Import commits project/document/asset/diagram records in IndexedDB and then writes the binary files to OPFS. If a blob write fails, import rejects but the project remains committed with missing files. The probe injected a write failure and verified that a second project and its broken asset record remained. Research import similarly creates its document before the asset write completes.

Evidence: [export.ts](../src/lib/persistence/export.ts:459), [import-source.ts](../src/lib/research/import-source.ts:30). Fix direction: stage files, publish records only when restoration is complete, and clean up failed staged imports.

**6. High — Page setup and labels can overwrite each other’s saved metadata. Reproduced.**

The mounted project object is reused when writing the entire metadata object. It is not refreshed after each change. Creating labels and subsequently saving page setup can erase those labels; creating a label after changing page setup can restore the old setup. This can also corrupt the labels’ display on a later reload even though documents still reference their IDs.

Evidence: [page-setup.ts](../src/lib/editor/print/page-setup.ts:114), [BookMode.svelte](../src/lib/editor/BookMode.svelte:271). Fix direction: update individual metadata fields transactionally against the latest stored record, and keep the mounted project state current.

**7. High — Refreshing a project URL offline produces a blank application. Reproduced in Chromium.**

The service worker returns the cached `/` HTML for an offline request to `/project/<id>`. In the tested production build that HTML uses relative asset paths. The browser then requests `/project/_app/...` instead of `/_app/...`, and even attempts `/project/service-worker.js`. The application cannot bootstrap. This is distinct from opening the cached dashboard and navigating to a note, which the existing offline test successfully covers. The existing deep-link reload test leaves the network online.

Evidence: [service-worker.ts](../src/service-worker.ts:49), [vite.config.ts](../vite.config.ts:15), [pwa.test.ts](../tests/pwa.test.ts:30), [pwa.test.ts](../tests/pwa.test.ts:62). Fix direction: serve a route-independent offline shell with correctly rooted assets, and test offline refreshes of every route family.

**8. High — Typst cannot reliably restart offline after its first successful use. Reproduced in Chromium.**

After compiling online, returning to the dashboard, disconnecting, and reopening the project, Typst reported `Failed to fetch` and produced no preview. Cache inspection found no `.wasm` or `/typst-assets/` entries. The precache excludes these payloads, and the runtime cache covers font-destination requests, not compiler fetches. LaTeX also has excluded runtime scripts/WASM; its data-pack cache alone does not establish complete offline startup. The existing LaTeX offline test keeps an already loaded engine alive.

Evidence: [vite.config.ts](../vite.config.ts:48), [service-worker.ts](../src/service-worker.ts:23), [typst-worker.ts](../src/workers/typst-worker.ts:31), [latex-offline.test.ts](../tests/latex-offline.test.ts:48). Fix direction: explicitly cache and validate each feature’s complete runtime, distinguish downloaded/offline-ready state, and test reopening after a reload or restart. LaTeX cold-start behavior itself was not reproduced in this audit.

**9. High — General LaTeX package availability is unfinished in the default configuration. Code finding and documented release gap.**

The default package endpoint is `/tex-store/`, populated by three handcrafted test packages. The real package store is a release-preparation task. Documents using dependencies outside the core and fixture can fail even with a working internet connection. The UI’s first-use message also estimates approximately 123 MB for LaTeX core loading, a significant cost for constrained devices or connections.

Evidence: [constants.ts](../src/lib/typeset/latex/constants.ts:21), [make-tex-store-fixture.ts](../scripts/make-tex-store-fixture.ts:1), [release-prep.md](release-prep.md:7), [latex-worker.ts](../src/workers/latex-worker.ts:76). Fix direction: publish and exercise the real store against representative documents before claiming broad LaTeX support.

**10. Medium — Backups can omit the latest changes or preserve stale project metadata. Code finding.**

The typesetting export menu invokes backup without first flushing its content saver. Rich-text exports flush document text but do not explicitly flush an open embedded drawing. The archive manifest also takes the passed-in project object rather than rereading the stored project: after changing page setup, labels, or the typesetting engine, that object can be stale. This compounds the in-flight flush problem in finding 1.

Evidence: [TypesetMode.svelte](../src/lib/typeset/TypesetMode.svelte:357), [NoteMode.svelte](../src/lib/editor/NoteMode.svelte:107), [export.ts](../src/lib/persistence/export.ts:230). Fix direction: use one coordinated backup checkpoint for text, scenes, and fresh project metadata.

**11. Medium — Backup validation is too shallow to guarantee a valid restored project. Code finding.**

Parsing checks the format name and schema version, then casts JSON into record types. It does not validate the complete record schema, document tree, uniqueness of identifiers, or presence of required blob payloads. Missing blobs are skipped while their records can still be created. ZIP input is fully decompressed into memory without explicit entry-count or expanded-size limits. Malformed or unexpectedly large imports can leave unusable data or exhaust the tab’s memory. This is an input-hardening finding, not a demonstrated code-execution exploit.

Evidence: [export.ts](../src/lib/persistence/export.ts:291), [export.ts](../src/lib/persistence/export.ts:393), [export.ts](../src/lib/persistence/export.ts:459). Fix direction: validate the complete archive before persistence, reject missing payloads, and impose resource limits.

**12. Medium — Worker crashes and cancellation can leave operations pending indefinitely. Code finding.**

The Typst, LaTeX, and export clients resolve requests through `onmessage`, but have no corresponding worker error/message-error handling or request timeout. Engine disposal clears pending maps without settling their promises. If a worker crashes, fails to start, or is terminated during an operation, the caller can remain stuck waiting or displaying a busy state.

Evidence: [typst-engine.ts](../src/lib/typeset/engines/typst-engine.ts:33), [latex-engine.ts](../src/lib/typeset/engines/latex-engine.ts:61), [export.ts](../src/lib/persistence/export.ts:49). Fix direction: reject outstanding work on error/disposal, provide cancellation, and bound stalled requests.

**13. Medium — The typesetting file model cannot represent a typical asset-rich project. Code finding and scope limitation.**

The compiler interface accepts `Map<string, string>` source files. The UI offers a flat create/rename/delete list, without a binary asset import/mounting path for images, PDFs, or custom fonts. Names are not checked for uniqueness: two records can have the same name, but conversion to the compiler’s Map silently retains only one. Entry-file selection is heuristic rather than a project setting. Source editor instances are recreated on file switches, so undo history is not retained per file.

Evidence: [engine.ts](../src/lib/typeset/engine.ts:47), [TypesetMode.svelte](../src/lib/typeset/TypesetMode.svelte:74), [TypesetMode.svelte](../src/lib/typeset/TypesetMode.svelte:206), [FileTree.svelte](../src/lib/typeset/FileTree.svelte:41). Fix direction: model unique paths and binary files, expose an entry-file setting, and preserve editor state per file.

**14. Medium — “Exact export preview” and PDF output differ. Reproduced in Chromium.**

The print route adds a document-title heading through `includeTitle: true`; the in-app exact preview does not. The probe confirmed zero `.doc-title` elements in preview and one in the print route. That extra heading consumes space and can shift page breaks. The regular editable print layout is explicitly approximate, which is an intentional tradeoff; the separate exact-preview claim is the problem here.

Evidence: [ExactPreview.svelte](../src/lib/editor/print/ExactPreview.svelte:68), [print route](../src/routes/project/[id]/print/+page.svelte:39). Fix direction: feed identical content and options into both consumers and compare pagination results in regression tests.

**15. Medium — Export formats lose meaningful content and formatting. Code finding, partly deliberate.**

DOCX and RTF replace images/diagrams with text placeholders and export math as LaTeX source. DOCX also omits paragraph alignment, text color, and table-span mappings present in the editor. ODT preserves more visual content but still exports math as source, and its page layout is hardcoded rather than drawn from project page setup. RTF likewise hardcodes page geometry. Selecting a format therefore does not imply a faithful rendering of the writing surface.

Evidence: [docx-render.ts](../src/lib/editor/export/docx-render.ts:24), [rtf-render.ts](../src/lib/editor/export/rtf-render.ts:250), [odt-render.ts](../src/lib/editor/export/odt-render.ts:277), [odt-package.ts](../src/lib/editor/export/odt-package.ts:127). Fix direction: document capabilities per format and prioritize native images, equations, table spans, and page-setup propagation.

**16. Medium — Whole-book publishing is limited to EPUB; most exports act on one chapter. Scope limitation.**

PDF, DOCX, ODT, RTF, Markdown, HTML, TXT, and JSON use the active document. EPUB traverses the project, and ZIP backs it up. There is no assembled manuscript PDF/Word export, book-wide pagination, or publishing controls for front matter, chapter inclusion, headers, and footers. This materially limits the long-form writing workflow even though individual chapter export works.

Evidence: [actions.ts](../src/lib/editor/export/actions.ts:58), [BookMode.svelte](../src/lib/editor/BookMode.svelte:311), [BookMode.svelte](../src/lib/editor/BookMode.svelte:405). Fix direction: add an explicit manuscript assembly/export model.

**17. Medium — Rich-text images remain dependent on external URLs. Code finding.**

The image dialog stores the submitted URL directly in the editor node; it does not import the image bytes into the asset repository. Such images can disappear offline or when the source changes, and opening a document can make external image requests. HTML/EPUB output and backups do not automatically turn these into self-contained local assets. ODT explicitly retains HTTP image references. The settings statement that only LaTeX package resolution uses the network is consequently too broad; user-initiated research fetches are another implemented exception.

Evidence: [EditorRibbon.svelte](../src/lib/editor/EditorRibbon.svelte:137), [odt-render.ts](../src/lib/editor/export/odt-render.ts:208), [LocalFirstSettings.svelte](../src/lib/settings/LocalFirstSettings.svelte:27). Fix direction: import image bytes, rewrite references to managed assets, and describe network behavior accurately.

**18. Medium — The Vim setting is not applied to the typesetting editor. Code finding.**

Settings promises Vim mode in both code blocks and the typeset editor. Code blocks subscribe to the setting and call `setVim`; `TypesetMode` creates the same editor handle but only calls `setLanguage`. That leaves the advertised typesetting behavior unwired. Other keyboard shortcuts are explicitly not remappable in this release.

Evidence: [KeybindingsSettings.svelte](../src/lib/settings/KeybindingsSettings.svelte:33), [CodeBlockView.svelte](../src/lib/editor/extensions/code-block/CodeBlockView.svelte:65), [TypesetMode.svelte](../src/lib/typeset/TypesetMode.svelte:211). Fix direction: connect the shared setting to every typeset editor instance.

**Additional product and operational boundaries**

| Area | Current limitation and practical effect | Evidence |
| --- | --- | --- |
| Recovery and portability | Storage stays within the current browser/origin. ZIP export is manual and per project; there is no automatic external backup, whole-library restore, cross-device sync, or trash-based recovery. Browser persistence permission is useful but is not a separate backup. | [persist.ts](../src/lib/persistence/persist.ts:24), [export.ts](../src/lib/persistence/export.ts:437), [LocalFirstSettings.svelte](../src/lib/settings/LocalFirstSettings.svelte:15) |
| Import and search | The dashboard imports papr ZIP backups, not ordinary DOCX/ODT/Markdown manuscripts. Project search matches project names, not chapter text, research contents, or PDF text. A Markdown parser exists for serialization/tests but is not exposed as a file-import workflow. | [Dashboard.svelte](../src/lib/dashboard/Dashboard.svelte:82), [filter.ts](../src/lib/dashboard/filter.ts:14), [render.ts](../src/lib/editor/export/render.ts:30) |
| Research | URL import depends on cross-origin fetch and offers pasted HTML when that fails. Sanitization drops images/media/styles. The PDF viewer draws canvases without a text layer, so it provides no native text selection, searchable text, document reading order for screen readers, or annotation/citation workflow. | [ImportSourceDialog.svelte](../src/lib/research/ImportSourceDialog.svelte:47), [sanitize-html.ts](../src/lib/research/sanitize-html.ts:1), [PdfViewer.svelte](../src/lib/research/PdfViewer.svelte:23) |
| History | The exposed snapshot workflow is book/document-centric and manual. Comparison projects content into plain-text lines, hiding formatting-only and drawing-content changes. Large diffs deliberately fall back to coarser changed blocks. | [book-history.svelte.ts](../src/lib/snapshots/book-history.svelte.ts:36), [diff.ts](../src/lib/snapshots/diff.ts:47), [diff.ts](../src/lib/snapshots/diff.ts:81) |
| Large projects | Backups collect all blobs in memory; import decompresses on the main thread; project opening runs a global diagram-reference scan; the editor serializes/counts document content on changes, including word counting on selection moves. Pagination uses main-thread DOM work. These are scaling ceilings to measure, not a claim that the tested 3,000-paragraph document is slow. | [export.ts](../src/lib/persistence/export.ts:230), [diagram-gc.ts](../src/lib/persistence/diagram-gc.ts:22), [RichTextEditor.svelte](../src/lib/editor/RichTextEditor.svelte:179), [paginate.ts](../src/lib/editor/print/paginate.ts:102) |
| Browser/device support | Binary storage calls OPFS directly without an alternate blob store. File-picker fallback exists, but that does not replace OPFS. Browser tests install Chromium only; Firefox/WebKit/mobile behavior is unverified. Fixed dashboard/sidebar and split-pane layouts provide limited small-screen adaptation. | [opfs.ts](../src/lib/persistence/opfs.ts:5), [fsa.ts](../src/lib/persistence/fsa.ts:28), [ci.yml](../.github/workflows/ci.yml:41), [Dashboard.svelte](../src/lib/dashboard/Dashboard.svelte:184) |
| Language and collaboration | UI strings are English, EPUB language is hardcoded to English, and whitespace-based word counting does not properly segment languages without spaces. Accounts, collaboration, comments, and cloud sync are explicitly outside MVP scope. | [export.ts](../src/lib/persistence/export.ts:189), [word-count.ts](../src/lib/editor/word-count.ts:5), [ARCHITECTURE.md](../ARCHITECTURE.md:485) |
| Operational readiness | Release work remains for the real package store and PWA icons. BusyTeX asset sync checks file presence rather than verifying the pinned files' checksums/version; a stale asset set can survive a pin change. Service-worker precaching also downloads eligible lazy JS/CSS, despite deferred execution of those modules. | [release-prep.md](release-prep.md:7), [sync-busytex-assets.ts](../scripts/sync-busytex-assets.ts:42), [vite.config.ts](../vite.config.ts:48) |

**Recommended implementation order**

First address findings 1–6 so saving, duplication, history, and backup/restore can be trusted. Next fix offline deep links and complete feature-runtime caching, then replace the LaTeX fixture with a real release configuration. After those, improve manuscript export, format fidelity, and asset import. Add regression coverage for the reproduced failures as each change lands; the passing current tests demonstrate useful coverage but do not exercise these failure combinations.
