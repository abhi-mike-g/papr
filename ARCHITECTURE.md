# papr — Architecture Reference & Functional Specification

> **Audience:** the papr team, contributors, and AI coding agents (Claude Code) doing spec-driven development.
> **Purpose:** the single technical source of truth for *what* papr must do and *how* it is built. It pairs with `Design.md` (the UI/UX spec — *how it looks and behaves*) and `CLAUDE.md` (terse agent rules). The interactive wireframe (`papr wireframes v2 (standalone).html`) is the visual reference that `Design.md` specifies in words.
> **How the docs relate:**
> - **This file owns:** Functional Requirements (`FR-###`), Non-Functional Requirements (`NFR-##`), Decision Records (`DR-###`), the data model, module boundaries, and the traceability matrix.
> - **`Design.md` owns:** Screens (`SCR-##`), Components (`CMP-##`), Interaction patterns (`INT-##`), and design tokens.
> - IDs are stable and cross-referenced. A task, branch, commit, test, or PR should cite the IDs it implements (e.g. `feat: book inspector status cycle (FR-025, SCR-04, INT-04)`).
> - When a decision changes, update this file **and** `CLAUDE.md` in the same change.
>
> **Status:** living spec, iteration v5 (Phase 0 findings applied: LaTeX engine finalized as texlyre-busytex, DR-008 decided Path A, papr licensed AGPL-3.0-or-later; see `docs/spikes/phase0-REPORT.md`). Last updated 2026-07-05.

---

## 0. Using this spec for spec-driven development

The loop for any unit of work:

1. **Pick a requirement** — an `FR-###` (or a whole `SCR-##` screen, which lists the FRs it needs).
2. **Read its context** — the FR's acceptance criteria + linked `DR`s, its **data contract** (§5), and its **design spec** in `Design.md` (the `SCR`/`CMP`/`INT` it references).
3. **Implement** in the module(s) named in the traceability matrix (§13). Respect module boundaries (§7) and `CLAUDE.md` rules.
4. **Verify** against the acceptance criteria with tests (§12).
5. **Check the Definition of Done** (below).

**Definition of Done (per FR):**
- [ ] Behaviour matches the FR's acceptance criteria.
- [ ] UI matches the referenced `SCR`/`CMP`/`INT` in `Design.md` (production styling, not the wireframe sketch skin).
- [ ] Implemented in the module(s) per §13; no storage calls outside `persistence/` repositories.
- [ ] Heavy deps lazy-loaded (§8) if applicable.
- [ ] Content persists and survives a save → reload round-trip.
- [ ] Unit test(s) for logic; an e2e test if it's a user-visible flow.
- [ ] `bun run check` and `bun run lint` pass.

Acceptance criteria use a compact **Given / When / Then** or checklist form. They are the contract: if the criteria pass, the FR is done.

---

## 1. What papr Is

papr is a local-first, browser-based writing studio. It unifies what normally takes five tools — quick notes, long-form books, typeset documents (Typst/LaTeX), diagrams, and the research & planning scaffolding around serious writing — under one visual grammar. Everything stays on the user's machine; no account, and local use needs no backend. Optional encrypted device sync (DR-013), off until the user links a device, keeps one profile across their desktops.

It combines:
1. A friction-free **rich-text editor** (Google-Docs-like ease, no Markdown syntax barrier).
2. A **project binder** (Scrivener-like) — chapters, scenes, research, notes — with a corkboard planner, snapshots, and metadata.
3. An integrated **visual + scientific toolset** — embedded Excalidraw diagramming, math input, and in-browser **typesetting with both Typst and LaTeX** engines, user-selectable per project.

---

## 2. Architectural Principles

Commitments, not preferences. A change that violates one needs a new Decision Record.

- **Local-first and client-only (MVP).** All computation happens in the browser; the network only fetches the app shell, plus the two opt-in exceptions: LaTeX package resolution (DR-011) and encrypted device sync (DR-013).
- **The user owns their data, durably.** Durable storage, real files the user controls, first-class export-to-disk (§6). Surface "saved locally ✓"; never show account or sign-in UI (FR-113). Device sync (DR-013) is the only remote affordance, off by default.
- **Offline by default.** A service worker caches the whole app.
- **Progressive complexity.** Open a note and type; power features surface only when sought.
- **One visual grammar.** Four recurring pane types (rail / side / main / inspector) and a single "select a thing → edit it on the right" pattern across every document type (NFR-05, `Design.md` §6). Writing is primary; diagrams/research/planning are chrome that dock beside or collapse away — never a forced context switch.
- **Lean shell, heavy parts on demand.** The shell stays small; large dependencies load lazily (§8).
- **Don't foreclose collaboration.** Single-user MVP, but the document model and persistence boundary keep a sync layer cheap to add (DR-008).

---

## 3. System Overview

```
┌──────────────────────────────────────────────────────────────────┐
│                          Browser (PWA)                            │
│   ┌──────────────┐   ┌────────────────────────┐  ┌────────────┐   │
│   │  App Shell   │   │      Editor Core        │  │ Inspector  │   │
│   │ (SvelteKit)  │◄─►│  TipTap v3 / ProseMirror │◄►│ metadata,  │   │
│   │ rail/side/   │   │  + custom node types     │  │ snapshots  │   │
│   │ toolbar/bar  │   │  (math, code, diagram)   │  │            │   │
│   └──────┬───────┘   └───────────┬──────────────┘  └────────────┘   │
│          │              ┌────────┴─────────┐                        │
│          │              │ Lazy modules:     │                        │
│          │              │ • Excalidraw(React)│                        │
│          │              │ • MathLive/KaTeX   │                        │
│          │              │ • CodeMirror 6     │                        │
│          │              │ • Typeset mode ────┼─► Workers: typst-worker │
│          │              │   (Typst + LaTeX)   │   + latex-worker (WASM) │
│          │              │ • pdf.js           │                        │
│          │              └────────────────────┘                        │
│   ┌──────┴──────────────── Persistence (repositories only) ──────┐   │
│   │  Dexie/IndexedDB → records · OPFS → blobs + TeX cache · FSA   │   │
│   │  + navigator.storage.persist()                                │   │
│   └───────────────────────────────────────────────────────────────┘  │
│   Workers: typst-worker · latex-worker · export-worker             │
│   Service Worker: app cache + /papr-tex/ LaTeX package resolver    │
└──────────────────────────────────────────────────────────────────┘
```

Workspace = collapsible **rail** + **side** (binder/outline/folders) + **main** (editor/canvas, split-view capable) + optional **inspector**, with **toolbar** on top and **status bar** (mono metadata + durability indicator) at the bottom. `main` runs one of several modes per project type (DR-010).

---

## 4. Decision Records

Each record: the decision, why, what was rejected. Revisit before diverging.

### DR-001 — Framework: SvelteKit (static) with a contained React boundary
**Decision.** SvelteKit 2 / Svelte 5, `adapter-static`. React + ReactDOM allowed **only** inside the lazy-loaded Excalidraw panel (Svelte wrapper via `createRoot`).
**Why.** The shell is most of the code and stays small in Svelte; static build deploys anywhere and can wrap in Tauri/Electron later unchanged.
**Trade-off.** Excalidraw, much of the TipTap example ecosystem, and dnd-kit are React-native; we ship React for diagrams regardless. Accepted — React loads lazily, quarantined to one panel, **never in the main bundle**.
**Rejected.** Full React/Next.js (heavier baseline for the 90% that isn't the canvas).

### DR-002 — Editor engine: TipTap v3 (ProseMirror)
**Decision.** TipTap v3; all document content is **ProseMirror JSON**.
**Why.** Schema-driven, extensible custom nodes (math/code/diagram), native Markdown (`renderMarkdown`/`parseMarkdown`), DOM-less HTML/MD rendering (Worker export), Decorations + Migrations APIs, first-class Yjs.
**Rejected.** Lexical, Slate, Quill. CodeMirror is used *inside* a node, never as the main editor.

### DR-003 — Persistence: layered, not IndexedDB-only
**Decision.** Dexie/IndexedDB (records) + OPFS (large blobs) + File System Access (real `.zip`), behind repositories; `navigator.storage.persist()` for durability.
**Why.** IndexedDB alone can be evicted under storage pressure — unacceptable for a thesis. OPFS suits blobs; FSA gives users real files.
**Layer 4, optional: encrypted cross-device sync (DR-013).** When the user links a device, records and blobs also replicate, encrypted client-side, through papr's sync server. Layers 1–3 stay the source of truth on every device; the server holds only ciphertext.
**Rejected.** IndexedDB-only (data loss); a server as the source of truth (violates local-first).

### DR-004 — Diagramming: the Excalidraw package, not a fork, not from scratch
**Decision.** Depend on `@excalidraw/excalidraw`; customize via its public API (`UIOptions`, `theme`, custom menu items, scene get/set). Lazy-load. **Mirror upstream UX as closely as possible** (`Design.md` SCR-06): re-skin, don't rebuild.
**Why.** Years of MIT-licensed polish; forking is a permanent merge tax; rebuilding is a multi-month detour for an inferior result.
**Rejected.** Fork-and-modify; build-from-scratch. Reconsider a fork only if the API genuinely can't express a need, post-MVP.

### DR-005 — Typesetting is its own mode: two engines behind one `CompilerEngine`, compiled in Workers
**Decision.** Typesetting (Typst **and** LaTeX) is a distinct mode (a small in-browser typeset IDE), not blended into rich text. Both engines implement a single `CompilerEngine` interface so the mode's editor, file tree, preview, and error panel are engine-agnostic; only the engine module differs.
- `CompilerEngine`: `compile(entry, vfs) → { svg?, pdf?, errors[] }`.
- **Typst** → `typst.ts` (WASM) in `typst-worker`; SVG preview, native PDF; pin a known-good version (lags upstream Typst, pins compiler versions, so updates are deliberate). *Spike timings:* warm compile ~15 ms median, first real compile 96 ms, PDF 45 ms; cold init ~4.3 s, dominated by fonts (self-hosted per FR-050). **Debounce: keep ~300 ms.**
- **LaTeX** → **`texlyre-busytex`** (BusyTeX family, TeX Live 2026; WASM) in `latex-worker` — loads `busytex.wasm` (~32.5 MB) + the texlive-basic core data (~90.8 MB) on first use; native PDF; package resolution per DR-011. *Spike timings:* pdfTeX single pass ~450 ms warm; XeTeX multi-pass ~1.3 s. **Debounce: ~800–1000 ms (or compile-on-pause)** with the "Compiling… pass n" affordance.
**Why.** A multi-file project with live preview is effectively a second product; isolate it. Workers keep the main thread responsive. One interface keeps "two engines" a contained addition, not a doubled UI.
**Rejected.** Server-side compilation (violates client-only); blending typesetting into the rich-text editor (conflates editing paradigms); two parallel, divergent mode implementations.

### DR-006 — Math: keep LaTeX and Typst worlds separate
**Decision.** Rich-text docs use MathLive (LaTeX) + KaTeX render. Typst docs use Typst's native math. **No LaTeX↔Typst transpiler.**
**Why.** Grammars align only for trivial expressions; a transpiler is a perpetual bug source.

### DR-007 — Export quality: paged.js / native Typst, not rasterization
**Decision.** Rich-text PDF via **paged.js** + browser print (selectable text). Typst PDF native. MD/HTML via TipTap v3 renderers.
**Why.** PDF quality *is* the product for a writing tool. `html2canvas`/`jspdf` produce image-based, non-selectable PDFs — last resort only, for diagram-only pages.

**Format → technique.** Every rich-text format is produced DOM-less in `export-worker` (except PDF, which is the print route). No format may add a heavy dependency beyond the ones listed here.

| Format | Technique | Dependency | FR |
|---|---|---|---|
| Markdown | TipTap `MarkdownManager.serialize` | — | FR-100 |
| HTML | TipTap static renderer + styled shell | — | FR-100 |
| JSON | the stored ProseMirror JSON, verbatim | — | FR-100 |
| TXT | block-line projection (shared with snapshot diff) | — | FR-100 |
| PDF (rich text) | paged.js + browser print (own route/tab) | `pagedjs` | FR-101 |
| PDF (typeset) | the active engine's native PDF | engine | FR-053 |
| DOCX | direct PM-tree → `docx` constructs | `docx` | FR-101 |
| ZIP (backup) | record + blob archive | `jszip` | FR-101/112 |
| **ODT** | **PM-tree → ODF XML parts, zipped** | **`jszip`** | **FR-102** |
| **RTF** | **PM-tree → hand-rolled RTF markup (no library)** | **—** | **FR-102** |
| **EPUB 3** | **the HTML renderer → XHTML chapters + OPF/nav, zipped** | **`jszip`** | **FR-102** |

### DR-008 — Collaboration deferred but not foreclosed  *(decided — Path A, defer)*
**Amendment.** Single-user cross-device sync is **DR-013** and does not use Yjs. Multi-user collaboration stays deferred; content stays ProseMirror JSON, so Path B remains open.
**Decision.** **Path A: the MVP document model stays plain ProseMirror JSON.** The Phase 0 Yjs spike (see `docs/spikes/phase0-REPORT.md`) verified the ergonomics (sync, scoped undo, y-indexeddb persistence, `getJSON()` intact) and — decisively — that later adoption is cheap: an editor-side extension swap plus a mechanical one-time storage migration (`prosemirrorJSONToYDoc`, run through the repository layer). Adopting now would overturn the §5 data contract and add ~85 KB gz to the core editor path for zero single-user benefit. If pursued post-MVP: Yjs + `y-prosemirror` + `y-indexeddb`, server = Hocuspocus (runs on Bun).
**Guardrails (keep Path B cheap).** All content reads/writes stay behind `document-repo`; no features are built against ProseMirror history internals beyond standard undo/redo commands; document identity holds: one `documents` row = one future `Y.Doc` boundary.

### DR-009 — Ship both Typst and LaTeX in v1, user-selectable  *(decided)*
**Context.** The wireframe (SCR-05) shows engine chips swapping **Typst** and **LaTeX** in one project view. An earlier draft proposed shipping LaTeX disabled to avoid in-browser-LaTeX weight.
**Decision.** Ship **both engines working in v1**. The user chooses the engine per typeset project; both chips are active (SCR-05). Implemented behind the single `CompilerEngine` interface (DR-005), with LaTeX packages resolved by the hybrid strategy (DR-011).
**Why.** Lazy-loading already contains the cost — a Typst-only user never downloads the LaTeX engine, and vice versa, so shipping both does not bloat the base app; the weight is paid only by the user who opens a LaTeX project. In-browser LaTeX is a proven 2026 pattern; papr's engine is **`texlyre-busytex`** (BusyTeX family, TeX Live 2026), verified end-to-end in the Phase 0 spike. (Historical note: SwiftLaTeX pioneered the pattern but is dead — no npm package, package servers gone.) The remaining concern — packages — is handled by DR-011.
**Fallback (only if launch is at risk).** If LaTeX integration threatens the launch date, ship the LaTeX chip disabled ("coming soon") and finish it post-MVP — a clean degradation, not a redesign, since the UI and `CompilerEngine` seam already exist.
**Rejected.** LaTeX-as-permanently-post-MVP (the product story wants both); server-side LaTeX (violates client-only).

### DR-011 — LaTeX package strategy: hybrid (bundled core + fetch-and-cache to OPFS)  *(decided)*
**Context.** LaTeX is not self-contained: a document pulls packages/fonts from a TeX distribution. In-browser engines resolve missing files by fetching from a TeX Live server (historically SwiftLaTeX exposed `setTexliveEndpoint()`; papr's engine, `texlyre-busytex`, exposes the same seam as its **`remoteEndpoint` compile option** — confirmed working in the Phase 0 spike); bundling all of TeX Live (GBs) is infeasible. Three strategies were weighed: pre-bundle-everything (huge one-time download, fully offline), pure on-demand (smallest, always needs network), and hybrid.
**Decision.** **Hybrid.** A curated **core package set** ships and unpacks to OPFS on first LaTeX use (fully offline for the common case); anything beyond it is **fetched on demand from a configurable TeX Live server and cached (write-through) to OPFS**, so each package is downloaded at most once. Resolution order on an engine file-not-found (kpathsea) miss: **(1) bundled core in OPFS → (2) OPFS fetch-cache → (3) remote on-demand server → (4) offline-miss: structured "package `X` unavailable offline" diagnostic.** Transitive dependencies resolve automatically because each miss re-enters the loop.
**Mechanism.** Point the engine's **`remoteEndpoint` compile option** at a virtual URL (`/papr-tex/`) handled by a **Service Worker route** that runs the tiered resolver; on a kpathsea miss the engine issues a synchronous XHR `GET /papr-tex/{kpseFormat}/{filename}` (spike-confirmed, including from inside the engine's own worker). The LaTeX engine stays unmodified (no fork). The remote tier is **papr's own published static package store** — no public TeX Live on-demand server exists — produced by `scripts/build-tex-core.ts`, which builds both the bundled core pack and the long-tail store (files addressable as `{kpseFormat}/{filename}`), hostable on any static host/CDN (GitHub Pages is fine). The endpoint is **configurable in settings** (self-hosters can point at their own).
**Resolver hardening (spike findings).** Validate responses (content-type / magic bytes) — **never trust a bare 200**: SPA fallbacks can return `index.html` for missing files (the spike caught the engine writing HTML into a `.sty`). 404 non-package probes fast: kpathsea also probes project `.aux` files and `.vf` font metrics against the remote; the engine keeps a persistent miss list so repeats don't re-fetch.
**Cache tiers recorded.** The bundled core preload is cached engine-internally in emscripten's `EM_PRELOAD_CACHE` (IndexedDB) — accepted as-is; OPFS `texCache` is the tier for *fetched long-tail* files only (see §5).
**Licensing (decided).** papr is licensed **AGPL-3.0-or-later** — single license, no dual licensing, no CLA (contributions accepted under AGPL-3.0-or-later; inbound = outbound). `texlyre-busytex` (AGPL-3.0-or-later) is used **as-is**: AGPL + AGPL is fully compatible. There is no license launch gate and no MIT-upstream rebuild.
**Why.** Cost is asymmetric in the user's favor: the common case is offline and fast; the long tail still resolves online and is paid once. Pre-bundling taxes every user; pure on-demand taxes every document.
**Honest asterisk.** local use stays backendless; the LaTeX *long tail* depends on some package server (Typst is unaffected and fully local). The UI must show the one networked moment ("Fetching `tikz`… (needs network)") and never misrepresent the local-first promise — *documents* are always fully local; only *package resolution* may touch the network.
**Caveats recorded.** Default to XeTeX (UTF-8/OpenType); the wasm XeTeX may lack the full ICU dataset, so non-English linebreaking can differ; offer PdfTeX as a lighter English-first path. papr's default LaTeX template includes `\usepackage{lmodern}` + `\usepackage[T1]{fontenc}` — wasm has no `mktexpk`, so pdfTeX's default CM bitmap-font fallback fails without them (XeTeX unaffected; spike-verified). First-use download is ~123 MB uncompressed (serve compressed); the progress UX is mandatory (SCR-05).
**Rejected.** Pre-bundle-everything-common (download weight, no long tail); pure on-demand (every document needs network).

### DR-010 — Project types map to workspace modes  *(reconciliation)*
**Context.** The dashboard "+New" chooser (SCR-02) offers **Plain note · Book · Typst · LaTeX · Diagram** — so Typst, LaTeX, and standalone Diagram are *project types*, but the earlier data model only had `note | book`.
**Decision.** `projects.type` = `'note' | 'book' | 'typst' | 'latex' | 'diagram'`. Each type opens a corresponding **mode** in `main`:

| Project type | Mode (main) | Binder? | Primary spec |
|---|---|---|---|
| `note` | rich-text editor (single doc) | no | SCR-03 |
| `book` | rich-text editor + binder + corkboard + snapshots | yes | SCR-04, SCR-10, SCR-08 |
| `typst` | typeset IDE, Typst engine (multi-file, preview) | yes (file tree) | SCR-05 |
| `latex` | typeset IDE, LaTeX engine (multi-file, preview) | yes (file tree) | SCR-05 |
| `diagram` | Excalidraw canvas (standalone) | no | SCR-06 |

`typst` and `latex` share one typeset mode (SCR-05) parameterized by engine (DR-005); the project type fixes which engine the chips default to.
**Why.** Aligns the data model with the designed entry points; keeps one routing concept (`/project/[id]` dispatches on `type`).

### DR-012 — Print Layout is an editable CSS page simulation; paged.js becomes a separate exact preview  *(decided — revises FR-035)*
**Context.** FR-035 first shipped Print Layout as a **read-only** paged.js preview, reasoning that editable pagination was infeasible. That reasoning was right about paged.js and wrong about the feature: writing on a page is a **layout preference** a writer works in, not a mode they visit. Two defects followed. (1) The surface could not be edited. (2) Because it rendered through the *export* HTML path, it resolved its type scale from a different source than the editor — `DOC_CSS` declares document type only on a `main` selector, the paged pipeline never emitted a `<main>` wrapper, and `DOC_CSS` declares no `font-size` at all — so paged content silently inherited the **app chrome** scale (`body`: 14 px, `--font-ui`, 1.5) while the editor used `--editor-fs`/`--editor-lh`/`--font-doc-default` (16 px, 1.75). The same document rendered visibly smaller in Print Layout, and the FR-121 typography setting had **no effect there at all**.
**Decision.** Split the two jobs that were conflated.
1. **Print Layout = one live ProseMirror editor** styled as a page column — real page width and margins from `pageSetup`, page background/shadow from tokens, centered on the app background. Typing, selection, undo, NodeViews, the selection bubble and the ribbon behave exactly as in Continuous, because it **is** the same editor instance. Page boundaries come from a **measured overlay**: usable page height computed from `pageSetup`, break rules and page numbers drawn at those intervals over the continuous column, recomputed (debounced) on content change, page-setup change, typography change and resize.
2. **Exact preview = the existing paged.js pipeline**, kept intact and still shared verbatim with the `/print` export route, promoted to an explicit, read-only **"Preview export"** toolbar action beside Export.
**Why.** ProseMirror must own its DOM continuously for position mapping, cursor, selection and NodeViews; paged.js chunks a rendered DOM into page boxes. Mounting one inside the other is not a hard problem, it is a contradiction. Simulating the page in CSS *around* a continuous editor keeps ProseMirror's invariant intact and gives the writer the thing they actually wanted — writing on a page.
**Recorded trade-off — the breaks are approximate.** The overlay divides measured content height by a uniform usable page height. It does **not** model widow/orphan control, unbreakable blocks (a table, a code block, a diagram that cannot straddle a break), or paged.js's own break rules, so its breaks can drift from the exported PDF — increasingly so in a long document. Accepted deliberately: an approximate break on an editable surface is worth more to a writer than an exact break on a read-only one, and the exact rendering stays one click away. papr must therefore **never imply export fidelity for these breaks** — they are labelled approximate in the UI, and "Preview export" is the answer to "where does it *really* break?"
**One source for type scale.** Every document surface — editor, page column, exact preview, `/print` export — resolves document type (size, line height, family, heading ladder) from the **same tokens** through one shared module, so the divergence above cannot recur silently. A unit test pins the module's standalone fallbacks to the shipped typography defaults.
**Rejected.** Mounting ProseMirror inside paged.js output (the contradiction above). Re-running paged.js on every keystroke (seconds per pass on a long document; NFR-06). Keeping Print Layout read-only (that was the defect, not a design).

### DR-013 — Cross-device sync: encrypted record sync through papr's own server  *(decided)*
**Context.** A profile lives in one browser (IndexedDB + OPFS); the only way to move work is a `.zip` backup, and importing one always creates a **new** project with fresh ids (`remapArchive`), so moving back and forth forks the work. The owner wants users to work on one profile across all their desktop machines from launch day, with no install, no account and no server setup, using only free and open-source software. Desktop browsers only (Chrome, Edge, Firefox, Safari); the target is one writer switching machines, not live co-editing.
**Decision.** **Encrypted record sync through a small papr sync server (Bun + SQLite), devices joined by a short link code.** Off until the user links a device; a one-device user never touches the server (NFR-07).
- **Change tracking (FR-140).** Capture at the Dexie layer (DBCore middleware on the synced tables), so no write path can bypass it, including import and cascading deletes. Per-field hybrid logical clocks (wall time + counter + device id) are stamped always, with sync off or on, so a device that returns to a profile merges instead of reverting others. `syncState` and `syncMeta` are the two new tables (§5); there is no outbox.
- **Merge (FR-141).** Per-field, newest clock wins; snapshots immutable; diagram scenes merge element by element; concurrent content edits keep the loser as one visible `(conflict copy)` beside the original in every project type; delete loses to an edit it had not seen; tree cycles are dropped; a blob is in OPFS before its record appears.
- **Crypto (FR-142).** A 128-bit root secret shown as a 12-word recovery phrase; HKDF derives the profile id, a recovery auth value, an AES-256-GCM key and an HMAC key for opaque record keys. The server sees only ciphertext, sizes, timestamps and the routing facts listed in NFR-08.
- **Linking (FR-143).** A single-use 10-minute link code run through a password-authenticated key exchange (PAKE, e.g. CPace or SPAKE2) relayed by the server, so neither the server nor an eavesdropper can test guesses offline. The code's **first word is a public address** the server issues to find the mailbox; the **second word and the two digits are the secret** and never reach the server in any form, hashed or not. That leaves one online guess in about 205,000 per code.
- **Server (FR-144).** Bun.serve + `bun:sqlite`, per-device bearer tokens, latest-ciphertext-per-record compaction, 500 MB per-profile quota, a server-wide disk limit that refuses new profiles with "server full", profiles that never expire, a 100 MB per-blob cap, deletion markers kept 90 days. It runs on **one small VPS**: SQLite and local files, so no serverless host. There are no accounts; access is by device token, link code or recovery phrase, and one setting closes the server to new profiles (private self-hosters, and an emergency brake). Self-hosters run the same server and change the endpoint in settings.
- **Two different "start over" replies (FR-144, FR-145).** *Epoch changed*: the server's history was reset (wiped, or restored from a backup), so the device re-uploads everything and downloads from the start. *Cursor expired*: the server is fine, but the device was away longer than deletion markers are kept, so it must reconcile against a full download. They are never interchangeable: treating a reset server as the second could delete local data, and treating an expired cursor as the first would bring deleted records back.
- **Engine (FR-145) and views (FR-146).** One syncing tab per device (Web Locks); push ~2 s after the last change, pull on start/focus/online/every 60 s; named errors, never silent. Remote changes reach open views, the open editor and the open canvas without overwriting unseen work.
**Why.** It is the only option that delivers "open the URL and it works" on every desktop browser from day one. Encrypting on the client keeps the operator unable to read anything. Capturing in Dexie keeps the persistence boundary (FR-110) the single choke point.
**Rejected.** *Sync folder via File System Access + Syncthing:* every user must install and pair a tool, and folder access is Chrome/Edge only (may return post-MVP as a power-user mode). *Yjs + Hocuspocus:* the server must see plaintext to merge and compact, it migrates the content model, covers neither records nor binaries, and is built for live co-editing, a non-goal. *Dexie Cloud:* proprietary server. *Google Drive / Dropbox:* proprietary, needs a provider sign-in. *remoteStorage / Solid:* each user must first get a storage-provider account. *WebRTC device-to-device:* both machines must be online together and a signalling server is still needed.
**Honest asterisk.** The sync server is a papr-operated service, but strictly additive: documents are always local, local use never requires it, and the networked moment is visible (CMP-27, CMP-28). Losing every device and the recovery phrase makes the synced copy unrecoverable; the UI says so plainly. Revoking a lost device's ability to decrypt data it already holds (key rotation), live co-editing, mobile, and syncing caches (`texCache`, engine preload, fonts) are out of scope.

---

## 5. Data Model & Data Contracts

Structured records in IndexedDB (Dexie); large binaries in OPFS, referenced by key.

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
syncState  (key, value)          // DEVICE-LOCAL, never synced: deviceId, hlc, cursor, deferred (+ later clusters' keys)
syncMeta   ([table+pk], dirty)   // per-record field clocks, content base, delete marker, dirty flag
```

Rules:
- `content` is **ProseMirror JSON** (rich-text docs) or **UTF-8 source** (typeset files: `.typ` / `.tex`). Never HTML.
- `parentId` builds the binder tree; `null` = root. `order` sorts siblings.
- `status` ∈ `todo | drafting | needs-edit | complete` (the cycle in FR-025).
- **Labels are a project-level model** (SCR-10/CMP-08 render label *color*). `projects.metadata.labels` is an **ordered** list of `{ id, name, color }`, where `color` names one of a fixed palette of **existing** tokens — the four status colors, `--marker`, `--accent` — never a new hex (see `Design.md` §2 "Label palette"). `documents.label` stores the label **id** (or `null`). Migration: on first load of a project, any `documents.label` string that matches no label id becomes a new label with the default color (`--marker`), preserving user data. The inspector's label field is a picker over the project's labels with an inline "new label" affordance; label management beyond the picker is out of MVP scope.
- **Page setup is a project-level model** (FR-035). `projects.metadata.pageSetup` = `{ size: 'a4'|'letter'|'legal', orientation: 'portrait'|'landscape', margin: { top, right, bottom, left } }` (margins in **mm**). Absent → the A4-portrait/20 mm default. It lives on the **project**, not in `settings`, because page size is a property of the *artifact* — one book is Letter, another A4 — and because `metadata` already travels with a `.zip` backup (FR-112) and a project duplicate (FR-004) for free, exactly like `labels` above. **One resolver serves every consumer** — the editable page column (its width and margins), the exact export preview, and the PDF export route — so what the writer sees and what the browser prints cannot diverge (DR-012).
- `documents.metadata` (optional, non-indexed) holds small per-document view state — currently the corkboard freeform position `{ corkboard: { x, y } }` (FR-072, SCR-10).
- `documents.engine` is set on `typeset-file` records (`typst` or `latex`); ignored otherwise.
- `diagrams.ownerRef` = a standalone diagram project id **or** an `excalidrawEmbed` node id inside a document.
- `texCache` is **app-global** (shared across all LaTeX projects), keyed by `path` + `tlVersion`; blobs live in OPFS under `texlive/<tlVersion>/<path>` (DR-011). Not per-project — distinct from `assets`. It holds **fetched long-tail files only**; the engine's *bundled core* preload is cached engine-internally in emscripten's `EM_PRELOAD_CACHE` (IndexedDB) — the accepted exception to the OPFS-blobs rule (DR-011).
- Large binaries (scenes, PDFs, images, thumbnails, TeX packages) live in **OPFS**; records hold only keys.
- **Sync bookkeeping (DR-013, FR-140).** `syncState` is device-local key/value and is never synced or exported: `deviceId`, `hlc` (the last hybrid logical clock issued), `cursor` (the last pulled server cursor), `epoch` (an opaque server string naming the history that cursor belongs to) and `deferred` (pulled states that could not apply yet, e.g. an asset whose blob has not arrived; re-applied at the start of every cycle, and never holding the cursor back); later clusters add the enabled flag, profile id, device name and token, root secret and endpoint. `syncMeta` is keyed `[table+pk]` and holds, per record: per-field clocks; `contentBase`, the content clock this device last received from or pushed to the server (conflict detection compares against it); `contentSent`, the content clocks sent in a push that got no answer, so that this device's own text coming back is never taken for another device's edit; a delete marker carrying the clocks it saw (projects also keep their last fields); and `dirty`. **There is no outbox:** pending pushes are the `syncMeta` rows with `dirty = 1`. Synced tables: `projects`, `documents`, `snapshots`, `folders`, `settings`, `diagrams`, `assets`. **Settings sync by denylist:** every key syncs except the device-local `latex.storeEndpoint` and `panes:*`. `texCache`, `syncState` and `syncMeta` are never tracked. Records that predate the v2 upgrade are backfilled with clock 0 (oldest). A later Dexie `.upgrade()` that changes synced rows must stamp their `syncMeta` itself: capture skips `versionchange` transactions.
- Schema evolution: TipTap Migrations API (content) + Dexie versioned migrations (records).

Per-capability data contracts (what reads/writes which tables) are summarized in the traceability matrix (§13).

---

## 6. Persistence & Durability

All storage flows through `src/lib/persistence/`. **No other code touches Dexie/OPFS/FSA directly.**
- `db.ts` — Dexie schema + versioned migrations.
- `opfs.ts` — large-blob read/write/delete.
- `fsa.ts` — project ⇄ `.zip` on disk via File System Access (with `<a download>` fallback).
- `persist.ts` — `navigator.storage.persist()` + durability status for the UI.
- `*-repo.ts` — `project-repo`, `document-repo`, `snapshot-repo`, `asset-repo`, `diagram-repo`, `folder-repo`, `tex-cache-repo` (app-global LaTeX package cache, DR-011).
- `export.ts` — orchestrates exports, delegating heavy work to `export-worker`.
- `sync/` — change capture (Dexie DBCore middleware), merge, remote-apply and the clock cycle (DR-013, FR-140/141). The only sync code that touches Dexie/OPFS; the engine, crypto and UI in `lib/sync/` call it.

Rule of thumb: structured + frequently-mutated → Dexie; large + binary → OPFS; user backup/portability → FSA `.zip`.

---

## 7. Module Responsibilities

```
src/lib/
  editor/        TipTap v3 config, toolbar, ribbon, selection bubble, outline,
                 zen mode, custom nodes (math-block, code-block, diagram)
  editor/export/ view-free renderers, one module per format family: render.ts
                 (MD/HTML/TXT), docx-render, odt-*, rtf-render, epub-* (FR-102),
                 zip.ts (shared packager) — all importable by export-worker
  editor/print/  page-setup model, the measured page-break geometry behind the
                 editable page column, and the ONE paged.js pipeline (FR-035,
                 DR-007/012) shared by the exact preview and /print export
  editor/table/  tables (FR-036–038): the size picker and its sizing rules, the
                 picker's open/close controller + editor command, table styles
  binder/        Tree sidebar (drag-drop, context menu); file tree for typeset mode
  diagram/       Excalidraw wrapper (React-in-Svelte bridge), dock⇄float, shape inspector
  typeset/       Typeset mode (SCR-05): engine-agnostic editor/preview/errors.
                 engine.ts (CompilerEngine), engines/{typst,latex}-engine.ts,
                 latex/package-resolver.ts, latex/tex-cache.ts, engine chips
  corkboard/     Three lenses (grid/freeform/lanes) over one card model
  snapshots/     Take/list/diff/timeline/revert
  research/      Source binder + PDF/web/image viewer pane
  dashboard/     Project grid, folders, tags, search, +New chooser
  persistence/   Dexie + OPFS + FSA + persist, behind repositories (§6);
                 sync/ = capture, merge, apply, cycle (DR-013)
  sync/          (arrives S3–S5) lazy sync engine, crypto, PAKE linking, CMP-27–30
                 wiring (DR-013); never touches Dexie/OPFS directly
  settings/      Nav + form + search + live preview; theme/keybindings/prefs
  shared/        Types (branded IDs), utils, constants, design tokens
src/routes/      / (dashboard) and /project/[id] (dispatches mode by type); client-only
src/workers/     typst-worker (Typst compile) · latex-worker (texlyre-busytex compile)
                 · export-worker (DOM-less render + PDF)
src/service-worker.ts  unified SW (FR-130): Workbox app-shell precache + `/papr-tex/` LaTeX resolver (DR-011), one root scope
server/          the sync server: Bun.serve + bun:sqlite, admin CLI,
                 `bun test server/` (DR-013); part of this repo, not shipped to the browser
scripts/         build-tex-core.ts (produces the bundled LaTeX core pack AND the
                 long-tail static package store, DR-011)
```

Boundaries that matter: editor never calls persistence APIs (uses repos); heavy modules are lazy (§8); typesetting is isolated to `typeset/` + a thin inline `typst-block`; both engines sit behind the one `CompilerEngine` interface (DR-005).

---

## 8. Cross-Cutting Concerns

- **Lazy loading (mandatory).** Dynamic `import()` with a loading shimmer for: `@excalidraw/excalidraw` (+React), `typst.ts`, the **texlyre-busytex LaTeX engine** (+ its first-use core pack — ~123 MB uncompressed, DR-011), `pdfjs-dist`, `mathlive`, `paged.js`, `docx`, CodeMirror language packs. A Typst-only user never downloads the LaTeX engine, and vice versa (DR-009). (NFR-01)
- **Workers.** Typst compile, LaTeX compile, and export run off the main thread. (NFR-02)
- **Theming.** Tailwind for layout; **CSS custom properties for color tokens** (canonical names defined in `Design.md` §Tokens), toggled via `data-theme` on `<html>`, persisted in `settings`; Excalidraw `theme` kept in sync. (FR-121)
- **Auto-save.** Editor content debounced ~500ms via `document-repo`; Typst source compiles on ~300ms debounce (warm compile ~15 ms); LaTeX compiles on a ~800–1000 ms debounce or compile-on-pause (pdfTeX single pass ~450 ms warm, XeTeX multi-pass ~1.3 s) with a distinct progress affordance. (FR-031, FR-051, FR-055)
- **LaTeX packages.** Resolved by the hybrid Service-Worker resolver (bundle → OPFS cache → papr's static package store), write-through cached, in-flight deduped, responses validated (DR-011, FR-056).
- **Durability.** Surface state in the status bar; handle quota errors gracefully — never fail a save silently. (NFR-03, FR-111)

---

## 9. Functional Requirements

Each FR: a testable statement + acceptance criteria (AC). Screens/modules are in the matrix (§13). `Design.md` holds the matching `SCR`/`CMP`/`INT`.

### A — Dashboard & Projects
- **FR-001 Create project.** The "+New" chooser offers note / book / typst / latex / diagram (all active; DR-009). *AC:* selecting a type creates a `projects` record with that `type` and routes to its mode (DR-010); the new project appears in the grid.
- **FR-002 Browse & filter.** Dashboard shows a project grid; folders and tag chips filter it; search narrows by title. *AC:* selecting a folder shows only its projects; tag chips AND-filter; search is case-insensitive substring on title; clearing filters restores all.
- **FR-003 Open project.** Clicking a project opens the correct mode for its `type`. *AC:* a `book` opens SCR-04, a `typst` opens SCR-05, etc.
- **FR-004 Project CRUD.** Rename, duplicate, delete (delete confirms). *AC:* rename persists and updates the grid; duplicate deep-copies documents + referenced OPFS blobs; delete removes records and orphaned blobs after confirmation.
- **FR-005 Organize.** Assign a project to a folder and to tags. *AC:* assignments persist and immediately affect filtering (FR-002).

### B — Plain Note (SCR-03)
- **FR-010 Single-document editor.** A `note` project is one continuous, centered page with no binder.
- **FR-011 Ribbon toolbar.** Full formatting controls always visible (two-row ribbon). *AC:* every control reflects the current selection's state and applies on click.
- **FR-012 Outline.** A sidebar auto-built from headings; clicking an entry scrolls to it. *AC:* adding/removing/renaming a heading updates the outline live; clicking scrolls the heading into view.
- **FR-013 Selection bubble.** Selecting text shows a floating B/I/U/link bubble at the cursor. *AC:* appears on non-empty selection, applies marks, dismisses on blur/Esc. (On a multi-cell table selection the bubble offers Merge cells in place of link — FR-038.)
- **FR-014 Zen mode.** Toggle to full-screen distraction-free writing; current line emphasized, rest dimmed; Esc or the control exits. *AC:* toggling hides chrome; Esc restores the prior layout. (INT-03)

### C — Book Workspace (SCR-04)
- **FR-020 Three-pane workspace.** Binder tree · editor · inspector.
- **FR-021 Independent collapse.** Each side pane collapses to an icon rail independently; the editor re-centers; both collapsed ≈ in-workspace zen. *AC:* collapse state persists per project; editor width recomputes. (INT-02)
- **FR-022 Binder switches document.** Selecting a node loads it; title, word count, and status follow the active document. *AC:* switching flushes the debounced save first so no edits are lost.
- **FR-023 Inspector.** Shows synopsis, label, status, and snapshots for the active document. (INT-01)
- **FR-024 Binder CRUD + reorder.** Create/rename/delete nodes; drag-drop to reorder and nest/unnest (updates `parentId`, `order`). *AC:* reorder persists; nesting changes the tree and document `parentId`.
- **FR-025 Status cycle.** The status chip cycles `todo → drafting → needs-edit → complete` (wraps). *AC:* one click advances + persists; the new status reflects immediately in binder, inspector, and all corkboard lenses. (INT-04)

### D — Editor Core (shared; SCR-03/04)
- **FR-030 Rich text.** Headings, bold/italic/underline/strikethrough, ordered/bulleted/check lists, table, link, image, blockquote, horizontal rule, text-align, text color, undo/redo. (Tables — creation, reshaping and merged cells — are specified in FR-036–038.)
- **FR-031 Persistence.** Content is ProseMirror JSON, autosaved debounced ~500ms via `document-repo`. *AC:* edits survive reload; no save bypasses the repository.
- **FR-032 Insert blocks.** Insert math, code, and diagram blocks via toolbar and slash menu. *AC:* each inserts the correct custom node; round-trips through save/reload. (A table is also offered in the slash menu; its entry opens the size picker rather than inserting directly — FR-036. The ribbon keeps its single `⊞` control.)
- **FR-033 Live status bar.** Word count and cursor position update live (mono type).
- **FR-034 Document font family.** Rich-text documents support **per-selection** font family — a formatting mark on the existing `TextStyle` extension (present since Phase 2), like Word/Docs. The mark stores a font **catalog id** (`fonts/catalog.ts`), resolved to a CSS stack at render time (never a raw font name in content). Note + book modes only; typeset modes are engine-controlled (DR-005). Schema evolution via the TipTap Migrations API (DR-002); a picker (CMP-19) in the ribbon applies/clears it, grouped by category and previewed in-face. Non-core fonts load on demand, self-hosted (never a CDN). *AC:* applying a font to a selection survives save/reload and renders in that face; a pre-mark document round-trips byte-unchanged through the migration load; the mark is never offered in typeset modes; export carries the resolved stack (HTML/DOCX) and drops it cleanly (Markdown/TXT).
- **FR-035 Print Layout — an editable page layout.** *(post-MVP; revised, see DR-012.)* Rich-text documents (note + book) can be written **on a page** rather than in one continuous scroll. The writer picks `▤ Continuous` or `▥ Print layout` on the layout toggle (CMP-21, INT-10) and **edits in either** — Print Layout is a *layout preference*, not a preview mode. Both read the project's **page setup** (§5): size, orientation, margins, the same values the PDF export path reads. The choice persists per project; **Continuous is the default** for new projects.
  - **One live editor, styled as a page.** Print Layout renders the **same single ProseMirror instance** Continuous does, its surface sized to the real page width with the real margins as padding, page background and shadow from tokens, centered on the app background (CMP-22). Typing, selection, undo/redo, NodeViews (code/math/diagram), the selection bubble, the slash menu and the ribbon all behave identically, because it is the same editor. There is **no read-only state and no "Edit" affordance** — that concept does not exist in this mode. *AC:* type, format and insert a block in Print Layout; all take effect and the caret never leaves the page.
  - **Page boundaries are measured, and approximate (DR-012).** Usable page height is computed from `pageSetup`; break indicators and page numbers are drawn by an overlay over the continuous column at those intervals, recomputed (debounced) on content change, on page-setup change, on typography change, and on resize. They do **not** model widows/orphans or unbreakable blocks and can drift from the exported PDF. **The UI says so and never implies export fidelity** — "Preview export" is the exact answer. *AC:* changing page setup updates both the column width and the break interval.
  - **Exact preview is a separate, explicitly read-only action.** A **Preview export** action in the toolbar beside Export opens the **paged.js** rendering — the same pipeline the `/print` PDF route runs, from the same shared module (DR-007), so what it shows is what exports. It is transient (never the persisted layout choice) and closes on Esc or its Close button. It keeps the ordering invariant and the large-document guard below. *AC:* the action renders real paged.js pages; the layout preference is unchanged by opening or closing it.
  - **The two are labelled by fidelity, and told apart at a glance.** Both surfaces show numbered pages, so the *only* thing separating "roughly where this breaks" from "where this really breaks" is what papr calls them. That labelling is a requirement, not polish, and it must hold **without hovering and without scrolling**: the page column's approximation is stated in a caption that stays visible while writing *and* on every break mark itself (a page number alone reads as authoritative); the exact preview states, in its own caption, that it matches the exported PDF. Each names the other, so whichever surface a writer is on, the route to the other answer is on screen. *AC:* with the caption scrolled past, a break mark still identifies itself as approximate; the two captions name opposite fidelities and neither can be mistaken for the other.
  - **Type scale has exactly one source.** The editor surface and the paged pipeline resolve document type — size, line height, family, heading ladder — from the **same tokens** (`--editor-fs`, `--editor-lh`, `--font-doc-default`) through one shared module, so the same text cannot render at two sizes. *AC:* computed body font-size is identical in Continuous and Print Layout, and tracks the FR-121 typography setting in both.
  - **Editing in Print Layout is ordinary editing.** Autosave (FR-031: ~500 ms debounce, flush on document switch and `pagehide`) and the live status bar (FR-033: word count, cursor) behave exactly as in Continuous; the layout must not regress either. *AC:* type in Print Layout → reload → the text is there.
  - **Zen (INT-03).** Zen is now reachable from Print Layout — the ribbon that hosts its toggle exists there. Entering zen **keeps the page geometry** (reflowing the column mid-thought would jar) and hides the break overlay and its caption, which are furniture rather than text; exiting restores them. The layout preference itself is untouched.
  - **Scope.** Note + book only — the same rule as FR-034: typeset modes already have a real paginated preview (SCR-05) and diagram has no document. In a book, both the page column and the exact preview act on the **active document**, matching the ODT/RTF/DOCX export scope (FR-101/102); whole-binder pagination is future work, not built.
  - **Ordering invariant (exact preview + export).** Fonts referenced by the document (FR-034) are loaded and `document.fonts.ready` is awaited **before** pagination begins — paginating on fallback metrics yields wrong break positions that still look plausible, so the ordering is asserted, not eyeballed. Shared with the export route.
  - **Performance (NFR-06).** paged.js pagination is synchronous work proportional to document length, so the **exact preview** is guarded, never left to hang silently: past a warn threshold the loading state says so; past a higher confirm threshold it does not auto-paginate and asks first, showing the document's size. The editable layout carries no such cost — its overlay is one debounced measurement.
  - **Out of scope:** manual page-break insertion, headers/footers, exact in-editor pagination, whole-book pagination.
  - *AC:* toggling to Print Layout renders discrete pages with page numbers and the configured margins; the content is not editable there; toggling back restores editing with content unchanged; changing page size changes both the previewed page count/geometry and the exported PDF's page geometry, because both resolve from one page-setup function; paged.js loads only on entering Print Layout (or the print route) — never on the dashboard and never in continuous view (NFR-01); pagination begins only after `document.fonts.ready`; zen (INT-03) and Print Layout are mutually exclusive; the toggle is absent in typeset and diagram modes.
- **FR-036 Tables — create and read.** *(post-MVP; specifies the "table" of FR-030.)* A table is inserted at a size the writer chooses, not a fixed one. The ribbon's `⊞` control and the slash menu's `/table` entry both open the **table size picker** (CMP-24, INT-12): a grid on which the writer marks out columns × rows — by pointer or by arrow keys — and confirms. Range **1–20 columns × 1–20 rows**; the row count **includes** the header row. A **Header row** option (default on) decides whether the first row is header cells; the choice persists in `settings` (`editor.tableHeaderRow`). The new table has equal-width columns, fills the measure, and the caret lands in its first cell; one undo removes it. The UI never creates a table inside a table.
  - **Tables are legible while editing.** A multi-cell selection is visibly highlighted; a column border under the pointer shows a resize handle and a `col-resize` cursor (resizing already worked — it was invisible); a table wider than the measure scrolls horizontally inside its own wrapper instead of spilling off the page. Token-styled, no new colors.
  - *AC:* choosing 5 × 2 with Header row on inserts exactly five columns and two rows, the first a header row; the same insert works by keyboard alone (open, arrows, Enter) and from `/table`; Esc inserts nothing and returns focus to where it came from; the table survives save→reload; the Header row choice survives reload; selected cells and the resize handle have a visible, token-based style in both themes.
- **FR-037 Tables — structure editing.** A table can be reshaped after it exists: insert row above/below, insert column left/right, delete row, delete column, delete table, toggle header row, toggle header column. Two surfaces offer the same commands (INT-13): **on-table handles** (CMP-25) — a column bar, a row bar, a corner and two `+` strips drawn around the table that holds the caret — for doing it where the table is; and the **ribbon table menu** (CMP-26) — the complete list, and the keyboard route (NFR-04). Each action is **one undo step**. An action that cannot apply is disabled, never hidden; deleting the only row or the only column is disabled in favour of Delete table. Tab in the last cell still appends a row. The handles are **view-only chrome**: never part of the document JSON, never exported, printed or shown in the exact preview, and hidden in zen (INT-03) and wherever the editor is read-only. There is deliberately **no right-click table menu** — the browser's own context menu carries spelling suggestions, which a writing tool must not take away.
  - *AC:* each action changes the row/column count as named and survives reload; one undo reverts each; every action is reachable and operable by keyboard alone through CMP-26; exported HTML and stored JSON contain no handle markup; no handle renders in zen.
- **FR-038 Tables — merged cells.** A rectangular multi-cell selection can be **merged** into one cell (contents joined in reading order), and a merged cell **split** back into its grid (content stays in the first cell). Offered in CMP-26 and, for a multi-cell selection, in the selection bubble (CMP-12). Stored as the cells' `colspan`/`rowspan` attributes — the stock TipTap table schema, so **no content migration**. Row and column edits through a merged cell keep the table rectangular.
  - **Export carries merges (extends FR-100/101/102).** HTML, PDF (paged.js) and EPUB as `colspan`/`rowspan`; DOCX as column/row spans; ODT as spanned + covered cells (already the case); RTF as merged-cell controls. **Markdown and plain text cannot express a merged cell:** the content appears once and the merge is lost. The native TipTap renderer's output is accepted as-is (DR-007: no custom serializer), so a Markdown round-trip does not preserve merges.
  - **Out of scope (FR-036–038):** nested tables, cell background or border styling, sorting, formulas, captions, custom keybindings for table actions, and carrying column widths into DOCX/ODT/RTF (unchanged by this work).
  - *AC:* merging a 2 × 2 selection yields one cell with `colspan=2`, `rowspan=2` holding all four contents; split restores four cells; both survive reload; each export format has a test asserting the span (or, for Markdown and TXT, that export succeeds and no cell content is dropped); inserting and deleting a row and a column through a merged cell leaves a valid rectangular table; snapshot diff and word count handle a merged table without error.

### E — Diagram (SCR-06)
- **FR-040 Standalone canvas.** A `diagram` project is a full Excalidraw canvas, plain until acted upon.
- **FR-041 Contextual shape inspector.** The inspector docks on **shape-select** AND on **tool-select** (showing next-shape defaults); Esc returns to the plain canvas. *AC:* pick tool → set defaults → click canvas → shape drawn with defaults and auto-selected; mirrors upstream Excalidraw. (INT-07)
- **FR-042 Embedded draw-alongside.** Insert → diagram opens a pane beside the document. (INT-06)
- **FR-043 Dock ⇄ float.** ⧉ pops the pane into a floating window resizable in both dimensions; ⇥ snaps it back. Toolbar + inspector work in both and adapt to space. *AC:* state toggles both ways; canvas content preserved across the switch. (INT-06)
- **FR-044 Embed node.** Inserting places an `excalidrawEmbed` node rendering an inline SVG thumbnail; double-click re-opens the editor. *AC:* thumbnail updates on edit; node round-trips.
- **FR-045 Scene persistence.** Scenes persist to OPFS via `diagram-repo`; a `diagrams` record holds `sceneRef` + `thumbnail`. The stored scene keeps a **minimal tombstone** `{id, type, isDeleted: true, version, versionNonce, updated}` for each deleted element, so a merge can tell a deletion from an element it has not seen (FR-141). A tombstone holds no deleted content. Every reader of a stored scene (canvas load, standalone export) skips `isDeleted` elements: Excalidraw's `restore()` throws on minimal freedraw/line/arrow tombstones. *AC:* scene reloads byte-faithfully; a deleted element reloads as absent, and its text and points are not in the stored file.

### F — Typesetting: Typst & LaTeX (SCR-05)
- **FR-050 Typeset project.** Multi-file tree · source editor · live preview, for both engines behind one `CompilerEngine` (DR-005). *AC:* Typst fonts are bundled/self-hosted (OPFS, the data model's "Typst font assets") and **never fetched from a CDN at runtime** — typst.ts's default CDN font loading is disabled (spike finding: it fetches ~3.7 MB of fonts at init; local-first requires self-hosting).
- **FR-051 Worker compile.** Typst compiles in `typst-worker`, debounced ~300ms; errors surface; a shimmer shows during compile. *AC:* a syntax error shows a readable message and does not crash the preview; a valid edit updates the preview.
- **FR-052 Multi-file.** Virtual FS supports cross-file includes (`#include`/`#import` for Typst; `\input`/`\include` for LaTeX). *AC:* including another file resolves in compilation.
- **FR-053 PDF export.** Native typeset PDF from whichever engine is active. *AC:* exported PDF has selectable text.
- **FR-054 Engine chips.** Chips present **Typst and LaTeX, both active and user-selectable** (DR-009); the chip switches the active `CompilerEngine` and file conventions. *AC:* selecting Typst compiles via typst.ts; selecting LaTeX compiles via the LaTeX engine; the active engine persists on the project; previews and errors come from the selected engine.
- **FR-055 LaTeX engine.** LaTeX compiles via `texlyre-busytex` (BusyTeX family, TeX Live 2026; WASM) in `latex-worker`, behind `CompilerEngine`; multi-pass; native PDF. The engine (`busytex.wasm` ~32.5 MB) + its core package pack (texlive-basic data ~90.8 MB) are lazy-loaded on first LaTeX use (DR-009). *AC:* a core-only `.tex` document compiles to a PDF with selectable text; compile progress is shown ("Compiling… pass n").
- **FR-056 Hybrid package resolver.** On an engine file-not-found (kpathsea) miss, resolve in order: bundled core (engine preload) → OPFS fetch-cache → papr's static package store → offline-miss diagnostic. Resolution runs in the `/papr-tex/` Service Worker route (the engine's `remoteEndpoint` option → sync XHR `GET /papr-tex/{kpseFormat}/{filename}` on a miss); newly fetched packages write through to OPFS via `tex-cache-repo`; concurrent requests for the same path are deduped (DR-011). *AC:* a package present in core resolves with no network; a long-tail package fetches once then resolves from cache on a later compile (verified with network disabled after the first fetch); the remote endpoint is configurable in settings; the resolver **validates responses (content-type/magic bytes) and never trusts a bare 200** — an SPA-fallback `index.html` for a missing file registers as a miss, not a hit; non-package probes (project `.aux` files, `.vf` font metrics) 404 fast and feed the engine's persistent miss list.
- **FR-057 LaTeX core bundle + package store.** A curated core package set downloads on first LaTeX use (one-time, ~123 MB uncompressed — served compressed; cached in the engine's `EM_PRELOAD_CACHE`, DR-011); produced reproducibly by `scripts/build-tex-core.ts`, which **also produces the long-tail static package store** (files addressable as `{kpseFormat}/{filename}`, hostable on any static host/CDN — GitHub Pages is fine), both pinned to a TeX Live version (`tlVersion`). *AC:* after first-use download (one-time, progress shown), common documents compile fully offline; the published store serves an uncached long-tail package to the resolver.
- **FR-058 LaTeX offline behaviour.** Core-only documents compile fully offline; a document needing an uncached long-tail package while offline fails with a structured, package-named diagnostic and a "retry when online" affordance — never a silent failure or a misrepresented "offline" claim. *AC:* offline + core-only → compiles; offline + uncached package → named error; back online → fetches, caches, compiles; offline again → now compiles from cache.

### G — Math & Code Blocks
- **FR-060 Math block.** MathLive input; KaTeX render inline (LaTeX in rich-text docs). *AC:* lazy-loads MathLive on insert; stores source; renders on blur.
- **FR-061 Code block.** CodeMirror 6 with language select + syntax highlight; vim-mode toggle (setting). *AC:* lazy-loads the language pack; vim mode reflects the setting.

### H — Corkboard (SCR-10)
- **FR-070 One model, three lenses.** Grid, freeform, and lanes all render the **same** card data (a book's documents). (INT-05)
- **FR-071 Grid = manuscript order.** Cards in tree order; clicking a card's chip cycles status (FR-025).
- **FR-072 Freeform = plot board.** Drag cards freely; dashed connector lines follow to show relationships. *AC:* positions persist per project.
- **FR-073 Lanes = progress.** `‹ ›` move a card across todo / drafting / editing / done. *AC:* moving updates the document's `status`.
- **FR-074 Cross-lens consistency.** A mutation in any lens (status, add, reorder) reflects in all lenses and in the binder/inspector. *AC:* add a card in grid → present in freeform and lanes; change status in lanes → grid + freeform agree without reload.

### I — Snapshots (SCR-08)
- **FR-080 Take snapshot.** Save a full content copy of the active document with timestamp + optional label.
- **FR-081 Diff + timeline.** Inspector lists snapshots; a `▤ diff / ⇄ timeline` switcher toggles a side-by-side added/removed diff and a horizontal filmstrip. *AC:* selecting a version in the timeline + "compare" opens the diff preloaded with that version.
- **FR-082 Revert.** Revert replaces current content with a snapshot and auto-creates a safety snapshot of the pre-revert state. *AC:* content matches the chosen snapshot; a new snapshot labeled as pre-revert exists.

### J — Research (SCR-07)
- **FR-090 Source binder.** A Research folder in the binder holds PDF / web / image sources.
- **FR-091 Docked viewer.** Selecting a source docks the right viewer (PDF → page thumbnails + highlight strip; web → reader view; image → preview); the editor does not move. (INT-01)
- **FR-092 Source storage.** Source binaries live in OPFS via `asset-repo`. *AC:* a re-opened source renders without re-import.

### K — Export
- **FR-100 Text formats.** Export Markdown / HTML / JSON / TXT via TipTap v3 renderers (DOM-less in `export-worker`). *AC:* Markdown round-trips through `parseMarkdown`; JSON equals stored ProseMirror JSON.
- **FR-101 Rich formats.** PDF (rich-text via paged.js; typst native), DOCX, and ZIP project backup to disk via FSA. *AC:* rich-text PDF has selectable text (DR-007); ZIP re-imports to an equivalent project.
- **FR-102 Interchange formats — ODT, RTF, EPUB.** *(post-MVP; extends FR-100/101, same pipeline.)* Three further rich-text formats, all produced in `export-worker` from the same ProseMirror tree, all landed via the FR-101 FSA-with-download-fallback path. Offered in note + book projects only; diagram and typeset projects keep their existing format sets (their content is not a ProseMirror document). No new runtime dependency — `jszip` only.
  - **ODT** (`application/vnd.oasis.opendocument.text`) — an ODF 1.3 package: `mimetype`, `META-INF/manifest.xml`, `content.xml`, `styles.xml`, `meta.xml`, plus `Pictures/` for embedded diagrams. Maps headings, paragraphs, marks (bold/italic/underline/strike/link/color/font), bullet + ordered + task lists, tables, blockquote, horizontal rule, images.
  - **RTF** (`application/rtf`) — hand-rolled RTF 1.x from the tree: a font table (incl. FR-034 document fonts), a color table, headings as sized/bold paragraphs, marks, lists as indented prefixed paragraphs, and tables.
  - **EPUB 3** (`application/epub+zip`) — `mimetype`, `META-INF/container.xml`, `OEBPS/content.opf` (metadata + manifest + spine), `OEBPS/nav.xhtml`, one XHTML file per chapter, and `OEBPS/images/` for diagrams. Chapter bodies come from the existing DOM-less HTML renderer, emitted as valid **XHTML**. **Book** projects export the whole binder — one XHTML file per document in tree order, spine and TOC following the binder hierarchy (`research` sources excluded — they are binary assets, not prose). **Note** projects export a single chapter. Metadata: `dc:title` (project/document name), `dc:creator` (the app-level **`author` setting**, Settings → Export; omitted when unset), `dc:language` (`en`, matching the English-only MVP), a generated `urn:uuid:` `dc:identifier`, and a `dcterms:modified` timestamp.
  - **Custom nodes.** Math → EPUB: MathML via the existing KaTeX MathML path (declared `properties="mathml"` on the manifest item); ODT + RTF: the LaTeX source as readable text (an ODF formula object is an embedded sub-document — out of proportion to the value, and unverifiable by a structural test). Code blocks → monospace, whitespace-preserving paragraphs in all three. Diagram embeds → EPUB: the scene SVG written into the package and referenced by `<img>`; ODT: the SVG in `Pictures/` with a manifest entry, placed in a `draw:frame`; RTF: a `[Diagram]` placeholder. Fonts (FR-034) → ODT text styles / RTF font table / EPUB inline `font-family`; **font files are never embedded** (licensing + weight) — only the family name/stack is referenced.
  - *AC:* ODT and EPUB are valid ZIPs whose **first entry is `mimetype`, stored uncompressed**; every emitted XML/XHTML part is well-formed; a multi-chapter book's OPF spine order equals binder tree order and `nav.xhtml` lists every chapter; RTF escapes `\`, `{`, `}` and emits non-ASCII as `\uNNNN?`; each custom node produces its per-format output above; all three appear in the export menu for note + book and in neither diagram nor typeset; nothing heavy is added to the main bundle (NFR-01) and nothing runs on the main thread (NFR-02).

### L — Persistence & Durability (functional surface)
- **FR-110 Repository-only storage.** All reads/writes go through `persistence/` repositories. *AC:* no `Dexie`/OPFS/FSA call exists outside `persistence/` (lint/grep check).
- **FR-111 Durable storage.** Request `navigator.storage.persist()`; show durability state in the status bar + settings. *AC:* status reflects the actual `persisted` result.
- **FR-112 Project import/export.** `.zip` export/import via FSA with a download fallback. (FR-101)
- **FR-113 Local-first reassurance.** "saved locally ✓" stays. There are no email/password/identity-provider accounts, ever; device sync (DR-013), off by default, is the only remote affordance. Local single-user use never requires any server (NFR-07). *AC:* no sign-in or account UI exists, and nothing networked happens for sync until the user turns it on or links a device.

### M — Settings & Theming (SCR-09)
- **FR-120 Settings shell.** Nav + form spine, a global search across all sections, and a live preview that appears **only when a setting changes**. *AC:* search finds settings across sections; changing theme/accent/font-size/line-height/width updates a live sample before commit.
- **FR-121 Theme & typography.** Light/dark + accent, font-size, line-height, page width, and **UI font family** (default Comfortaa — the brand face — user-overridable from the font catalog; replaces the `--font-ui` token value, `--font-mono` stays independent); persisted; applied via `data-theme` + CSS tokens. The UI-font picker is CMP-19 (the same component as FR-034), in the Appearance section (SCR-09); non-default fonts load on demand, self-hosted (never a CDN). *AC:* reload preserves the theme AND the UI font; tokens update without a full reload; the UI font never overrides `--font-mono`; the live preview reflects the chosen UI font before commit.
- **FR-122 Keybindings.** Configurable shortcuts incl. a vim-mode toggle (feeds FR-061 / Typst editing).

### N — PWA / Offline
- **FR-130 Installable & offline.** Installable PWA; the full app is cached and behaves identically offline. *AC:* after first load, the app boots and all local data is available with the network disabled.

### O — Cross-device sync (DR-013)
- **FR-140 Change tracking.** Every write to a synced table, through any path, is captured at the Dexie layer. *AC:* every write that changes a unit, through repositories, `export.ts` import, cascading deletes or `clear()`, stamps the changed units' HLC clocks in `syncMeta` and sets `dirty = 1`, whether sync is on or off; a delete leaves a marker carrying the clocks it saw (a deleted project also keeps its last fields); `texCache`, device-local settings (`latex.storeEndpoint`, `panes:*`), `syncState` and `syncMeta` are never tracked; writes applied from remote are not re-tracked; the v2 upgrade backfills existing records with clock 0; clocks stay monotonic across tabs and reloads.
- **FR-141 Merge and conflict copies.** Devices converge and nothing a user typed is silently lost. *AC:* two devices exchanging states converge in any delivery order; fields edited on different devices both survive and the same field resolves to the newer clock; concurrent content edits produce exactly one `(conflict copy)` beside the original (a book sibling document, a typeset sibling file never made the entry file, or a note project in the same folder with the same tags), its name unique among its siblings (`(conflict copy 2)`, `(conflict copy 3)`, …, so typeset files never shadow each other), created by the device that applies the losing side (a copy's ids — its document, and for a note its project too — derive deterministically from the original document id and the losing clock, the one exception to `crypto.randomUUID()` ids, so devices that each apply the same losing side create the same copy and it merges); drawings merge element-wise (higher `version`, ties by `versionNonce`, deleted elements kept, `files` unioned) with no copy; a delete loses to an edit it had not seen, restoring its project if needed; children of a deleted binder parent move to the root; a move that would create a cycle is dropped; a linking device adopts the profile's settings, then settings merge per key; a record's blob is in OPFS before the record appears.
- **FR-142 Encryption and recovery phrase.** Everything the server holds is ciphertext. *AC:* a 128-bit root secret is shown once as a 12-word phrase (checksummed wordlist, typos caught) that the user must confirm saving, with the plain warning that losing every device and the phrase makes the synced copy unrecoverable; HKDF derives the profile id, recovery auth, an AES-256-GCM key and an HMAC key for opaque record keys; each record change and blob is encrypted with a random 96-bit nonce and the record key as associated data, so a swapped record or tampered ciphertext is rejected; the recovery phrase restores the profile on a new machine; crypto and PAKE load only when sync is on or its dialog opens (NFR-01).
- **FR-143 Device linking.** A new device joins with a short code. *AC:* the first device shows a link code (two words + two digits) that is single-use and valid 10 minutes; the first word is the public mailbox address, and the second word and digits are the secret; the exchange must be a **PAKE** (e.g. CPace or SPAKE2), so a wrong guess burns the code and neither the server nor an eavesdropper can test guesses offline; entry tolerates case, spaces and dashes; a joining device downloads the profile with progress and its pre-existing projects are kept and merged in, never discarded; an expired, used or wrong code gives a named error.
- **FR-144 Sync server.** An open-source server holds the encrypted profile. *AC:* Bun.serve + `bun:sqlite`, versioned `/v1`, per-device bearer tokens stored as SHA-256; no accounts, and a setting closes the server to new profiles with a named response while existing profiles keep working; push assigns a per-profile monotonic `seq`, pull returns changes since a cursor; a reset or restored server and a cursor older than the retained deletion markers give two **different** named replies (*epoch changed*, *cursor expired*), and neither stores nor returns records; the server keeps only the latest ciphertext per record key, deletion markers 90 days and collects unreferenced blobs after a grace period; per-profile quota defaults to 500 MB; a server-wide disk limit refuses new profiles with a named "server full" response while existing profiles keep syncing within quota; below a free-space floor, pushes that add data stop with a named error; **when the server is full or a profile is over quota, deletions, pulls and profile deletion still work**; profiles never expire; blobs are capped at 100 MB each; per-IP rate limits cover profile creation, link attempts and mailbox lookups; the link relay carries every message round of the PAKE, closes a mailbox after one failed attempt, and never issues an address word that is already in use; removing a device revokes its token but keeps its local copy; `bun server/admin.ts` reports disk use against the limit, lists profiles by size, deletes one, and marks the server as restored from a backup (every profile gets a new epoch); covered by `bun test server/`.
- **FR-145 Sync engine and offline queue.** Changes flow without the user acting. *AC:* one syncing tab per device (Web Locks) with other tabs informed over BroadcastChannel; push ~2 s after the last change, pull on start, focus, `online` and every 60 s while visible, exponential backoff on errors; offline edits queue as `dirty` rows and send on reconnect; first upload and first download show byte and item progress; sync requests are never cached by the service worker; **a device away longer than deletion markers are kept (*cursor expired*) reconciles against a full download without dropping unsynced local work:** records never uploaded are kept and uploaded, and records edited locally but deleted elsewhere are kept as copies; until that reconcile exists (S4), the client stops on that reply and changes nothing; every failure is a named error, never silent (offline, server unreachable, quota full with "changes stay on this device", server full, server closed to new profiles, away too long, profile deleted elsewhere, device removed, code wrong or expired).
- **FR-146 Views react to remote changes.** Remote data never silently overwrites open work. *AC:* a remote-apply change event (table + ids, relayed to other tabs) refreshes the dashboard lists and an open workspace's binder and corkboard; the open editor, and the typeset source editor, takes incoming content in place when it has no unsaved edits, and otherwise keeps the local edit and saves the incoming content as a conflict copy; the open diagram canvas merges the incoming scene element-wise and applies it through `updateScene`, so the next autosave never writes a stale scene; a notice names the device and opens the copy (INT-15); conflict detection compares each field against the clock it last synced at (`contentBase`), not only "never pushed", and repeated conflicts on one document do not pile up duplicate copies.
- **FR-147 Sync UI.** The whole flow is usable and honest. *AC:* the dashboard header carries the Sync button (CMP-27) from launch; the Sync dialog (SCR-11) walks off, recovery phrase, uploading/downloading, link code, code entry, recovery-phrase entry, done and every named error; the status bar shows `synced ✓` / `n changes waiting` / `offline — saved locally` / `sync error` (CMP-28); Settings → Sync (CMP-29) lists devices (rename, last seen, this-device marker, remove), the server endpoint, usage against quota, show recovery phrase, **Stop syncing on this device** (keeps local data) and **Delete synced data from server** (confirmation; local copies kept); copy states that documents stay on the device and, if sync is on, travel encrypted to the user's other devices.

---

## 10. Non-Functional Requirements

- **NFR-01 Lean shell / lazy heavy deps** (§8). *AC:* the initial route does not download Excalidraw/React, typst.ts, pdf.js, MathLive, paged.js, or docx.
- **NFR-02 Off-main-thread heavy work.** Typst compile and export run in Workers; the UI stays responsive (no long main-thread blocks during compile/export).
- **NFR-03 No silent data loss.** Persistent storage requested; quota/IO errors surfaced, never swallowed.
- **NFR-04 Accessibility baseline.** Keyboard-navigable, visible focus, AA contrast (see `Design.md` §A11y).
- **NFR-05 One visual grammar.** Four pane types + select→inspect pattern across all modes (`Design.md` §6).
- **NFR-06 Editor performance.** Responsive on large documents; defer viewport virtualization until measured.
- **NFR-07 Local use never requires a server (forward-compatible).** The local-first, single-user experience must never require any server. Optional additive services: the **static LaTeX package store** (DR-011), the **encrypted cross-device sync server** (DR-013, off until the user links a device) and, post-MVP, **collaboration sync** (DR-008 / Hocuspocus). None of these may ever become a dependency of local single-user use. *AC:* with sync off and the LaTeX engine unused, the app makes no non-asset network requests; LaTeX core documents compile without contacting the package store after the first-use bundle download; with sync on, sync requests go only to the configured sync endpoint (LaTeX package fetches remain as above).
- **NFR-08 Sync confidentiality.** The sync server stores and sees only ciphertext (DR-013), plus the facts it needs to run: the profile id, opaque record keys, ciphertext sizes, timestamps, device count, client IPs at the transport layer, **which records are deletions** (to expire their markers) and **which stored files a record uses** (to collect unused ones). Never names, titles, content, file names or record types. *AC:* after a sync session, the server's SQLite file and blob directory contain none of the test's known titles, content strings or file names.

---

## 11. Conventions (human summary; agent rules live in `CLAUDE.md`)

Svelte 5 runes; `{#snippet}` over `<slot>`; TypeScript strict, no `any`, branded IDs; small components (split past ~200 lines); all persistence via repositories; `crypto.randomUUID()` for IDs (except sync conflict copies, FR-141); English-only (no i18n at MVP); **bun** + Vite; Vitest + Playwright (+ `fake-indexeddb`); commits imperative < 72 chars **citing IDs**; branches `feat/…`, `fix/…`, `refactor/…`.

---

## 12. Test Strategy (tied to acceptance criteria)

- **Unit (Vitest):** repository logic, status-cycle/tree operations, ProseMirror serialization, Markdown round-trips. Persistence tests use `fake-indexeddb`.
- **Container formats (FR-102):** assert **structure, not rendering** — ZIP entry order and storage method, required parts present, XML/XHTML well-formedness (parsed, not regex-matched), spine/TOC order against binder order, and escaping. Rendering fidelity is a reader's job; a structural failure is ours.
- **Component (`@testing-library/svelte`):** the component states enumerated in `Design.md` (default/hover/active/disabled/loading/empty/error).
- **E2E (Playwright):** each user-visible FR as a flow — e.g. FR-001 create→route, FR-024 reorder→reload, FR-074 cross-lens consistency, FR-082 revert, FR-101 export round-trip.
- **Sync server (`bun test server/`, script `test:server`):** `server/` runs on Bun's own test runner, because `bun:sqlite` needs the Bun runtime. The real client cycle also runs against the real server from Vitest.
- **Rule:** an FR is not Done until its acceptance criteria are covered by at least one automated test.

---

## 13. Traceability Matrix

Capability → FRs → primary Screen(s) → owning Module(s).

| Area | FRs | Screen(s) | Module(s) |
|---|---|---|---|
| Dashboard & projects | FR-001–005 | SCR-01, SCR-02 | `dashboard/`, `persistence/` |
| Plain note | FR-010–014 | SCR-03 | `editor/` |
| Book workspace | FR-020–025 | SCR-04 | `binder/`, `editor/`, `shared/` |
| Editor core | FR-030–038 | SCR-03, SCR-04 | `editor/`, `editor/print`, `editor/table`, `fonts/` |
| Diagram | FR-040–045 | SCR-06 | `diagram/`, `editor/extensions/diagram`, `persistence/` |
| Typesetting (Typst & LaTeX) | FR-050–058 | SCR-05 | `typeset/`, `workers/{typst,latex}-worker`, `service-worker.ts` (+ `typeset/latex/papr-tex-handler`), `persistence/tex-cache-repo` |
| Math & code | FR-060–061 | SCR-03, SCR-04 | `editor/extensions/{math,code}-block` |
| Corkboard | FR-070–074 | SCR-10 | `corkboard/`, `binder/` |
| Snapshots | FR-080–082 | SCR-08 | `snapshots/`, `persistence/` |
| Research | FR-090–092 | SCR-07 | `research/`, `persistence/` |
| Export | FR-100–102 | (all editors) | `editor/export`, `persistence/export`, `workers/export-worker` |
| Persistence/durability | FR-110–113 | status bar (all) | `persistence/` |
| Sync: change tracking | FR-140 | — | `persistence/sync/`, `persistence/db.ts` |
| Sync: merge + conflict copies | FR-141 | SCR-03, SCR-04, SCR-05 (copies appear here) | `persistence/sync/`, repos |
| Sync: encryption + recovery phrase | FR-142 | SCR-11 | `lib/sync/crypto/` |
| Sync: device linking | FR-143 | SCR-11 | `lib/sync/`, `server/` |
| Sync: server | FR-144 | — | `server/` |
| Sync: engine + offline queue | FR-145 | status bar (all) | `lib/sync/`, `persistence/sync/` |
| Sync: views react to remote changes | FR-146 | SCR-01, SCR-03, SCR-04, SCR-05, SCR-06 | `lib/sync/`, `dashboard/`, `editor/`, `typeset/`, `diagram/` |
| Sync: UI | FR-147 | SCR-11, SCR-01, SCR-09 | `lib/sync/`, `dashboard/`, `settings/` |
| Settings & theming | FR-120–122 | SCR-09 | `settings/`, `shared/`, `fonts/` |
| PWA/offline | FR-130 | — | app shell, `vite-plugin-pwa` |

---

## 14. Build Sequence (each phase = a set of FRs; one Claude Code session per line)

**Phase 0 — Decide & spike *(complete)*:** DR-001 (framework), DR-008 (Yjs spike), DR-005 (Typst→SVG spike + LaTeX→PDF spike via BusyTeX). Findings: `docs/spikes/phase0-REPORT.md`; decisions folded into DR-005/008/009/011.
**Phase 1 — Foundation:** scaffold; FR-110/111 (persistence + durability); workspace shell (rail/side/main/insp); FR-121 theme.
**Phase 2 — Editor & projects:** FR-030/031/033; FR-001/002/003/004/005 (dashboard + chooser).
**Phase 3 — Note & book:** FR-010–014 (note); FR-020–025 (book).
**Phase 4 — Blocks:** FR-061 (code); FR-060 (math); FR-032 insert plumbing.
**Phase 5 — Diagram:** FR-040/041 (standalone); FR-042–045 (embed + dock/float + persistence).
**Phase 6 — Typesetting:** FR-050–053 (typeset mode, Typst engine); FR-055 (LaTeX engine in `latex-worker`); FR-056/057 (hybrid resolver + core bundle); FR-058 (offline behaviour); FR-054 (both chips active).
**Phase 7 — Planning & history:** FR-070–074 (corkboard); FR-080–082 (snapshots).
**Phase 8 — Research & export:** FR-090–092; FR-100/101/112.
**Phase 9 — Settings, PWA, polish:** FR-120/122; FR-130; FR-113; NFR pass (a11y, perf, lazy-load audit, NFR-07 network audit).

**Pre-launch — cross-device sync (DR-013), one cluster per line:**
**S0 — Spec:** this rewrite of `ARCHITECTURE.md`, `Design.md`, `CLAUDE.md`.
**S1 — Change tracking + merge:** FR-140/141 — Dexie v2, capture middleware, clocks, markers, remote-apply, conflict copies; fully local, tested with two in-memory DBs.
**Gates for the whole sequence:** no real documents and no public deployment of the sync server before S3's encryption exists; automatic sync stays off for users until both S4 blockers are fixed.
**S2 — Sync server:** FR-144 — `server/` with all endpoints, quotas, retention, admin CLI, tests; CI runs `test:server`; the client cycle handles *epoch changed* and stops on *cursor expired*.
**S3 — Crypto + linking:** FR-142/143 — key derivation, recovery phrase, record/blob encryption, PAKE linking (CPace or SPAKE2), tested against the real server.
**S4 — Engine + live views:** FR-145/146 — scheduler, Web Locks, initial upload/download, blobs, offline queue, error states, remote-change events into dashboard / workspace / open editor. **Required:** the full reconcile after *cursor expired*, which never drops unsynced local work (FR-145). **Blockers carried from S1** (both must land before sync runs for users; details in `docs/superpowers/specs/2026-11-28-sync-s1-followups.md`): the open diagram canvas merges incoming scenes before its next autosave (FR-146); image bytes referenced only by tombstones are dropped, never carried back by the scene `files` union.
**S5 — UI:** FR-147 — CMP-27–30, SCR-11, SCR-09 Sync section, status bar, copy changes, e2e flows.
**S6 — Ship:** `Deploy.md` (VPS + Caddy + systemd + SQLite/blob backups); **required:** a health check on `/v1/health` that restarts the server when it does not come up or stops answering (a running process is not proof: it can hang before it listens); provider and monthly cost ceiling, NFR-07/08 audits.

*Post-MVP, one cluster per line:*
**Interchange export:** FR-102 (ODT, RTF, EPUB) — extends the Phase 8 pipeline; no new dependency.
**Print Layout:** FR-035 (project page setup + paginated view) — refactors the print route onto a shared pipeline; no new dependency.
**Print Layout revision:** FR-035 again (DR-012) — the page layout becomes an **editable** CSS page simulation over the live editor with measured, approximate break indicators; paged.js is demoted to an explicit read-only "Preview export" action; document type scale is unified into one shared module so the editor and the paged pipeline cannot render the same text at different sizes.
**Tables — create & read:** FR-036 (size picker from ribbon + slash menu; visible cell selection and column-resize handle; wide tables scroll) — CMP-24, INT-12; no new dependency.
**Tables — structure:** FR-037 (on-table handles + the ribbon table menu: rows, columns, header toggles, delete) — CMP-25, CMP-26, INT-13. Depends on FR-036.
**Tables — merged cells:** FR-038 (merge/split, the bubble's cell-selection variant, and merged cells carried through every export format) — extends the FR-100/101/102 exporters. Depends on FR-037.

---

## 15. Scope & Roadmap

**In scope (MVP):** everything in §9 FRs and §10 NFRs — including **both Typst and LaTeX** typesetting engines, user-selectable, with the hybrid LaTeX package strategy (DR-009, DR-011), and **cross-device sync** (DR-013, FR-140–147): encrypted, off until a device is linked.
**Out of scope (MVP):** accounts/auth, real-time collaboration, comments/mentions, notifications, org workspaces (DR-008).
**Shipped post-MVP:** FR-102 interchange export (ODT, RTF, EPUB) — same worker pipeline, no new dependency (DR-007 table). FR-035 Print Layout — writing on a real page: an editable CSS page simulation over the live editor, with paged.js kept as the exact "Preview export" (DR-012) and one shared page-setup resolver plus one shared type scale, so what is written, previewed and printed cannot drift.
**Licensing:** papr is **AGPL-3.0-or-later** — single license, no dual licensing, no CLA (inbound = outbound). The engine dependency `texlyre-busytex` (AGPL-3.0-or-later) is used as-is (DR-011).
**Watch-items:** LaTeX engine integration risk (if it threatens launch, fall back to a disabled chip per DR-009 — a generic schedule escape hatch only); first-use LaTeX download size + operating the papr-published package store (DR-011, NFR-07); operating the sync server (DR-013: disk limit, backups, abuse limits); typst.ts cadence vs upstream (DR-005); large-document performance (NFR-06); codemirror-lang-typst 0.4.0 incremental-reparse wasm panic — papr wraps it with a full-reparse guard (`typst-resilient.ts`); drop the wrapper only when an upstream fix ships and is verified against rapid-edit sequences; full tex store build + publication deferred to release prep — dev and e2e use the local fixture (`make-tex-store-fixture.ts`), the builder (`build-tex-core.ts`) is implemented and unit-tested, and the default endpoint flips to the published store at release (FR-057).
**Resolved debt:** PM-keyboard deletion of an `excalidrawEmbed` orphaned its `diagrams` record (a NodeView cannot distinguish delete from unmount). Fixed in Phase 9 by `persistence/diagram-gc.ts` — a global sweep run on project open and before export: a diagram whose `ownerRef` is neither a project id nor an embed id present in ANY document, and older than a 5-min grace (`updatedAt`), is collected (undo-safe). Global (not per-project) because embed ids are unique and diagrams carry no `projectId`, so "unreferenced anywhere" is the only safe orphan test. The embed's **Remove** button takes the same path — it deletes the node only and never the scene — so undo (which re-inserts the same `embedId`) finds the drawing again.

---

## 16. Glossary

**Binder** — left-sidebar tree for book/typeset projects. **Book / Note / Typst / LaTeX / Diagram** — the five project types (DR-010). **Typeset mode** — the engine-agnostic IDE (SCR-05) shared by Typst and LaTeX projects. **`CompilerEngine`** — the one interface both typesetting engines implement (DR-005). **kpathsea** — TeX's file-lookup; its "file not found" miss drives the LaTeX package resolver (DR-011). **texCache** — app-global OPFS cache of *fetched* long-tail LaTeX packages (the bundled core lives in the engine's `EM_PRELOAD_CACHE` — DR-011). **Corkboard** — three-lens card view over a book's documents. **Lens** — one of grid/freeform/lanes; all share one data model. **Scene** — a serialized Excalidraw drawing (OPFS). **Snapshot** — a saved full content copy for revert. **Embed node** — a custom TipTap node (diagram/math/code) inline in content. **Mode** — the `main`-pane experience selected by project type. **OPFS** — browser-local binary storage. **FSA** — File System Access API (real files). **Repository** — the only layer allowed to touch storage. **FR / NFR / DR / SCR / CMP / INT** — stable IDs for requirements / non-functional reqs / decisions / screens / components / interactions.

---

*This document describes decided architecture and the functional contract. Change a Decision Record or an FR by editing it here and updating `CLAUDE.md` in the same change — never diverge silently. UI specifics live in `Design.md`.*
