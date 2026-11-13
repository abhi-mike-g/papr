# Third-party licenses

papr is licensed AGPL-3.0-or-later (see [LICENSE](LICENSE)). It builds on the following
third-party components. This file tracks the license of every dependency papr **bundles or
redistributes**; update it whenever such a dependency is added.

## Bundled today

| Dependency | License | Role |
| --- | --- | --- |
| [Svelte](https://svelte.dev) / [SvelteKit](https://svelte.dev/docs/kit) | MIT | UI framework / app shell |
| [Dexie.js](https://dexie.org) | Apache-2.0 | IndexedDB wrapper (persistence layer) |
| [svelte-splitpanes](https://github.com/orefalo/svelte-splitpanes) | MIT | Resizable workspace panes |
| [Tailwind CSS](https://tailwindcss.com) | MIT | Layout/spacing utility CSS |
| [Comfortaa](https://fonts.google.com/specimen/Comfortaa) (via @fontsource) | OFL-1.1 (font); fontsource packaging MIT | Default UI/document typeface (self-hosted, no CDN) — one of the font catalog below |
| [TipTap v3](https://tiptap.dev) / [ProseMirror](https://prosemirror.net) | MIT | Rich-text editor engine (DR-002) |
| [CodeMirror 6](https://codemirror.net) (+ @replit/codemirror-vim, codemirror-lang-typst) | MIT | Code blocks (FR-061); typeset source editor later |
| [MathLive](https://cortexjs.io/mathlive/) + [KaTeX](https://katex.org) | MIT | Math input/rendering (DR-006, FR-060); fonts self-hosted |
| [@excalidraw/excalidraw](https://excalidraw.com) | MIT | Diagram canvas (DR-004); lazy-loaded; fonts self-hosted from the package (no CDN) |
| [React](https://react.dev) / [ReactDOM](https://react.dev) | MIT | Runtime for the lazy Excalidraw island ONLY — never in the main bundle (DR-001) |
| [svelte-dnd-action](https://github.com/isaacHagoel/svelte-dnd-action) | MIT | Binder drag-drop reorder |

## Font catalog (FR-034 / FR-121)

The font-selection catalog (`src/lib/fonts/catalog.ts`) offers the families below.
**System** fonts are referenced only (never bundled, zero bytes). Every **bundled**
family is self-hosted via `@fontsource` / `@fontsource-variable` (packaging MIT) —
**never a CDN** — and is licensed **SIL Open Font License 1.1 (OFL-1.1)**. All listed
families were verified available under OFL-1.1 on the npm registry; **none were dropped**.
Variable fonts are used where available to minimise weight count.

- **System (referenced):** System UI, Arial, Helvetica, Times New Roman, Georgia, Courier New, Verdana, Trebuchet MS, Garamond.
- **Sans (OFL-1.1):** Inter, Roboto, Open Sans, Lato, Montserrat, Source Sans 3, Nunito, Raleway, Work Sans, Poppins, Rubik, DM Sans, Karla, Public Sans, Fira Sans, PT Sans, Noto Sans.
- **Serif (OFL-1.1):** Merriweather, Lora, PT Serif, Source Serif 4, Playfair Display, Libre Baskerville, Crimson Pro, EB Garamond, Bitter, Cormorant Garamond, Spectral, Noto Serif.
- **Mono (OFL-1.1):** JetBrains Mono, Fira Code, Source Code Pro, IBM Plex Mono, Inconsolata, Space Mono, Roboto Mono.
- **Display / handwriting (OFL-1.1):** Comfortaa, Oswald, Bebas Neue, Pacifico, Caveat, Dancing Script, Lobster, Archivo Black.

## Planned (added in later phases; listed for the record — DR decisions already made)

| Dependency | License | Role |
| --- | --- | --- |
| [texlyre-busytex](https://github.com/TeXlyre/texlyre-busytex) | **AGPL-3.0-or-later** | In-browser LaTeX engine (TeX Live 2026) — used as-is; AGPL + AGPL compatible (DR-011) |
| [typst.ts](https://github.com/Myriad-Dreamin/typst.ts) (@myriaddreamin/typst.ts) | Apache-2.0 | In-browser Typst compiler/renderer (DR-005) |
| [pdf.js](https://mozilla.github.io/pdf.js/) (pdfjs-dist) | Apache-2.0 | PDF viewing (research pane) |
| [paged.js](https://pagedjs.org) | MIT | Rich-text PDF export (DR-007) |
| [docx](https://github.com/dolanmiu/docx), [jszip](https://stuk.github.io/jszip/) | MIT | DOCX / ZIP export |
| TeX Live packages (papr package store) | Free licenses per package (LPPL et al.) | LaTeX package distribution (DR-011); TeX packages are freely redistributable |
| Yjs / y-prosemirror / y-indexeddb | MIT | Post-MVP collaboration (DR-008, deferred) |
