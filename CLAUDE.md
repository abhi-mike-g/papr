# papr — Local-first writing studio

## Spec-driven development — READ THIS FIRST
papr is built spec-first. Two companion docs are the source of truth; this file is the terse rule layer.
- **`ARCHITECTURE.md`** owns *what/how-built*: Functional Requirements (`FR-###`), Non-Functional (`NFR-##`), Decision Records (`DR-###`), the data model, module boundaries, traceability.
- **`Design.md`** owns *look/behaviour*: Screens (`SCR-##`), Components (`CMP-##`), Interaction patterns (`INT-##`), design tokens.

**Before building any feature:** read its `FR-###` (acceptance criteria + linked `DR`s) in `ARCHITECTURE.md` §9 and its `SCR-##` in `Design.md` §6. Build to the acceptance criteria.
**Definition of Done (every FR):** matches acceptance criteria · UI matches the referenced `SCR`/`CMP`/`INT` (production styling, not the wireframe skin — see "Design fidelity") · in the right module (no storage calls outside `persistence/`) · heavy deps lazy-loaded · survives save→reload · has a unit test (+ e2e if user-visible) · `bun run check` + `bun run lint` pass.
**Commits cite IDs:** e.g. `feat: book status cycle (FR-025, SCR-04, INT-04)`.
**Never diverge from a DR or FR silently** — change it in `ARCHITECTURE.md` and update this file in the same change.

## How to work a session — READ THIS SECOND
- **One FR-cluster per session.** Implement the bounded set of FRs the prompt names (a phase line from `ARCHITECTURE.md` §14), nothing beyond it. Do not sprawl into other phases "while you're here." If you notice adjacent work, list it for a later session instead of doing it.
- **Build order is fixed (§14).** Foundation + persistence (Phase 1) before anything that stores data. Do not implement a feature whose dependencies (per the traceability matrix §13) aren't built yet — say so and stop.
- **Phase 0 is complete.** The spikes (Yjs-backed TipTap; Typst `.typ`→SVG in a Worker; BusyTeX `.tex`→PDF via the `/papr-tex/` stub) ran and their code was discarded; findings live in `docs/spikes/phase0-REPORT.md` and are folded into the DRs (engine = texlyre-busytex; DR-008 decided Path A; AGPL licensing). The DR-009 fallback (ship the LaTeX chip disabled) remains available as a generic launch-risk escape hatch — invoke it explicitly, never silently.
- **Stop for review at the end of each cluster.** Finish the FRs, run `bun run check` + `bun run lint` + the tests, then summarize what was built (by FR ID) and stop. Do not start the next cluster.
- **Commit per cluster**, message citing IDs (see Git Conventions). Leave the tree clean so review + `git checkout .` work.
- **When unsure, ask or stop** rather than guessing at a requirement. A wrong assumption baked across files is more expensive than a question.

## Quick Context
- **Stack**: SvelteKit 2 + Svelte 5, TypeScript (strict), TipTap v3/ProseMirror, Dexie.js (IndexedDB) + OPFS + File System Access API, Tailwind CSS 4.
- **Package manager / runtime**: bun.
- **Build**: Vite (via SvelteKit), adapter-static for zero-server output.
- **Target**: Browser-only PWA. Local single-user use never requires any server (NFR-07). Optional additive services: the static LaTeX package store (DR-011); the encrypted cross-device sync server (DR-013), which papr operates for the official site (self-hosters can point papr at their own) and which stays off until the user links a device; post-MVP, collaboration sync (DR-008).
- **Framework note (DR-001)**: SvelteKit for a lean shell. React + ReactDOM ship ONLY for the lazy-loaded Excalidraw panel (Svelte wrapper via `createRoot`). Never pull React into the main bundle or use it elsewhere.

## Commands
- `bun dev` — Start dev server
- `bun run build` — Production build (static)
- `bun run preview` — Preview production build
- `bun run check` — Run svelte-check for type errors, then type-check `server/` (`check:server`)
- `bun run lint` — ESLint + Prettier check
- `bun run test` — Vitest unit tests
- Never bare `bun test` — that invokes Bun's built-in runner (no Vitest config: no fake-indexeddb, no jsdom, no vi.stubGlobal) and wrongly picks up the Playwright specs.
- `bun run test:server` — sync server tests (`bun test server/`, the one place Bun's own runner is used: `bun:sqlite` needs it)
- `bun run test:e2e` — Playwright end-to-end tests

## Architecture

### Project types → modes (DR-010)
Five project types; `/project/[id]` dispatches the `main` mode by `type`:
| type | mode (main) | binder? | spec |
|---|---|---|---|
| `note` | rich-text editor, single doc | no | SCR-03 |
| `book` | editor + binder + corkboard + snapshots | yes | SCR-04/10/08 |
| `typst` | typeset IDE, Typst engine (multi-file + preview) | yes (file tree) | SCR-05 |
| `latex` | typeset IDE, LaTeX engine (multi-file + preview) | yes (file tree) | SCR-05 |
| `diagram` | Excalidraw canvas (standalone) | no | SCR-06 |

`typst` and `latex` are **both shipped in v1** (DR-009), user-selectable, sharing one engine-agnostic typeset mode (SCR-05) behind a single `CompilerEngine` interface (DR-005). Engine chips switch the active engine; both are active. Build a real LaTeX compiler via **texlyre-busytex** (BusyTeX family, TeX Live 2026) in `latex-worker.ts` with the hybrid package strategy (DR-011). Only fall back to a disabled "coming soon" chip if LaTeX integration threatens the launch date (schedule risk only — licensing is settled, DR-011).

### Persistence — LAYERED, not IndexedDB-only (DR-003)
Local-first means data must never silently vanish. Three layers (plus optional Layer 4, encrypted sync), all behind repository modules in `src/lib/persistence/`. Components NEVER call Dexie/OPFS/FSA directly.

**Layer 1 — Structured data: Dexie.js (IndexedDB).** Small, queryable records:
```
projects   (id, name, type['note'|'book'|'typst'|'latex'|'diagram'], folderId, tags[],
            createdAt, updatedAt, metadata)
documents  (id, projectId, parentId, order, title, type['chapter'|'scene'|'note'|
            'research'|'folder'|'typeset-file'], engine?['typst'|'latex'], content,
            synopsis, label, status, metadata?)
diagrams   (id, ownerRef, sceneRef, thumbnail, updatedAt?)  // refs → OPFS; updatedAt = last save (orphan-GC grace)
assets     (id, projectId, kind['pdf'|'image'|'web'], blobRef, filename, meta)  // blobRef → OPFS
snapshots  (id, documentId, content, createdAt, label)
folders    (id, name, order)
texCache   (path, tlVersion, size, fetchedAt, origin['bundle'|'fetch'])  // blob → OPFS; APP-GLOBAL
settings   (key, value)
syncState  (key, value)          // DEVICE-LOCAL, never synced: deviceId, hlc, cursor, epoch, deferred (DR-013)
syncMeta   ([table+pk], dirty)   // per-record field clocks, content base, delete marker, dirty flag
```
- `content` = **ProseMirror JSON** (rich-text docs) or **UTF-8 source** (typeset files: `.typ`/`.tex`). Never HTML.
- `parentId` builds the binder tree; null = root. `order` sorts siblings.
- `status` ∈ `todo | drafting | needs-edit | complete` (cycle order; FR-025).
- Labels are project-level: `projects.metadata.labels` = ordered `{ id, name, color }`, color ∈ the four status tokens + `--marker` + `--accent` (no new hex); `documents.label` stores the label **id**. Free-text labels migrate on first project load (default color `--marker`). Inspector label field = picker over the project's labels + inline "new label"; no further label-management UI in MVP.
- `documents.metadata` (optional, non-indexed) = small per-doc view state; currently corkboard freeform position `{ corkboard: { x, y } }` (FR-072, SCR-10).
- `documents.engine` is set on `typeset-file` records (`typst` or `latex`); ignored otherwise.
- `diagrams.ownerRef` = a standalone diagram project id OR an `excalidrawEmbed` node id inside a document.
- `texCache` is **app-global** (shared across all LaTeX projects), keyed by `path`+`tlVersion`; blobs in OPFS under `texlive/<tlVersion>/<path>` (DR-011). NOT per-project — distinct from `assets`. Accessed via `tex-cache-repo`. Holds *fetched long-tail* files only; the engine's bundled core preload lives in emscripten's `EM_PRELOAD_CACHE` (IndexedDB — the accepted exception, DR-011).
- `syncMeta` holds per-record field clocks, `contentBase` (the content clock this device last received from or pushed to the server), `contentSent` (content clocks whose push got no answer: own text, never a conflict), the delete marker and `dirty`. **No outbox:** pending pushes are the rows with `dirty = 1`. Settings sync by **denylist**: every key except the device-local `latex.storeEndpoint` and `panes:*`. `texCache`, `syncState`, `syncMeta` are never tracked or synced (FR-140).
- Schema evolution: TipTap Migrations API (content) + Dexie versioned migrations (records).
- A Dexie `.upgrade()` that changes rows of a synced table must stamp their `syncMeta` itself (changed units' clocks, `dirty = 1`): the capture middleware skips `versionchange` transactions, so an unstamped upgrade write is never pushed and loses every merge (FR-140).

**Layer 4 — Optional encrypted sync (DR-013).** Off until the user links a device. A DBCore middleware in `persistence/sync/` captures every write to the synced tables (always stamps per-field HLC clocks, sync on or off; FR-140); merge is per field, content conflicts keep a visible `(conflict copy)` beside the original (FR-141). Everything leaves the device encrypted client-side (AES-256-GCM, 12-word recovery phrase, PAKE link codes; FR-142/143) to papr's own server (`server/`, Bun + SQLite; FR-144); the server never sees plaintext (NFR-08 lists what it does see). The server's *epoch changed* (re-upload everything) and *cursor expired* (away too long: stop and change nothing until S4's reconcile) replies are never interchangeable. Crypto/engine live in `lib/sync/` and lazy-load (NFR-01); `lib/sync/` never touches Dexie/OPFS directly.

**Layer 2 — Large binaries: OPFS.** PDFs, imported images, Typst font assets, Excalidraw scenes, thumbnails. Keep only a reference in the Dexie record. Helper: `persistence/opfs.ts`.

**Layer 3 — Durability + real files:**
- On first run call `navigator.storage.persist()` so the browser won't evict data; surface the result in settings + status bar. Helper: `persistence/persist.ts`. (FR-111)
- Project import/export to a real `.zip` via the **File System Access API** (with a download fallback). Helper: `persistence/fsa.ts`. Backup AND portability. (FR-112)

Repositories: `project-repo`, `document-repo`, `snapshot-repo`, `asset-repo`, `diagram-repo`, `folder-repo`, `tex-cache-repo` (app-global LaTeX package cache), plus `db.ts`, `opfs.ts`, `fsa.ts`, `persist.ts`, `export.ts`.

### Module layout
```
src/
├── lib/
│   ├── editor/        # TipTap v3: config, ribbon/toolbar, selection bubble, outline,
│   │   │              #   zen mode, export/, table/ (size picker + table styles,
│   │   │              #   FR-036–038); custom nodes below
│   │   └── extensions/
│   │       ├── math-block/  # MathLive + KaTeX (lazy)
│   │       ├── code-block/  # CodeMirror 6 (lazy language packs)
│   │       ├── diagram/     # excalidrawEmbed node (lazy)
│   │       └── typst-block/ # inline Typst (lazy)
│   ├── fonts/         # View-free font catalog (FR-034/121), lazy @fontsource loaders, CMP-19 picker
│   ├── binder/        # Tree sidebar (drag-drop, context menu); file tree for typeset
│   ├── diagram/       # Excalidraw wrapper (React-in-Svelte), dock⇄float, shape inspector
│   ├── typeset/       # Typeset mode (OWN mode): engine.ts (CompilerEngine),
│   │   │              #   engines/{typst,latex}-engine.ts, engine chips, preview, virtual FS
│   │   └── latex/     # package-resolver.ts, tex-cache.ts (hybrid LaTeX packages, DR-011)
│   ├── corkboard/     # Three lenses (grid/freeform/lanes) over one card model
│   ├── snapshots/     # Take/list/diff/timeline/revert
│   ├── research/      # Source binder + PDF/web/image viewer pane
│   ├── dashboard/     # Project grid, folders, tags, search, +New chooser
│   ├── persistence/   # Dexie + OPFS + FSA + persist, behind repositories
│   │   └── sync/      # change capture middleware, merge, remote-apply, clock cycle (DR-013, FR-140/141)
│   ├── sync/          # (arrives S3–S5) lazy engine, crypto, PAKE linking, sync UI wiring (DR-013)
│   ├── settings/      # Nav + form + search + live preview; theme/keybindings/prefs
│   └── shared/        # Types (branded IDs), utils, constants, design tokens
├── routes/
│   ├── +layout.svelte       # App shell, theme provider
│   ├── +page.svelte         # Dashboard (/)
│   └── project/[id]/        # Workspace; dispatches mode by project type
├── workers/
│   ├── typst-worker.ts      # Typst WASM compilation
│   ├── latex-worker.ts      # texlyre-busytex WASM compilation
│   └── export-worker.ts     # DOM-less HTML/MD render + PDF assembly
├── service-worker.ts        # unified SW (FR-130): Workbox app-shell precache
│                            #   + /papr-tex/ resolver, one root scope (DR-011).
│                            #   Resolver handler: lib/typeset/latex/papr-tex-handler.ts
├── scripts/
│   └── build-tex-core.ts    # produces the LaTeX core pack + long-tail static store (DR-011)
└── static/
    └── manifest.json

server/                      # TOP LEVEL, not in src/: the optional sync service,
                             #   Bun.serve + bun:sqlite, admin CLI (DR-013); never shipped to the browser
```

### Workspace layout — the four pane types (NFR-05)
```
┌──────────────────────────────────────────────────────┐
│  Toolbar                                             │
├──────────┬──────────────────────────┬────────────────┤
│  side    │   main                   │  inspector     │
│  (binder │   (editor / canvas,      │  (metadata,    │
│   /tree) │    split-view capable)   │   snapshots)   │
├──────────┴──────────────────────────┴────────────────┤
│  Status Bar (word count, cursor, mode, "saved ✓")    │
└──────────────────────────────────────────────────────┘
```
Pane types: `rail` (56px icon nav, what a side collapses to) · `side` (~220px) · `main` (flex) · `inspector` (~232px). Resizable via svelte-splitpanes; side panes collapse independently to a rail (INT-02). Universal pattern: **select a thing → inspect/edit it on the right** (INT-01).

### Heavy dependencies — ALWAYS lazy-load (NFR-01)
Dynamic `import()` with a loading shimmer. NEVER import at top level:
- `@excalidraw/excalidraw` (+ React/ReactDOM) — when diagram panel opens
- `typst.ts` WASM (~MBs) — when a Typst project/block opens
- **texlyre-busytex LaTeX engine** (busytex.wasm ~32.5 MB + texlive-basic data ~90.8 MB, first use, progress shown) — when a LaTeX project opens. A Typst-only user never downloads it, and vice versa (DR-009).
- `pdfjs-dist` — when a PDF is viewed
- `mathlive` — when a math block is inserted
- `paged.js`, `docx` — only during export
- CodeMirror language packs — per-language on demand

### Theming — canonical tokens (Design.md §2)
Tailwind for layout/spacing; **CSS custom properties for color/type tokens**; toggle via `data-theme` on `<html>`; persist in `settings` (FR-121). Use token names everywhere — **no ad-hoc hex values**.
```css
:root {
  --bg:#f6f4ee; --surface:#fbfaf6; --fill:#ece9e1; --border:#c5c2b8;
  --text:#2c2a26; --text-soft:#5a574f;
  --accent:#2f6db0; --accent-soft:#bfd4ea; --marker:rgba(255,209,71,.55);
  --status-todo:#b3543e; --status-drafting:#2f6db0;
  --status-needs-edit:#c98a3c; --status-complete:#5f8d6a;
}
/* [data-theme="dark"] overrides the SAME names */
```
Pass the matching value to Excalidraw's `theme` prop so the canvas tracks the app.
**Typography:** Comfortaa is the **default** UI face (brand identity), **not the only face** — user-overridable via `--font-ui` (FR-121). `--font-mono` is RESERVED for code, file names, word counts, timestamps, and status metadata, and is **independent** — the UI font never overrides it. Rule: **mono = machine/data.** **Document fonts are content, not chrome:** a per-selection formatting mark on rich-text docs (FR-034), stored as a catalog id, resolved to a stack at render. All fonts come from the **view-free** catalog (`fonts/catalog.ts`, importable by the export worker). Editor font-size/line-height/page-width are user settings — read from tokens, not literals.
**Restraint:** one accent only. No gradients, no decorative color.

### Diagramming — use the package, DO NOT fork (DR-004)
Use `@excalidraw/excalidraw` as a dependency; customize via its public API (props, `UIOptions`, `theme`, custom menu items, scene get/set). DO NOT fork — a fork is a permanent merge-with-upstream tax. Mirror upstream UX (shape inspector appears on shape-select AND tool-select; INT-07). Mount the React component in a thin Svelte wrapper via `createRoot`, lazy-loaded. On save, serialize the scene to OPFS and store a `diagrams` record (ref + SVG thumbnail). Embed via a custom TipTap `excalidrawEmbed` node rendering the thumbnail inline; double-click re-opens. Embedded pane docks beside the doc and pops out to a both-dims-resizable floating window (INT-06).

### Typesetting — its OWN mode, two engines behind one interface (DR-005/009)
Typesetting (Typst AND LaTeX) is a distinct mode (a mini in-browser typeset IDE), NOT mixed into the rich-text editor. Both engines implement one `CompilerEngine` interface so the editor/preview/error UI is engine-agnostic; only the engine module differs.
- Interface: `compile(entry, vfs) → { svg?, pdf?, errors[] }`.
- **Typst** → `typst.ts` in `typst-worker.ts`; SVG preview, native PDF; debounce ~300ms (warm compile ~15 ms — spike-verified). typst.ts LAGS upstream Typst and pins compiler versions — pin a known-good version, treat updates as deliberate. Fonts are bundled/self-hosted, never CDN-fetched at runtime (FR-050).
- **LaTeX** → **texlyre-busytex** (BusyTeX family, TeX Live 2026) in `latex-worker.ts`; multi-pass (pdfTeX single pass ~450 ms warm, XeTeX ~1.3 s), native PDF; debounce ~800–1000 ms (or compile-on-pause) + a distinct progress affordance ("Compiling… pass n"). Default to XeTeX (UTF-8/OpenType); offer PdfTeX as the lighter English-first path — the default LaTeX template ships `\usepackage{lmodern}` + `[T1]{fontenc}` (no `mktexpk` in wasm; pdfTeX bitmap-font fallback fails without them). Licensing decided: papr is AGPL-3.0-or-later; texlyre-busytex (AGPL) is used as-is (DR-011).
- Compilation NEVER runs on the main thread. Surface compile errors readably without crashing the preview. Both chips are active and switch the engine (FR-054).

### LaTeX packages — hybrid resolver, bundle + fetch-and-cache (DR-011)
LaTeX is not self-contained. Resolve missing packages on the engine's kpathsea miss in order: **(1) bundled core in OPFS → (2) OPFS fetch-cache → (3) remote on-demand server → (4) offline-miss: named "package `X` unavailable offline" diagnostic.** Transitive deps resolve automatically (each miss re-enters the loop).
- Point the engine's **`remoteEndpoint` compile option** at `/papr-tex/`, a **Service Worker route** (handler `lib/typeset/latex/papr-tex-handler.ts`, wired into the unified `service-worker.ts`) that runs the resolver — on a kpathsea miss the engine issues a sync XHR `GET /papr-tex/{kpseFormat}/{filename}`. DO NOT fork the engine.
- Resolver hardening: **validate responses (content-type/magic bytes) — NEVER trust a bare 200** (SPA fallbacks return `index.html` for missing files); 404 non-package probes fast (kpathsea also probes `.aux`/`.vf`; the engine keeps a persistent miss list).
- Newly fetched packages write through to OPFS via `tex-cache-repo` (app-global `texCache`, keyed by `path`+`tlVersion`); dedupe in-flight requests for the same path.
- The bundled core is produced by `scripts/build-tex-core.ts` (run with bun), pinned to a TeX Live version; it downloads on first LaTeX use (one-time, ~123 MB uncompressed — serve compressed, show progress) into the engine's `EM_PRELOAD_CACHE`.
- The remote tier is **papr's own published static store** (no public TeX Live on-demand server exists), also produced by `build-tex-core.ts` (files addressable as `{kpseFormat}/{filename}`), hostable on any static host/CDN. The endpoint is **configurable in settings**; honour offline (named error + "retry when online"), never a silent failure.
- Keep the local-first promise honest: *documents* are always fully local; only LaTeX *package resolution* may touch network. Show the one networked moment ("Fetching `tikz`… needs network"). Typst is unaffected and fully local.

### Math input — keep LaTeX and Typst math separate (DR-006)
Rich-text docs: MathLive (LaTeX) rendered inline with KaTeX. Typst docs: Typst's native math (live preview renders it). Do NOT build a LaTeX↔Typst math transpiler — grammars diverge fast beyond trivial expressions. (This is about *math notation inside documents* — separate from the typesetting engines above.)

### Export — quality matters (DR-007)
- Markdown: TipTap v3 native `renderMarkdown()` (no custom serializer).
- HTML: TipTap v3 DOM-less render (in the export Worker), styled template.
- PDF (rich text): **paged.js** + browser print → selectable text. Do NOT use html2canvas/jspdf rasterization except as a last resort for diagram-only pages.
- PDF (Typst): the compiler's native PDF output.
- JSON: raw ProseMirror JSON. TXT: stripped plain text. DOCX: `docx`. ZIP: `jszip`, written to disk via FSA.

## Design fidelity — durable spec vs. wireframe skin (Design.md §1)
The wireframe wears a deliberate hand-drawn "sketch skin" that is a fidelity signal, NOT the production look. Build the **structure and behaviour** it encodes; style with the tokens above.
**Never build the sketch skin into production:** wobbly/asymmetric `border-radius` (use symmetric `--radius`), hard offset shadows `7px 7px 0` (use soft `--shadow-*`), gray `.para` placeholder bars (use real content / real empty states), cross-hatch image placeholders, `.winbar` browser-frame chrome, decorative card rotations.

## Svelte 5 Conventions
- Use runes: `$state`, `$derived`, `$effect`, `$props` — NOT legacy `$:` or reactive `let`.
- Use `{#snippet}` blocks, NOT `<slot>`.
- Component props via `let { prop1, prop2 } = $props()`.
- Prefer `$effect` over `onMount` for reactive side effects.
- In `$effect`, never do a tracked read of state that the effect's own async continuation or child callbacks write — this self-retriggers (the Phase 6a engine-spawn and editor-destroy bugs). Wrap such reads in `untrack()` and keep the dependency set explicit and minimal.
- Never pass `$state` proxies to persistence or `structuredClone`: IndexedDB rejects proxied objects (silently in some paths). `$state.snapshot()` at every persistence call site (the Phase 7 bug). Repositories also snapshot at the boundary (`persistence/snapshot.svelte.ts`) as defense in depth — that net existing is no reason to skip the call-site snapshot.

## TypeScript Rules
- Strict mode, no `any`. Use `unknown` + narrowing.
- Each component directory includes a `types.ts` for local interfaces.
- Shared types in `src/lib/shared/types.ts`.
- Branded ID types: `type ProjectId = string & { __brand: 'ProjectId' }`.

## Coding Style
- Functional and declarative. No classes except where libraries require them.
- Small, focused components. If a component exceeds 200 lines, split it.
- All persistence (Dexie/OPFS/FSA) goes through `persistence/` repositories. Components never call those APIs directly.
- Debounce editor content saves (500ms); flush on document switch so no edits are lost.
- Components must implement the states their `CMP-##` lists (default/hover/focus-visible/active/disabled, + loading/empty/error for data).
- Accessibility baseline (NFR-04): keyboard-operable, visible focus via `--accent` (2px outline; `--accent-soft` fails WCAG 1.4.11's 3:1 — Phase 9 a11y pass), AA contrast, status never signaled by color alone, `prefers-reduced-motion` respected, modals trap focus + close on Esc, trees use roving tabindex + arrow keys with a keyboard drag-drop alternative.
- English-only strings for MVP (no i18n).
- Use `crypto.randomUUID()` for all IDs — except sync conflict copies, whose ids derive deterministically from (original document id, losing clock) so every device creates the same copy (FR-141, DR-013).

## Don'ts
- Never use `localStorage` or `sessionStorage` — persistence via Dexie + OPFS only.
- Never store large binaries (PDFs, images, scenes) inline in IndexedDB — use OPFS, keep a reference.
- Never import heavy deps (Excalidraw, typst.ts, pdf.js, MathLive, paged.js, docx) at top level — always lazy-load.
- Never store HTML in the database — always ProseMirror JSON (or UTF-8 for typeset files).
- Never fork Excalidraw — use the npm package and its API.
- Never fork the LaTeX engine — point its `remoteEndpoint` option at the `/papr-tex/` Service Worker resolver instead (DR-011).
- Never build a LaTeX↔Typst **math** transpiler (DR-006). (Building the LaTeX *typesetting engine* IS in scope — DR-009.)
- Never resolve or fetch LaTeX packages outside the `/papr-tex/` resolver + `tex-cache-repo`; never put `texCache` blobs in IndexedDB (OPFS only — the engine's own `EM_PRELOAD_CACHE` for the bundled core is the sole accepted exception, DR-011).
- Never fetch Typst fonts (or any typeset asset) from a CDN at runtime — bundle/self-host them; typst.ts's default CDN font loading must be disabled (FR-050).
- Never load ANY font from a CDN — all font files are self-hosted (via `@fontsource`), for UI (FR-121), document (FR-034), and typeset fonts alike; never Google Fonts or any CDN. The same-origin assertion in `tests/nfr.test.ts` enforces this. Non-core fonts lazy-load their self-hosted CSS on demand (NFR-01); only OFL/Apache/public-domain families are bundled, each recorded in `THIRD-PARTY-LICENSES.md`.
- Never misrepresent the local-first promise: documents are always local; only LaTeX package resolution and user-enabled encrypted sync (DR-013) may touch network, and those moments must be visible.
- Never use html2canvas/jspdf rasterization for text PDF export — use paged.js / native engine PDF.
- Never pull React into the main bundle or use it outside the lazy Excalidraw panel.
- Never blend typesetting (Typst/LaTeX) into the rich-text editor — it is its own mode.
- Never build the wireframe sketch skin into production (see Design fidelity).
- Never use ad-hoc hex colors — use the canonical tokens.
- Never add server-side logic, API routes, or SSR to the app: it stays fully static and client-only. The separate, optional sync service lives in top-level `server/` (DR-013) and is never part of the app bundle.
- Never add accounts, sign-in or third-party identity UI. Device sync (DR-013) is the only remote affordance, off by default (FR-113).
- Never send unencrypted user data to the sync server (NFR-08). No real documents and no public deployment of it before S3's encryption exists.
- Never turn automatic sync on for users before both S4 blockers are fixed (`ARCHITECTURE.md` §14).
- Never let sync drop unsynced local work, including after a long absence (FR-145).
- Never send any form of a link code's secret part (second word + digits) to the server, hashed or not (FR-143).
- Never write synced tables outside Dexie. The capture middleware must see every write (FR-140).
- Never use `npm` or `pnpm` — always `bun`.

## Git Conventions
- Commit messages: imperative, < 72 chars, **citing the IDs** implemented. e.g. `feat: binder drag-drop reorder (FR-024, SCR-04)`.
- Branch names: `feat/description`, `fix/description`, `refactor/description`.
- Commit after each meaningful feature or fix, not in massive batches.

## Testing
- Unit (Vitest), co-located as `*.test.ts`: repo logic, status-cycle/tree ops, ProseMirror serialization, Markdown round-trips.
- Components (`@testing-library/svelte`): assert the states from the relevant `CMP-##`.
- E2E (Playwright) in `tests/`: each user-visible FR as a flow. For LaTeX (FR-056/058): core doc compiles offline; uncached package fails offline → fetches+caches online → compiles offline thereafter.
- Persistence tests use `fake-indexeddb`.
- An FR is not Done until its acceptance criteria are covered by at least one automated test.
- **e2e runs against the PRODUCTION build (`build` + `preview`); dev-mode differences (worker module semantics — Vite serves workers as ESM in dev regardless of `worker.format` — transform behaviour) are ONLY covered by the dev smoke spec (`tests/dev-smoke.test.ts`, `bun run test:e2e:dev` against `bun dev`). Run it after touching ANY worker.**
- Machine note (this dev box): run Playwright with `env -u LD_LIBRARY_PATH bun run test:e2e` (Zed flatpak pollutes LD_LIBRARY_PATH and breaks Chromium; see docs/spikes/phase0-REPORT.md). Same for `test:e2e:dev`. NB: `bun dev`'s Vite server can orphan on its port between runs — `pkill -f "vite dev"` if a stale server serves old worker code.

## Future (post-MVP, do NOT build now)
- **LaTeX is IN scope for v1** (DR-009) — both engines ship. The only post-MVP fallback is the disabled "coming soon" chip, used *only* if LaTeX integration threatens the launch date.
- **Collaboration (DR-008 — decided: Path A, defer).** Single-user cross-device sync is DR-013 (pre-launch, not Yjs) and is not this. The MVP document model stays plain ProseMirror JSON. Guardrails that keep later adoption cheap: all content reads/writes behind `document-repo`; no features against PM history internals beyond standard undo/redo commands; one `documents` row = one future `Y.Doc` boundary. Migration is a mechanical one-time transform (`prosemirrorJSONToYDoc`) through the repository layer. If pursued: Yjs + y-prosemirror + y-indexeddb; server = Hocuspocus (runs on Bun). Keep auth (Lucia or Supabase) fully separate — the editor must work logged-out.
