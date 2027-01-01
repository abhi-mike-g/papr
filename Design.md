# papr — Design Specification

> **Audience:** the papr team, contributors, and AI coding agents (Claude Code).
> **Purpose:** the UI/UX source of truth — *how papr looks and behaves*. It specifies screens, components, interaction patterns, and design tokens precisely enough to build from. It pairs with `ARCHITECTURE.md` (the *what/how-built* spec, owner of `FR`/`DR`/data) and `CLAUDE.md` (agent rules).
> **How the docs relate:**
> - **This file owns:** Screens (`SCR-##`), Components (`CMP-##`), Interaction patterns (`INT-##`), design tokens, typography, accessibility baseline.
> - Every screen lists the **`FR-###`** (from `ARCHITECTURE.md`) it satisfies, so design ↔ behaviour ↔ module are traceable end to end.
> - The interactive wireframe `papr wireframes v2 (standalone).html` is the **visual reference**; this document is its written, buildable specification. Where they differ, **this document wins** (the wireframe lags edits).
>
> **Status:** living spec, iteration v5 (Phase 0 findings applied; LaTeX engine + licensing finalized — see `ARCHITECTURE.md` DR-005/008/009/011). Source of truth for layout & interaction; **not** for final visual styling (see §1, the durable/skin split). Last updated 2026-11-27.

---

## 0. Product thesis

A writer shouldn't need five tools — Docs for notes, Scrivener for books, Overleaf for typesetting, Excalidraw for diagrams, a corkboard app for planning. papr unifies them under one visual grammar, local-first. *Your words stay on this machine unless you turn on encrypted sync to your other devices.*

---

## 1. CRITICAL: durable spec vs. wireframe-only skin

The wireframe wears a deliberate **hand-drawn "sketch skin"** as a *fidelity signal* — it says "this is structure, not final UI." Two things are true at once, and conflating them is the most likely build mistake:

- **Durable (build this):** information architecture, layout structure, the four pane types, interaction patterns, component states, color *intent/roles*, type *hierarchy*, the six principles (§9). These carry into production unchanged.
- **Wireframe-only (do NOT build this):** the sketch aesthetic itself — wobbly asymmetric `border-radius`, hard-offset solid shadows (`7px 7px 0`), gray repeating-gradient placeholder bars (`.para`), cross-hatch image placeholders, card rotations, the browser-window frame (`.winbar`), the annotations layer, and Comfortaa-as-display. Production uses the token system in §2 with Tailwind for layout (per `ARCHITECTURE.md` §8).

| Element | Wireframe shows | Production builds |
|---|---|---|
| Borders | Wobbly hand-drawn, asymmetric radius | Clean tokenized radius (`--radius`) |
| Elevation | Hard solid offset `7px 7px 0` | Soft tokenized shadow (`--shadow-*`), defined in the visual pass |
| Body text placeholder | Gray `.para` bars | Real content / real empty states |
| Images | Cross-hatch + label | Real thumbnails / real previews |
| Corkboard cards | Slight rotation | Upright (rotation optional, ≤1°, decorative only) |
| Window chrome | `.winbar` three-dots + URL | None — papr is the app, not a mock of one |
| Display font | Comfortaa everywhere | Per §2 typography (Comfortaa retained as the brand/UI face; see token note) |

**Rule for agents:** when a wireframe detail is sketch-skin, implement the *structure and behaviour* it encodes, not its sketch styling.

---

## 2. Design tokens (canonical — referenced by `ARCHITECTURE.md` §8)

Production theming = **Tailwind for layout/spacing + CSS custom properties for these color/type tokens**, toggled via `data-theme` on `<html>`, persisted in `settings` (FR-121). Token *names* below are canonical; use them everywhere (no ad-hoc hexes).

### Color roles (values are the v2 light "paper" palette; dark theme overrides the same names)
| Token | Light value | Role |
|---|---|---|
| `--bg` | `#f6f4ee` | App background ("paper") |
| `--surface` | `#fbfaf6` | Cards / panels |
| `--fill` | `#ece9e1` | Sidebars, light boxes, rails |
| `--border` | `#c5c2b8` | Hairlines, dividers, input borders |
| `--text` | `#2c2a26` | Primary text & icons ("ink") |
| `--text-soft` | `#5a574f` | Secondary text, captions |
| `--accent` | `#2f6db0` | THE single accent — active, selection, primary actions only |
| `--accent-soft` | `#bfd4ea` | Accent backgrounds, selected-row fills (NOT focus rings — those use `--accent`, WCAG 1.4.11) |
| `--marker` | `rgba(255,209,71,.55)` | Highlighter; used sparingly |

> **Restraint rule:** one accent only. No gradients, no decorative color. Every colored element earns its place (principle §9.5).

### Status colors (the `status` field; cycle order todo → drafting → needs-edit → complete)
| Status value | Token | Value | Dot meaning |
|---|---|---|---|
| `todo` | `--status-todo` | `#b3543e` (red-clay) | not started |
| `drafting` | `--status-drafting` | `#2f6db0` (= accent) | in progress / draft |
| `needs-edit` | `--status-needs-edit` | `#c98a3c` (`--warn`) | needs editing |
| `complete` | `--status-complete` | `#5f8d6a` (`--good`) | done |
| (label-only) | `--status-idea` | `rgba(255,209,71,.9)` | idea/POV accent (yellow/purple in labels) |

### Label palette (project label model — `ARCHITECTURE.md` §5)
Document labels are project-level records (`projects.metadata.labels`, ordered `{ id, name, color }`); `documents.label` stores the id. `color` picks from a **fixed palette of existing tokens** — `--status-todo`, `--status-drafting`, `--status-needs-edit`, `--status-complete`, `--marker`, `--accent` — never a new hex. Default for new and migrated (previously free-text) labels: `--marker`. CMP-08 cards and the binder label dot render this color; the inspector's label field is a **picker** over the project's labels with an inline "new label" affordance (label management beyond the picker is out of MVP scope).

### Dark theme (provisional — pending the visual-design pass, §10)
Dark mode overrides the **same token names** via `[data-theme='dark']` on `<html>`. The values below are the provisional "ink" palette shipped in `src/app.css` (Phase 1) so the theme toggle (FR-121) has a real dark surface to switch to — they are **not final**. The visual-design pass (§10) owns the production dark palette and will replace these while keeping the token names. `--status-idea` is unchanged from light; the type scale, radii, and font tokens are theme-independent.

| Token | Provisional dark value |
|---|---|
| `--bg` | `#211f1c` |
| `--surface` | `#2a2823` |
| `--fill` | `#333028` |
| `--border` | `#4c483e` |
| `--text` | `#eae7de` |
| `--text-soft` | `#a8a496` |
| `--accent` | `#74a5d8` |
| `--accent-soft` | `#31567e` |
| `--marker` | `rgba(255,209,71,.3)` |
| `--status-todo` | `#cd7259` |
| `--status-drafting` | `#74a5d8` |
| `--status-needs-edit` | `#d9a55c` |
| `--status-complete` | `#82b18d` |
| `--shadow-1` | `0 1px 3px rgb(0 0 0 / .4)` |
| `--shadow-2` | `0 4px 14px rgb(0 0 0 / .5)` |

### Typography
- **UI face:** `--font-ui` — **default Comfortaa** (300–700; the brand/interface face), now **user-overridable** (FR-121) from the font catalog. The setting swaps only the token value; Comfortaa stays the default and the brand identity.
- **Document default face:** `--font-doc-default` — the rich-text editor's default document font (Comfortaa by default). Distinct from `--font-ui` (chrome) and from the per-selection document-font **mark** (FR-034); independent of the per-document `--editor-fs`/`--editor-lh`/`--measure` settings.
- **Monospace:** `--font-mono` (e.g. system mono) — **reserved** for code, file names, word counts, timestamps, status metadata, and **independent** of the UI/document fonts (the UI-font setting never overrides it). **Rule: mono = machine/data.**
- **Font catalog (FR-034 / FR-121):** one **view-free** source of truth (`src/lib/fonts/catalog.ts`), grouped **System / Sans / Serif / Mono / Display**. Each entry = `{ id, name, category, stack, source: 'system' | 'bundled', weights, license }`; content and settings store the **id**, resolved to the `stack` at render (never a raw name). Bundled fonts are OFL/Apache/public-domain, self-hosted via `@fontsource` (each listed in `THIRD-PARTY-LICENSES.md`); system fonts are referenced (zero bytes, availability varies by OS).
- **Font loading (NFR-01 + FR-130 offline):** a small **CORE** precaches — Comfortaa (UI default) + the document default + one serif/sans/mono fallback; everything else loads **lazily on first use** (dynamic import of the `@fontsource` CSS, `font-display: swap`). Workbox runtime-caches fetched font files for offline; an offline/uncached font falls back to its category stack — never a broken render or an error. The initial dashboard route pulls **no** non-core font files. **All font files self-hosted; never Google Fonts or any CDN** — the same-origin assertion in `tests/nfr.test.ts` is the gate.
- **Scale tokens:** `--fs-100` (caption) … `--fs-600` (page title); `--lh-tight`, `--lh-normal`, `--lh-loose`. Editor font-size / line-height / page-width are user settings (FR-121) and must read from tokens, not literals.

### Shape, spacing, motion
- `--radius` (base corner), `--radius-sm`, `--radius-lg`. **Production radius is symmetric** (the wobble is wireframe-only).
- Spacing on a 4px base scale (Tailwind spacing is fine).
- `--shadow-1/-2` defined in the visual pass (soft, not the hard wireframe offset).
- Motion: prefers-reduced-motion respected; transitions ≤150ms for state changes.

---

## 3. Layout shell & the four pane types (durable)

Every workspace composes from four pane types — this consistency is load-bearing (NFR-05):

| Pane | Token width | Role |
|---|---|---|
| `rail` (CMP-01) | 56px | Icon nav; what a `side` collapses into |
| `side` (CMP-02) | ~220px | Binder / outline / folders / file tree |
| `main` (CMP-03) | flex | Editor / canvas / preview; split-view capable |
| `inspector` (CMP-04) | ~232px | Metadata / properties / snapshots / shape props |

Plus `toolbar` (CMP-05) on top and `status bar` (CMP-06, mono) at the bottom. The status bar always shows word count + cursor position (when editing) and a **durability indicator** ("saved locally ✓"; FR-111/113).

**The universal pattern (INT-01):** select a thing in `side`/`main` → edit/inspect it in the right-hand pane. The book inspector, the diagram shape inspector, and the research viewer are all the same pattern.

---

## 4. Component inventory

Each component lists where it's used and the **states it must implement**. Component tests assert these states (see `ARCHITECTURE.md` §12).

> Default required states for any interactive component: **default · hover · focus-visible · active/selected · disabled**. Data components add **loading · empty · error**. List below notes only the notable extras.

- **CMP-01 Rail** — collapsed icon nav. Extra states: active-item. Used: all workspaces.
- **CMP-02 Side / Sidebar** — container for binder/outline/folders/file-tree. Collapsible to CMP-01 (INT-02).
- **CMP-03 Main** — editor/canvas host; supports split-view (editor | viewer/preview).
- **CMP-04 Inspector** — right pane; sectioned (synopsis/label/status/snapshots, or shape props). The label section is a picker over the project's labels (§2 "Label palette") with an inline "new label" affordance. Empty state when nothing selected.
- **CMP-05 Toolbar** — actions; the note editor uses the two-row **ribbon** variant (FR-011). Controls reflect selection state.
- **CMP-06 Status bar** — mono metadata + durability indicator.
- **CMP-07 Project card** (SCR-01) — title (Comfortaa), type glyph, folder/tags, updated time (mono). States: hover, selected, context-menu-open.
- **CMP-08 Corkboard card** (SCR-10) — title, synopsis, label color chip (from the project label model, §2 "Label palette"), status chip. Draggable (freeform/lanes). States: dragging, drop-target.
- **CMP-09 Status chip** (CMP used in card/inspector/lanes) — shows `status`; click cycles (INT-04). One chip component, used everywhere status appears.
- **CMP-10 Tree node** (CMP-02 content) — disclosure, title, type icon, label dot, status dot. States: selected, drag, drop-before/into/after, rename-inline.
- **CMP-11 Tag chip / Folder item** (SCR-01) — filter toggles. States: active-filter.
- **CMP-12 Selection bubble** (SCR-03) — floating B/I/U/link at cursor (FR-013). **On a multi-cell table selection** it keeps B/I/U and swaps link for **Merge cells** (FR-038) — a selection of whole cells has no single link target, and merging is the one thing that selection is uniquely for. States: visible/hidden, per-mark active, text-selection / cell-selection variant.
- **CMP-13 View switcher** — segmented control; used for corkboard lenses (⊞/✱/☰), snapshots (▤/⇄), engine chips (Typst/LaTeX, **both active**). One component, configurable; supports an optional disabled segment (generic capability, not used for the engine chips now that both ship — DR-009).
- **CMP-14 Shape inspector** (SCR-06) — Excalidraw properties island, re-skinned 1:1 (DR-004). Appears on shape-select and tool-select (INT-07).
- **CMP-15 Version card** (SCR-08) — timestamp (mono), label, thumbnail; selectable for compare.
- **CMP-16 +New chooser** (SCR-02) — overlay of project-type options (note/book/typst/latex/diagram, all active). States: option hover/selected.
- **CMP-17 PDF viewer pane** (SCR-07) — page thumbnails + highlight strip. States: loading, page-active, empty.
- **CMP-18 Floating window** (SCR-06) — the popped-out diagram; resizable both dims; dock/float controls (INT-06). States: docked, floating, resizing.
- **CMP-19 Font picker** (CMP-05 ribbon, FR-034 / SCR-09 Appearance, FR-121) — dropdown over the font catalog (§2), **grouped by category**, each option **rendered in its own face**, **searchable**, keyboard-navigable (roving/arrow keys, NFR-04), reflects the current selection's / UI font, "Default" clears the mark (FR-034) or resets to Comfortaa (FR-121). Token-styled; one component for both uses. States: default/hover/focus-visible/active + open/closed, search-filtered, option-active (current font), empty (no match), loading (an option's face still fetching).
- **CMP-20 Export menu** (CMP-05 toolbar) — a single dropdown of formats for the current mode; exports run one at a time. Per mode: **note + book** → Markdown · HTML · PDF · Word (.docx) · **OpenDocument (.odt)** · **Rich Text (.rtf)** · **EPUB (.epub)** · JSON · Plain text · Project backup (.zip); **diagram** → Scene SVG · Scene PNG · backup; **typeset** → the engine's PDF · backup. In a book, EPUB exports the **whole binder**; every other document format exports the **active document**. States: closed/open, item hover/focus-visible, busy (trigger reads "Exporting…", disabled). (FR-100, FR-101, FR-102) — *the richer export dialog (per-export title/author/scope options) is a later design change; the menu stays a flat list until then.*
- **CMP-21 Layout toggle + page setup** (CMP-05 toolbar, note + book only; FR-035) — a **CMP-13 segmented control** with two segments, `▤ Continuous` / `▥ Print layout`, plus a **`⚙ Page setup`** popover beside it. The toggle persists per project. **Page setup** is a *per-project* control — size (A4 · Letter · Legal), orientation (portrait · landscape) and the four margins in mm — deliberately **not** in Settings (SCR-09), because SCR-09 owns app-wide preferences and page size belongs to the artifact: one book is Letter, another A4. The same values drive the editable page column, the exact export preview and the PDF export, so what you see is what you get. Both segments are **editing** surfaces (DR-012) — the toggle changes how the page looks, never whether you can write on it. The print segment carries the `≈` marker (**`▥ Print layout ≈`**), the same glyph CMP-22's caption and marks use, so the toolbar itself distinguishes "pages you write on" from the exact `⎙ Preview export` sitting a few pixels away; the two tooltips are written as a contrasting pair (*approximate* vs *the exact pages your PDF will have*) rather than each describing itself in isolation. Popover: labelled fields, Esc closes, focus returns to its trigger (NFR-04); its hint names every consumer *and* states that in-editor page breaks are approximate. States: toggle default/hover/focus-visible/active per segment · popover closed/open · page-setup fields default/focus/invalid (out-of-range margin clamps rather than erroring).
- **CMP-22 Page canvas** (SCR-03/SCR-04 `main`, FR-035, DR-012) — the Print Layout **editing** surface: one continuous page column on `--fill`, the column itself `--surface` with `--shadow-2` and a hairline `--border`, its width the real page width and its padding the real margins, centered. It hosts the **live editor** — caret, ribbon, selection bubble and NodeViews all present; there is no read-only badge and no Edit button, because there is nothing to go back from. Page boundaries are an overlay drawn *over* the column: a hairline `--border` rule at each measured interval with a mono page number beside it (`--font-mono`, `--text-soft`). **The approximation is labelled twice, because once is not enough.** (1) A small `--text-soft` caption above the column, **`≈ Approximate page breaks · Preview export shows the real PDF pages`**, which **sticks to the top of the scroll area** — a caption that scrolls away stops being true the moment the writer reaches page four. (2) Every mark reads **`≈ Page 2`**, not `Page 2`: a bare page number is an authoritative claim, and these marks are not entitled to make it. The `≈` is the one glyph carrying that distinction, so it appears in both places and in the CMP-21 segment, never alone as decoration. The overlay is `pointer-events: none` so it never intercepts a click meant for the text, and both caption and marks are hidden in zen (INT-03). States: **empty** (no breaks yet — a document shorter than one page) · **measuring** (breaks recomputing after an edit; the previous rules stay put rather than flickering) · **ready**.
- **CMP-23 Exact export preview** (SCR-03/SCR-04 `main`, FR-035, DR-007/012) — the read-only paged.js rendering, opened by **`⎙ Preview export`** beside CMP-20 and closed by Esc or its **Close** button. Discrete page rectangles on `--fill`, each `--surface` with `--shadow-2` and a hairline `--border`, stacked with a gap; a dashed `--border` margin guide inside each page; a mono page number under each. A caption strip above the stack reads **"Exact export preview — read-only · matches your exported PDF"** with the page count and the Close button, so both halves of the contract — that you cannot type here, and that *this* is the surface the PDF agrees with — are stated rather than merely felt. It is the mirror of CMP-22's caption: one says approximate and points here, this one says exact. Text stays selectable (it is a document, not a picture). States: **loading** ("Paginating…", plus "this may take a moment" for long documents) · **confirm** (very long document: size shown + "Paginate anyway") · **ready** · **error**. Never the wireframe sketch skin: symmetric `--radius`, soft shadow, real page geometry.
- **CMP-24 Table size picker** (CMP-05 ribbon `⊞` + slash menu, FR-036) — a popover holding a grid of small squares on which the writer marks out a table. It opens at **8 × 6** and grows a row or a column at a time as the choice reaches its edge, to a maximum of **20 × 20**. **The choice is drawn as the table it will make, not as a patch of colour:** chosen squares take `--accent-soft` with an `--accent` hairline, and while *Header row* is on, the top row of the choice is solid `--accent` — the header band is visible before the table exists. Unchosen squares are `--surface` with a `--border` hairline. Below the grid sit the size in mono — **`4 × 3`**, columns × rows (`--font-mono`: it is data) — and a **Header row** checkbox (default on, remembered). Pointer: move to preview, click to insert. Keyboard: it opens with focus on the grid and **3 × 3** already chosen (so `⊞` then Enter still gives the old default); arrow keys grow and shrink the choice (→ ← columns, ↓ ↑ rows, never below 1 × 1); Enter or Space inserts; Tab reaches the checkbox; Esc closes with nothing inserted and returns focus to its trigger (the ribbon button, or the caret when opened from the slash menu). The grid is one tab stop (roving), and each square's accessible name is the size it stands for — "4 columns by 3 rows" — so the size is announced as focus moves. Focus follows the choice for pointer and keyboard alike, so the focus ring always marks the corner that defines the size. **Only a pointer that moves chooses:** a mouse merely resting where the popover opens (it can open by keyboard, or at the caret) does not change the choice. Inserting hands focus straight back to the editor, so typing continues into the first cell without a pause. Popover conventions as CMP-21's. States: closed/open · square default / chosen / chosen-header · grid initial / grown / at-maximum · checkbox on/off.
- **CMP-25 Table handles** (SCR-03/SCR-04 `main`, FR-037) — thin chrome drawn **around the table that holds the caret** (INT-01: select a thing → act on it), outside the table's box so it never covers a cell. A **column bar** above the table and a **row bar** down its left side, each divided into one segment per column or row; the segment for the caret's column and row is emphasized, so the handles also say *where you are*. Click a segment → that whole column or row is selected and its menu opens: *Insert column left · Insert column right · Delete column*, or *Insert row above · Insert row below · Delete row*. The **corner** where the bars meet selects the whole table and offers *Header row ✓ · Header column ✓ · Delete table*. A **`+` strip** along the bottom edge appends a row; one along the right edge appends a column. Bars and strips are `--fill` with a `--border` hairline; the caret's segment is `--accent-soft` with an `--accent` hairline; a selected segment is solid `--accent`; the `+` is mono. Symmetric `--radius-sm`, no shadow. Menus are the CMP-26 menu filtered to that scope. The handles are **pointer affordances, not tab stops** — a table would otherwise add dozens — and every action they offer is in CMP-26, which is the keyboard route (NFR-04; the same rule as drag-drop having a keyboard alternative). They are **never part of the document**: absent from stored JSON, exports, print and the exact preview (CMP-23), and hidden in zen (INT-03), like CMP-22's overlay, and wherever the editor is read-only. They show while the caret or a cell selection is inside the table. In Print Layout the row bar sits in the page margin. States: hidden/visible · segment default / hover / caret-here / selected · menu closed/open · `+` strip default / hover.
- **CMP-26 Table menu** (CMP-05 ribbon, FR-037/FR-038) — the ribbon's `⊞` is a **menu button** (`⊞▾`) with two faces. **Caret outside a table:** it opens CMP-24. **Caret inside a table:** it takes the ribbon's active styling — the same "this applies to your selection" signal every other ribbon control gives — and opens the table menu, grouped: **Rows** (Insert row above · Insert row below · Delete row) · **Columns** (Insert column left · Insert column right · Delete column) · **Cells** (Merge cells · Split cell) · **Header row ✓ · Header column ✓** · **Delete table**. An item that cannot apply right now is **disabled, not hidden**, so the menu never reshuffles: Merge needs a rectangular multi-cell selection, Split needs a merged cell, and Delete row/column is disabled when it would empty the table. Menu conventions as CMP-20's: arrow keys move, Enter activates, Esc closes; on close, focus returns to the editor with the selection intact, so writing continues. This menu is the **complete** list and the keyboard route for everything CMP-25 does. States: closed/open · trigger default / active (in a table) · item default / hover / focus-visible / disabled / checked.
- **CMP-27 Sync button** (SCR-01 dashboard header, FR-147) — a header button that is the entry to device sync. While sync is off it reads **`⇅ Sync across devices`** and opens SCR-11 at its *off* state; once sync is on it shows the sync state in words (`Synced`, `3 changes waiting`, `Offline`, `Sync error`; the count in `--font-mono`) and opens SCR-11. Symmetric `--radius`, `--surface` with a `--border` hairline; `--accent` only on focus and on the error state's marker. States: off / on-synced / on-pending / on-offline / on-error · hover · focus-visible · active · disabled (while the dialog is open).
- **CMP-28 Sync status** (status bar, beside "saved locally ✓", FR-145/147) — one of `synced ✓` · `n changes waiting` · `offline — saved locally` · `sync error`. **Never color alone:** every state carries its words and a distinct glyph; counts and timestamps are `--font-mono`. Absent entirely while sync is off. Clicking it opens SCR-11 (or SCR-09 Sync on error). Changes announce politely (live region, §7). States: synced / pending / offline / error · hover · focus-visible.
- **CMP-29 Devices list** (SCR-09 **Sync** section, FR-147) — one row per device: editable device name, last seen (`--font-mono`), a **this device** marker (text, not color), and **Remove** (confirms; states that the removed device keeps the copy it already has). Below the list the section holds the server endpoint (editable; same pattern as the LaTeX store endpoint), usage vs quota (`--font-mono`), **Show recovery phrase**, **Stop syncing on this device** (keeps local data) and **Delete synced data from server** (confirmation; wipes the profile for all devices; local copies kept). States: loading / empty (only this device) / populated / error (server unreachable) · row default / hover / focus-visible / editing-name · remove confirming / removing.
- **CMP-30 Link code** (SCR-11, FR-143) — a **display** and an **entry**. Display: the code in `--font-mono` at reading size (e.g. `maple-river-42`), a copy button, and a countdown to its 10-minute expiry; single use. Entry: one text field labeled "Link code" that is tolerant of case, spaces and dashes (`Maple River 42` = `maple-river-42`). States: display showing / expiring / expired / used · entry empty / typing / checking / wrong / expired / success · focus-visible · disabled while checking.

---

## 5. Interaction patterns (reusable)

Specified as **trigger → result**. Screens reference these instead of redefining them.

- **INT-01 Select → inspect.** Select an item in `side`/`main` → its properties/preview render in the right pane. (Book inspector, shape inspector, research viewer.)
- **INT-02 Collapse pane.** Click the `⟨`/`⟩` at a side pane's bottom corner → it collapses to a 56px `rail`; `main` re-centers. Persists per project. Reversible. (FR-021)
- **INT-03 Zen mode.** Toggle (⛶) → chrome hides, full-screen writing, current line emphasized, rest dimmed. Esc or ⤢ exits to the prior layout. (FR-014)
- **INT-04 Status cycle.** Click a status chip (CMP-09) → advances `todo → drafting → needs-edit → complete` (wraps), persists, and reflects everywhere the document appears (binder, inspector, all corkboard lenses). (FR-025, FR-074)
- **INT-05 Lens swap (shared model).** Switch corkboard view (⊞ grid / ✱ freeform / ☰ lanes) → the *same* card data re-renders in the new lens; no data divergence. (FR-070/074)
- **INT-06 Dock ⇄ float.** ⧉ → diagram pane pops to a floating, both-dims-resizable window; ⇥ → snaps back to docked. Content preserved; toolbar+inspector adapt to space. (FR-042/043)
- **INT-07 Tool-select → defaults → draw.** Pick a tool → shape inspector shows next-shape *defaults*; set them → click canvas → shape drawn with those defaults, auto-selected for refinement. Esc → plain canvas. Mirrors Excalidraw exactly. (FR-041)
- **INT-08 Filter.** Toggle folder/tag chips or type in search → project grid (or list) narrows; AND across folder+tags+search; clearing restores. (FR-002)
- **INT-09 Cross-screen jump.** Selecting a binder document opens it in the editor; selecting a snapshot row jumps to history; clicking a dashboard project opens its mode. One model, many views — never disconnected mockups (`ARCHITECTURE.md` data model). (FR-003/022/081)
- **INT-10 Layout switch.** Pick `▥ Print layout` on CMP-21 → the **same editor** restyles into the CMP-22 page column (real page width, real margins) and the measured break overlay appears; pick `▤ Continuous` → it restyles back to the reading measure. Nothing remounts: caret, selection, scroll position, undo history and any open NodeView survive the switch untouched, because it is one editor instance throughout (DR-012). **You can write in both** — the switch changes the page, never the ability to type, so there is no "Edit" affordance and Esc does *not* leave the layout (it belongs to the bubble and to zen, INT-03). The choice persists per project; Continuous is the default for new projects. **Zen (INT-03) composes with it:** entering zen from Print Layout keeps the page geometry — reflowing the column mid-thought would jar — and hides the break overlay and its caption as furniture; exiting restores them, layout preference untouched. Absent in typeset and diagram modes (same scoping as CMP-19). (FR-035)
- **INT-11 Preview export.** Press `⎙ Preview export` beside CMP-20 → `main` shows the read-only CMP-23 paged.js rendering (loading → ready) while the editor stays mounted behind it; press **Close** or **Esc** → straight back, caret and scroll intact. It is a **transient look**, not a mode: it never changes the persisted CMP-21 layout choice, and the answer it gives — exact page breaks — is precisely what the editable layout's approximate overlay cannot promise (DR-012). **The pair must be unmistakable:** each surface names the other and states its own fidelity, so a writer never has to remember which of two page-shaped views the PDF agrees with. Confusing them is the one failure mode this split introduces, and labelling is the whole of the mitigation. (FR-035, FR-101)
- **INT-12 Insert a table.** Press `⊞` with the caret outside a table, or run `/table` → CMP-24 opens → move across the grid (or use the arrow keys) and the choice redraws as a miniature of the table, header band included, while the mono label tracks its size → click or Enter inserts it at the caret, which lands in the first cell; Esc backs out with nothing inserted. (FR-036)
- **INT-13 Reshape a table in place.** Put the caret in a table → CMP-25 appears around it and `⊞` lights up (CMP-26). Click a column or row segment → it is selected and its menu opens; click a `+` strip → a row or column is appended; drag a column border → the column resizes under a visible handle. Select several cells → the bubble (CMP-12) offers Merge. Every one of these is also in CMP-26, so the keyboard reaches all of it. Move the caret out → the handles go. Hidden in zen (INT-03). (FR-037, FR-038)
- **INT-14 Link a device.** On the first device, press CMP-27 → SCR-11 *off* → **Turn on sync** → the recovery phrase appears once; confirm "I saved it" → the profile uploads with progress → a CMP-30 link code shows. On the second device, open papr → CMP-27 → **I have a code** → type the code → the profile downloads with progress and the device's own existing projects are merged in → done; both devices now show CMP-28. A wrong or expired code names itself and offers a retry. Esc closes the dialog at any step without losing progress already made. (FR-142, FR-143, FR-145, FR-147)
- **INT-15 Conflict copy.** The same item was edited on two machines → the losing content is kept as a copy beside the original with the `(conflict copy)` suffix: a book sibling document right after the original in the binder, a sibling `main (conflict copy).typ` / `.tex` in the same folder of the file tree (never the entry file), or a `Title (conflict copy)` note project in the same dashboard folder with the same tags. A copy's name is unique among its siblings: a second copy is `(conflict copy 2)`, then `(conflict copy 3)`, … (so `main (conflict copy 2).typ`). The copy's tooltip / inspector names the device it came from and when. If the original is open, a quiet one-time notice reads "Also edited on <device>. That version is saved as '<title> (conflict copy)'" with a button that opens the copy. The copy is an ordinary record: edit it, merge by hand, delete it when done. (FR-141, FR-146)

---

## 6. Screen specifications

Template per screen: **Intent · Entry · Layout · Components · States · Interactions · Data (read/write) · Satisfies (FRs) · Acceptance · A11y.**

### SCR-01 — Dashboard
- **Intent:** single entry point to every document type; make papr's breadth legible.
- **Entry:** app root `/`.
- **Layout:** `side` (folders + tags) · `main` (project grid) · top search. ⚙ → Settings.
- **Components:** CMP-02, CMP-07, CMP-11, CMP-05 (search), CMP-16 (+New), CMP-27 (Sync button, header).
- **States:** empty (no projects → friendly prompt), populated, filtered, search-no-results.
- **Interactions:** INT-08 (filter), INT-09 (open project), +New opens CMP-16; CMP-27 opens SCR-11 (INT-14).
- **Data:** read `projects`, `folders`; write none until create.
- **Satisfies:** FR-001, FR-002, FR-003, FR-004, FR-005.
- **Acceptance:** folders/tags/search narrow the grid (AND); clicking a project routes to its mode; +New creates and routes; empty state shows when zero projects.
- **A11y:** grid is keyboard-navigable; cards are buttons with accessible names; search is labeled.

### SCR-02 — +New chooser (overlay)
- **Intent:** choose a project type at the moment of creation.
- **Entry:** "+New" on SCR-01.
- **Layout:** modal overlay; options: **Plain note · Book · Typst · LaTeX · Diagram**.
- **Components:** CMP-16.
- **States:** option hover/selected (all five active).
- **Interactions:** select → create `projects` record (DR-010) → route to mode.
- **Data:** write `projects`.
- **Satisfies:** FR-001 (+ DR-009/010).
- **Acceptance:** all five types create+route (Typst and LaTeX both open the typeset mode with their engine); Esc/backdrop closes.
- **A11y:** focus trapped in modal; Esc closes; options reachable by keyboard.

### SCR-03 — Plain note ("the hybrid")
- **Intent:** serve both "all tools visible" and "nothing but my words."
- **Entry:** open a `note` project.
- **Layout:** ribbon `toolbar` (two rows) · `side` outline · centered page in `main`. No binder.
- **Components:** CMP-05 (ribbon), CMP-02 (outline), CMP-03, CMP-12 (selection bubble), CMP-06, CMP-21 (layout toggle + page setup), CMP-22 (page canvas — the editing surface in Print Layout), CMP-23 (exact export preview), CMP-24 (table size picker), CMP-25 (table handles), CMP-26 (table menu).
- **States:** editing-continuous, **editing-print-layout** (page column + approximate break overlay), zen (INT-03; composes with either layout), **exact preview** (transient, read-only: loading / confirm-long / ready / error), empty doc (placeholder, not gray bars).
- **Interactions:** INT-03 (zen), INT-10 (layout switch), INT-11 (preview export), INT-12 (insert a table), INT-13 (reshape a table), INT-09 (outline click → scroll), selection bubble on select.
- **Data:** read/write the single `documents` record (`content` PM-JSON), debounced save (FR-031) — **in either layout**; read/write `projects.metadata.pageSetup` (FR-035).
- **Satisfies:** FR-010, FR-011, FR-012, FR-013, FR-014, FR-030, FR-031, FR-033, FR-035, FR-036, FR-037, FR-038.
- **Acceptance:** ribbon controls reflect+apply; outline tracks headings live; bubble applies marks; zen toggles and Esc-exits; word count live; Print Layout shows a real-size page column **that can be written in** — typing, formatting and block insertion all work, edits autosave and survive reload — with numbered break indicators labelled approximate; body text is the same computed size in both layouts; Preview export renders the exact paged.js pages read-only and closes back to an untouched editor.
- **A11y:** ribbon buttons labeled + toggle-state exposed; zen reachable and reversible by keyboard; bubble operable without mouse.

### SCR-04 — Book workspace
- **Intent:** dial in exactly the scaffolding a task needs (outline / draft / revise).
- **Entry:** open a `book` project.
- **Layout:** `side` binder (tree) · `main` editor · `inspector` (synopsis/label/status/snapshots). Each side pane independently collapsible.
- **Components:** CMP-02+CMP-10 (binder tree), CMP-03, CMP-04, CMP-09 (status chip), CMP-15 (snapshots list), CMP-05, CMP-06, CMP-21 (layout toggle + page setup), CMP-22 (page canvas — the editing surface in Print Layout), CMP-23 (exact export preview), CMP-24 (table size picker), CMP-25 (table handles), CMP-26 (table menu).
- **States:** binder-open/collapsed, inspector-open/collapsed, both-collapsed (≈zen), active-doc selected, **print layout** (the active document written on a page column), **exact preview** (transient, read-only, ACTIVE document only — matching the ODT/RTF/DOCX export scope; whole-binder pagination is future work).
- **Interactions:** INT-02 (collapse), INT-01 (inspect active doc), INT-04 (status cycle), INT-09 (switch doc), INT-10 (layout switch), INT-11 (preview export), INT-12 (insert a table), INT-13 (reshape a table), binder drag-drop (FR-024).
- **Data:** read/write `documents` (tree, content, synopsis, label, status) — editing works in **either layout**; `snapshots` list; `projects.metadata.pageSetup` (FR-035).
- **Satisfies:** FR-020–025, FR-030–033, FR-035–038, plus block FRs via the editor.
- **Acceptance:** panes collapse independently and persist; switching docs flushes save and updates title/word-count/status — **from either layout**; status cycles + reflects in corkboard; drag-drop reorders/nests and persists; Print Layout writes to the active document on a real-size page column and the layout choice persists per project; Preview export paginates the active document only.
- **A11y:** tree has roving tabindex + arrow-key nav; drag-drop has a keyboard alternative; collapse controls labeled.

### SCR-05 — Typeset project (Typst & LaTeX)
- **Intent:** one project UX, two engines (DR-005/009); the active engine is the only intended difference. Writing/preview/errors are engine-agnostic.
- **Entry:** open a `typst` or `latex` project (or +New → Typst / LaTeX).
- **Layout:** `side` file tree · `main` source editor · split preview. Engine chips (CMP-13) in toolbar.
- **Components:** CMP-02 (file tree), CMP-03 (CodeMirror source + preview), CMP-13 (engine chips, both active), CMP-05, CMP-06.
- **States:** compiling (Typst: instant shimmer; LaTeX: "Compiling… pass n"), compiled, error (readable, package-named where relevant), **first-LaTeX-use download** ("Downloading LaTeX core — one time"; ~123 MB uncompressed, served compressed — this progress UX is **mandatory, not polish**), **fetching long-tail package** ("Fetching `tikz`… needs network"), **offline-missing-package** (named error + "retry when online").
- **Interactions:** edit → debounced compile (Typst ~300 ms; LaTeX ~800–1000 ms or compile-on-pause, multi-pass) via the active engine behind `CompilerEngine` (FR-051/055); file-tree ops; engine chip swap (Typst ⇄ LaTeX, both active; FR-054).
- **Engine note (spike-verified):** papr's default LaTeX template includes `\usepackage{lmodern}` + `\usepackage[T1]{fontenc}` — wasm has no `mktexpk`, so pdfTeX's default bitmap-font fallback fails without them; XeTeX is unaffected.
- **Data:** read/write `documents` of type `typeset-file` (UTF-8 source; `engine` ∈ typst|latex); virtual FS in the Worker; LaTeX packages via the OPFS `texCache` (read-only here, populated by the resolver; DR-011).
- **Satisfies:** FR-050, FR-051, FR-052, FR-053, FR-054, FR-055, FR-056, FR-057, FR-058.
- **Acceptance:** valid edits update preview ≤ debounce+compile; errors surface without crashing preview; multi-file includes resolve; PDF export has selectable text; **both engine chips are active and switch the engine**; a core-only LaTeX doc compiles offline; an uncached long-tail package shows the fetching/needs-network state online and a named diagnostic offline.
- **A11y:** editor is a labeled text region; compile + package errors announced via a live region; chips are a labeled radiogroup; the one-time download and per-package fetch states are announced politely, not silently.

### SCR-06 — Diagram (standalone + embedded) — *most complex*
- **Intent:** diagramming is secondary to writing — chrome around the document, never a context switch. Re-skin Excalidraw 1:1; don't rebuild (DR-004).
- **Entry:** `diagram` project (standalone) **or** Insert → diagram inside a doc (embedded).
- **Layout (standalone):** full canvas in `main`; CMP-14 shape inspector docks contextually. **Layout (embedded):** draw-alongside pane beside the document; ⧉ pops to CMP-18 floating window; ⇥ docks.
- **Components:** CMP-03 (canvas), CMP-14 (shape inspector), CMP-18 (floating window), CMP-05 (Excalidraw toolbar).
- **States:** plain canvas, tool-selected (defaults shown), shape-selected, docked, floating, resizing.
- **Interactions:** INT-07 (tool→defaults→draw; Esc→plain), INT-06 (dock⇄float), insert → `excalidrawEmbed` node (FR-044).
- **Data:** scene → OPFS via `diagram-repo`; `diagrams` record (`sceneRef`+`thumbnail`); embed node references id.
- **Satisfies:** FR-040–045.
- **Acceptance:** inspector appears on both shape-select and tool-select; Esc returns to plain canvas; dock⇄float preserves content; embed renders inline SVG thumbnail + double-click edits; scene reloads faithfully.
- **A11y:** inherits Excalidraw's a11y; papr chrome (dock/float, insert) is keyboard-operable and labeled.

### SCR-07 — Research split
- **Intent:** research open beside writing, editor never moves.
- **Entry:** select a source in the Research folder of a book binder.
- **Layout:** `side` binder (Research folder) · `main` editor (fixed) · right viewer pane.
- **Components:** CMP-02 (binder), CMP-17 (PDF viewer), CMP-03.
- **States:** viewer loading/loaded/empty; per source kind (PDF thumbnails+highlight / web reader / image preview).
- **Interactions:** INT-01 (select source → dock viewer); import source → OPFS.
- **Data:** read/write `assets` (kind, blobRef→OPFS).
- **Satisfies:** FR-090, FR-091, FR-092.
- **Acceptance:** selecting a source docks the correct viewer; the editor pane does not move; re-opened sources render without re-import.
- **A11y:** viewer controls labeled; PDF thumbnails keyboard-navigable.

### SCR-08 — Snapshots
- **Intent:** two mental models — compare-two vs scrub-history — over the same versions.
- **Entry:** inspector (book) → Snapshots; or take-snapshot action.
- **Layout:** `inspector` list + a `▤ diff / ⇄ timeline` switcher (CMP-13) in `main`/inspector.
- **Components:** CMP-13 (switcher), CMP-15 (version cards), diff view, timeline filmstrip.
- **States:** diff (side-by-side added/removed), timeline (filmstrip), version-selected.
- **Interactions:** take snapshot (FR-080); select version + compare → diff preloaded (FR-081); revert + auto-safety-snapshot (FR-082).
- **Data:** read/write `snapshots`; revert writes `documents.content`.
- **Satisfies:** FR-080, FR-081, FR-082.
- **Acceptance:** snapshot captures full content; switcher toggles views; compare preloads diff; revert restores content and creates a labeled pre-revert snapshot.
- **A11y:** diff regions labeled (added/removed); timeline is keyboard-scrubbable.

### SCR-09 — Settings
- **Intent:** discoverable (nav), fast (search), consequential (preview-on-change).
- **Entry:** ⚙ from anywhere.
- **Layout:** `side` nav · `main` form spine · global search · live preview appearing **only on change**.
- **Components:** CMP-02 (nav), form controls, search, live-preview sample.
- **Sections:** Appearance · Typesetting · Keybindings · Storage · Local-first · **Sync** (CMP-29: devices, server endpoint, usage vs quota, show recovery phrase, stop syncing on this device, delete synced data from server; FR-147) · **Export** (author name — the `dc:creator` written into EPUB exports; blank omits it; FR-102). **Page setup is deliberately NOT here** — it is per-project (CMP-21, FR-035); SCR-09 owns app-wide preferences only, and a project-scoped value in this screen would misrepresent what it changes.
- **States:** section-selected, search-results, preview-visible (only after a change), dirty/saved.
- **Interactions:** search across all sections; change theme/accent/font-size/line-height/width → live sample updates.
- **Data:** read/write `settings`; read/write `syncState` (Sync section).
- **Satisfies:** FR-120, FR-121, FR-122, FR-102 (author), FR-147 (Sync).
- **Acceptance:** search finds settings across sections; preview appears only after a change and reflects it; theme/typography persist across reload; vim toggle persists; the author name persists and reaches EPUB metadata; the Sync section lists this device and others, and Stop syncing keeps local data.
- **A11y:** form controls labeled + grouped; search labeled; preview changes announced politely.

### SCR-10 — Corkboard
- **Intent:** three genuine lenses (order / relationships / progress) over one shared deck — not three mockups.
- **Entry:** book workspace → corkboard mode toggle.
- **Layout:** `main` grid; `⊞ grid / ✱ freeform / ☰ lanes` switcher (CMP-13).
- **Components:** CMP-08 (cards), CMP-13 (lens switcher), CMP-09 (status chip), connectors (freeform), lanes.
- **States:** per-lens layouts; card dragging; drop-target; status per card.
- **Interactions:** INT-05 (lens swap, shared model), INT-04 (status), drag in freeform (connectors follow), `‹ ›` in lanes (FR-073).
- **Data:** read/write `documents` (order, status, freeform position in `metadata`).
- **Satisfies:** FR-070, FR-071, FR-072, FR-073, FR-074.
- **Acceptance:** all three lenses render the same cards; add in grid → present in all; status change in lanes → grid+freeform agree without reload; freeform positions persist.
- **A11y:** cards are focusable with accessible names; lane moves and status cycle have keyboard equivalents.

### SCR-11 — Sync dialog
- **Intent:** turn on sync, link another device, or recover a profile, honestly: say what the server can and cannot see, and what losing the phrase means.
- **Entry:** CMP-27 on SCR-01; CMP-28 in the status bar; Settings → Sync (SCR-09).
- **Layout:** modal overlay, single column, one step at a time with a step title and a primary action; the recovery phrase and link code render in `--font-mono`.
- **Components:** CMP-30 (link code display + entry), CMP-27 (entry), progress bar, form controls.
- **States:** off (*Turn on sync* · *I have a code*) · recovery phrase (show, copy, "I saved it" confirmation required) · uploading / downloading (byte and item progress) · link code shown (code, countdown, single use) · code entry · recovery-phrase entry · done · named errors: offline, server unreachable, quota full ("changes stay on this device"), server full ("The sync server is full right now. Your work is safe on this device."), server closed to new profiles, away too long, profile deleted elsewhere, device removed, code wrong or expired.
- **Interactions:** INT-14 (link a device); recovery-phrase entry restores the profile on a new machine; Esc closes.
- **Data:** read/write `syncState`; read `projects` for progress counts; nothing else directly (all replication goes through `lib/sync/` and `persistence/sync/`).
- **Satisfies:** FR-142, FR-143, FR-145, FR-147.
- **Acceptance:** the phrase cannot be dismissed without confirming it was saved, and the dialog says plainly that losing every device and the phrase makes the synced copy unrecoverable; a link code works once, within 10 minutes; a wrong code burns it and names the error; progress is visible during first upload and download; every error state is named and offers a next step; the dialog states "The server can see how much you store and when, not what."
- **A11y:** modal traps focus and closes on Esc; steps and errors announce politely; the code field is labeled; progress exposes `role="progressbar"` with values; nothing is signaled by color alone.

---

## 7. Accessibility baseline (NFR-04)

Applies to every screen/component:
- **Keyboard:** all interactive elements reachable and operable; logical tab order; tree uses roving tabindex + arrow keys; modals trap focus and close on Esc; drag-drop has a keyboard alternative.
- **Focus:** visible focus ring using `--accent` (2px); never remove outlines without a replacement. (Changed from `--accent-soft` in the Phase 9 a11y pass: `--accent-soft` scores only 1.38:1 / 2.16:1 against the page in light/dark and fails WCAG 1.4.11's 3:1 for focus indicators; `--accent` scores 4.85:1 / 6.35:1.)
- **Contrast:** text meets WCAG AA against its background token; status colors are not the *only* signal (pair with text/label).
- **Semantics:** buttons are buttons, headings are headings; icon-only controls have `aria-label`; toggle controls expose pressed/selected state.
- **Live regions:** compile errors (SCR-05), durability changes, and async results announce politely.
- **Motion:** honour `prefers-reduced-motion`.

---

## 8. Change log & rationale

| # | Change | Rationale |
|---|---|---|
| 4.1 | Kit + shell + 9 screens × 4 variations | Establish IA, explore broadly |
| 4.2 | Font → Comfortaa app-wide | User request; mono kept for code/data |
| 4.3 | App icon wired in | Stacked-square "p", transparent knockout |
| 4.4 | First standalone export | Single offline file + thumbnail splash |
| 4.5 | v2 restructure (forked) | Dashboard→A · Typst→B · Settings→A+search+conditional preview · Snapshots→A&B switcher · Research→C+PDF viewer; added interactivity |
| 4.6 | Plain note hybrid + Book collapsible 3-pane | The intended "ultimate" forms |
| 4.7 | Diagram reworked | Chooser, LaTeX engine, contextual inspector, dock⇄float embed |
| 4.8 | Diagram tool-mode | Inspector opens on tool-select (defaults) → click-to-draw |
| 4.9 | Corkboard finalized | Three lenses over one shared model |
| **5.0** | **SDD pass** | Added durable/skin split (§1), canonical tokens (§2), component states (§4), interaction patterns (§5), per-screen specs with FR traceability + acceptance + a11y (§6–7). Reconciled with `ARCHITECTURE.md` DR-010 (project types→modes) |
| **5.1** | **Dual typesetting engines finalized** | DR-009 decided: ship **both Typst and LaTeX** in v1, user-selectable. SCR-05 generalized to a two-engine typeset mode with first-use download / fetching-package / offline-missing states; LaTeX chip now active (CMP-13); +New chooser enables LaTeX (CMP-16, SCR-02). Aligns with new DR-005/DR-011 and FR-054–058 |
| **5.2** | **Phase 0 findings applied (spec v5, 2026-07-05)** | LaTeX engine finalized: `texlyre-busytex` (BusyTeX family, TeX Live 2026; SwiftLaTeX is dead). SCR-05 first-use download cites ~123 MB uncompressed and makes the progress UX mandatory; LaTeX debounce ~800–1000 ms from spike timings (Typst stays ~300 ms); default LaTeX template ships `lmodern` + `[T1]{fontenc}`. Typst fonts self-hosted (FR-050). DR-008 decided (Path A — defer). papr licensed AGPL-3.0-or-later. Aligned with `ARCHITECTURE.md` v5 |
| **5.3** | **Provisional dark palette recorded (§2, 2026-07-10)** | Documented the `[data-theme='dark']` token values actually implemented in `src/app.css` during Phase 1, explicitly marked provisional — the visual-design pass (§10) still owns the production dark palette. No behaviour change; records what shipped so the spec and code don't drift |
| **5.4** | **Interchange export formats (2026-07-27)** | FR-102 adds ODT, RTF and EPUB to the export menu for note + book. Documented the menu as CMP-20 (it existed in code but had no component spec) with its per-mode format lists; added an **Export** section to SCR-09 holding the author name used as EPUB `dc:creator`. The richer export dialog is deliberately deferred — the menu stays a flat list |
| **5.5** | **Print Layout view (2026-07-31)** | FR-035 adds a read-only paginated view of a rich-text document driven by the same paged.js pipeline as PDF export. New CMP-21 (layout toggle + per-project page setup) and CMP-22 (page canvas, incl. its loading / long-document / read-only states), INT-10 (layout switch, mutually exclusive with zen), added to SCR-03 and SCR-04. Page setup stays out of SCR-09 on purpose — it belongs to the artifact, not the app |
| **5.6** | **Print Layout becomes an editable layout mode (2026-08-01)** | FR-035 revised per **DR-012**: Print Layout is a *layout preference you write in*, not a preview. CMP-22 is now the **editing** surface — one live editor styled as a real-size page column, with a measured, explicitly **approximate** break overlay (paged.js-exact breaks are not promised, and the UI says so). The read-only badge and Edit button are gone. The paged.js rendering survives as new **CMP-23** ("Exact export preview"), opened by the new **INT-11 Preview export** action beside CMP-20. INT-10 rewritten: nothing remounts on switch, and zen now **composes** with Print Layout (keeps the page, hides the break furniture) rather than being mutually exclusive. Also fixes the type-scale defect — every document surface resolves size/line-height/family from the same tokens, so the same text cannot render at two sizes |
| **5.7** | **Fidelity labelling for the two page surfaces (2026-08-02)** | Both CMP-22 and CMP-23 show numbered pages, so only their labels separate *approximate* from *exact* — made an explicit requirement rather than a nicety. CMP-22's caption now **sticks** while writing (one that scrolls away stops being true by page four) and every break mark reads **`≈ Page n`**, since a bare page number is a claim these marks cannot back; CMP-23's caption adds **"matches your exported PDF"**; CMP-21's print segment carries the same `≈`, and the two tooltips are written as a contrasting pair. Each surface names the other, so the route to the real answer is always on screen |
| **5.8** | **Tables become a real feature (2026-11-16)** | FR-030's one-word "table" was a fixed 3 × 3 insert with no way to reshape it, and its resize handle and cell selection were invisible. New FR-036–038: a size picker (CMP-24, INT-12) that draws the choice as a miniature of the table, header band included; on-table handles (CMP-25) backed by a complete ribbon table menu (CMP-26, INT-13) for rows, columns, header toggles and delete; merge and split, carried through every export format. CMP-12 gains a cell-selection variant. Handles were chosen over a right-click menu because the browser's context menu carries spelling suggestions, and over a ribbon-only menu because they put the controls where the rows and columns are. |
| **5.9** | **Cross-device sync (2026-11-26)** | DR-013 / FR-140–147: one profile across a user's desktops, encrypted, off until a device is linked. New CMP-27 (Sync button on SCR-01), CMP-28 (status-bar sync state), CMP-29 (devices list, SCR-09 **Sync** section), CMP-30 (link code), INT-14 (link a device), INT-15 (conflict copy) and SCR-11 (Sync dialog). Conflict copies sit beside the original in every project type rather than in snapshots, because only book mode has a snapshots panel. FR-113 loosened from "no cloud UI" to "no accounts or sign-in; device sync is the only remote affordance, off by default" |
| **5.10** | **Sync S1 as built (2026-11-27)** | INT-15: conflict copies are numbered when a sibling already holds the name (`(conflict copy 2)`, …). Recorded with the S1 change-tracking + merge cluster (FR-140/141). |

---

## 9. Principles to carry into development

1. **One visual grammar across every document type** — the four pane types + select→inspect (NFR-05).
2. **Writing is primary; everything else is chrome** — diagrams/research/planning dock beside or collapse away (INT-02/06).
3. **Local-first & private** — surface "saved locally ✓"; no account or sign-in UI, ever; device sync (DR-013) is off until the user links a device and is the only remote affordance; local single-user use never requires a server (FR-113, NFR-07).
4. **Reuse upstream where embedded** — Excalidraw re-skin, don't rebuild (DR-004).
5. **Restraint** — one accent, no gradients, no decorative stats/icons, no filler. Every element earns its place.
6. **Toggleable density** — the same screen flexes full-chrome ⇄ zen via collapse/zen, not separate modes.

---

## 10. Open / next steps

- **Visual-design pass:** finalize production palette beyond the paper defaults, the type scale (`--fs-*`), spacing, elevation (`--shadow-*`), and component visual states — replacing the wireframe skin while preserving §1 durable structure.
- **Push one screen to hi-fi** (SCR-04 book workspace is the richest test) to validate the token system end-to-end.
- **Specify the LaTeX engine states visually** in the hi-fi pass — the first-use download, fetching-package, and offline-missing states in SCR-05 need real visual treatment (DR-009/DR-011).

*This document specifies look & behaviour. Behaviour contracts (FRs) and data live in `ARCHITECTURE.md`; agent rules in `CLAUDE.md`. Change a screen/component/pattern here and cite affected FRs.*
