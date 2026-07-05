# Phase 0 spike report

> **Status:** all four spikes complete, verified headless (Playwright driver in `spike/tools/`). 2026-07-02.
> **Keep this file; discard everything else in `spike/`.** The code is throwaway by design (CLAUDE.md "Phase 0 spikes are throwaway").
>
> Verification pattern: each spike page writes a `window.__RESULTS__` object; `tools/run-page.ts <url>` (Playwright) waits for it and prints it. Spike A has its own driver (`tools/run-a.ts`). All numbers below are from those runs on this machine (localhost asset serving — network-dependent numbers are flagged).
>
> Machine quirk worth remembering: this shell exports `LD_LIBRARY_PATH` pointing into Zed's flatpak; it breaks Playwright's Chromium (`libatspi` symbol error). Run drivers with `env -u LD_LIBRARY_PATH bun run …`.

---

## Spike A — SvelteKit 2 + Svelte 5, adapter-static ✅

**Setup.** `sv create` (template minimal, TS, bun) + `@sveltejs/adapter-static`. SvelteKit 2.63, Svelte 5.56, Vite 8. Routes: `/` and `/project/[id]` (mimicking papr's dashboard → workspace dispatch).

**What worked.**
- Static build with `adapter: adapter({ fallback: 'index.html' })` and a root `+layout.ts` with `ssr = false; prerender = false` — a pure client-only SPA, exactly papr's target (no SSR, DR-001).
- Verified in the production build: runes reactivity (`$state`/`$derived` counter), client-side navigation to the dynamic route, and a **hard deep link** to `/project/t-thesis` returning 200 via the `index.html` fallback.
- Runes forced on for project code via `compilerOptions.runes` (with a `node_modules` exemption so libraries still work).

**What was painful.** Nothing significant. One structural surprise: the current `sv` template has **no `svelte.config.js`** — the adapter and compiler options live inside the `sveltekit()` plugin call in `vite.config.ts`.

**Surprises / notes for Phase 1.**
- Dynamic routes + adapter-static means **fallback mode**: the final host must rewrite unknown paths to `index.html` (`vite preview` does; a dumb static file server does not). Remember this for deploy docs.
- `bun x sv create` scaffolds cleanly under bun; no npm needed anywhere.

---

## Spike B — Typst `.typ` → SVG in a Web Worker (typst.ts) ✅

**Setup.** `@myriaddreamin/typst.ts` **0.7.0** (+ web-compiler + renderer wasm) inside a module Web Worker, Vite bundling the wasm via `?url`. Test doc: page setup, inline + display math, a `#include "/chapter.typ"` across the worker's virtual FS, `#lorem` filler, a table.

**What worked.**
- Compiles entirely in the worker; main thread only posts source strings — NFR-02 shape confirmed.
- Multi-file `#include` via `$typst.addSource()` resolves (FR-052 shape).
- SVG preview and native PDF export both work; PDF starts `%PDF-1.7` (33 KB for the test doc).

**Timings (localhost, headless Chromium).**

| measurement | value |
|---|---|
| cold init (wasm fetch+instantiate + font preload + trivial compile) | **~4.3 s** |
| first real compile (multi-file + math + table) | **96 ms** |
| warm recompile (12 keystroke-like edits) | **median 15 ms** (7–20 ms) |
| native PDF export | **45 ms** |

**What was painful.** Wiring `getModule` init options so the compiler/renderer wasm come from the bundle instead of a CDN default.

**Surprises.**
- **Fonts come from a CDN at init** (~3.7 MB of NewCM/Libertinus `.otf`), and that dominates the 4.3 s cold init. Out of the box, typst.ts is *not* fully local. For papr's local-first promise ("Typst is unaffected and fully local", DR-011) production must self-host/bundle fonts (OPFS per the spec's "Typst font assets") and feed them to the compiler. This is a **spec follow-up**, not a blocker.
- Compiler wasm is ~28 MB on disk (renderer ~1 MB) — lazy-loading it (NFR-01) matters as much as the LaTeX engine.
- Warm compiles are so fast (~15 ms) that **DR-005's ~300 ms debounce is generous** — could tighten to ~200 ms later; keep 300 ms for v1.

---

## Spike C — LaTeX `.tex` → PDF in-browser + stub `/papr-tex/` resolver ✅ (with flags)

**Setup change vs. plan — SwiftLaTeX is effectively dead (2026).** There is no `swiftlatex` npm package, and both `texlive.swiftlatex.com` and `texlive2.swiftlatex.com` fail DNS. The maintained successor is **`texlyre-busytex` 1.1.1** (TeXlyre's BusyTeX fork, TeX Live **2026**, pdfTeX/XeTeX/LuaHBTeX + bibtex8 in one wasm) — from the same TeXlyre project DR-009 already cites. The spike used it; assets (`busytex.wasm` 32.5 MB + `texlive-basic` data 90.8 MB) served locally from `public/core/busytex/`.

**The DR-011 seam exists and was proven end-to-end.** On a kpathsea miss the engine issues a **synchronous XHR** to `GET {endpoint}/{kpseFormatCode}/{filename}` (`remoteEndpoint` compile option → `TEXLIVE_REMOTE_ENDPOINT`). A stub **Service Worker** at `/papr-tex/` intercepted those XHRs — *including from inside the engine's own dedicated worker* — and ran the tiered resolution. Demonstrated sequence, all headless-verified:

1. **Core-only doc compiles with no resolver traffic** (article + lmodern + amsmath + geometry + a multi-file `\input`).
2. **Uncached package** (`paprspike.sty`, deliberately absent from core): kpathsea miss → SW fetches from the "remote" store tier → **write-through cache** → compile succeeds (374 ms including the fetch).
3. **Fresh engine instance**: same package now resolves as `HIT cache` — the fetched-once-then-offline behaviour of FR-058.
4. **Truly missing package**: named, readable diagnostic — `! LaTeX Error: File 'nosuchpaprpackage.sty' not found.` + Emergency stop; no crash.

**Timings (localhost, headless Chromium).**

| measurement | value |
|---|---|
| engine init (32.5 MB wasm + 90.8 MB texlive-basic, local) | **~1.4 s** (network first-use will be tens of seconds — this is the "one-time download, show progress" moment) |
| pdfLaTeX, core doc, single pass, warm | **~440–570 ms** |
| XeLaTeX, same doc, `rerun` (multi-pass) | **~1.3 s** |
| compile incl. one package fetch via `/papr-tex/` | **374 ms** |

**What was painful / traps found.**
- **pdfTeX PK-font trap:** the default CM font setup wants `mktexpk`, and `fork()` doesn't exist in wasm → `Font tcrm1000 at 600 not found`. Fix: `\usepackage{lmodern}` + `[T1]{fontenc}` (Type1 fonts, all in texlive-basic). XeTeX is unaffected. papr's default LaTeX template should include this.
- **Never trust a 200 from the resolver's backing store:** Vite's SPA fallback returned `index.html` for missing store files, and the engine happily wrote HTML into `main.aux`/`paprspike.sty`, producing a baffling `Missing \begin{document}`. The real resolver must validate responses (content-type/magic), not just `response.ok`.
- kpathsea consults the remote for **more than packages** — it probed `main.aux` (the project's own not-yet-existing aux) and `cmr10.vf`. The resolver must 404 junk fast; the engine keeps a persistent miss list so repeat lookups don't re-fetch.

**Surprises.**
- `texlyre-busytex` already implements the exact remote protocol DR-011 assumed of SwiftLaTeX (`setTexliveEndpoint` equivalent via `remoteEndpoint`), plus `writeTexliveRemoteFiles`/miss registration APIs. Per its docs, with an endpoint set, pdfTeX/XeTeX can run everything in texlive-recommended/extra off texlive-basic only — precisely the hybrid model.
- Its "bundled core" is a monolithic emscripten `.data` preload cached in **IndexedDB** (`EM_PRELOAD_CACHE`), not per-file OPFS — this diverges from the spec's `texCache`-blobs-in-OPFS rule and needs a DR note (accept the engine-internal cache for the core bundle, keep OPFS for the fetch-cache tier, or repackage).
- **License: AGPL-3.0-or-later** (the TeXlyre fork; upstream BusyTeX is MIT). DR-011's "verify the engine WASM license" caveat is confirmed as the real issue — see the flag below.

**DR-009 launch-risk flag — explicit answer: on track technically; one legal gate. Do NOT invoke the disabled-chip fallback yet.**
Everything FR-055–058 needs was demonstrated working today: in-browser compile, multi-pass, native PDF, per-file remote resolution behind a `/papr-tex/` Service Worker, write-through caching, offline named diagnostics, sane timings. Two conditions to clear during Phase 6 planning, neither a redesign:
1. **License (the real gate).** `texlyre-busytex` is AGPL-3.0-or-later; bundling it constrains papr's own licensing. Options: (a) papr is AGPL-compatible → use it as-is; (b) rebuild from MIT upstream `busytex` and re-implement the remote-kpathsea hook (the TeXlyre delta); (c) keep the engine strictly as unmodified worker-loaded assets and take legal advice on the boundary. **If this isn't resolved by the start of Phase 6, invoke the DR-009 fallback** (disabled chip) rather than slipping the launch.
2. **papr must host its own package store.** No public SwiftLaTeX-style TeX Live-on-demand server exists to default to. `scripts/build-tex-core.ts` grows a second job: produce the long-tail static store (files addressable as `{kpseFormat}/{filename}`) as well as the core pack. TeXlyre's build repo (`texlyre-busytex-build`) is a working reference.
Also budget UX for the **~123 MB uncompressed first-use download** (wasm + core) — bigger than the spec's tone implies; it's one-time and cached, but the progress affordance (SCR-05 "Downloading LaTeX core") is mandatory, not polish.

---

## Spike D — Yjs-backed TipTap (DR-008) ✅

**Setup.** TipTap **3.27.1** (`@tiptap/core`, StarterKit) + `@tiptap/extension-collaboration` + yjs **13.6.31** + y-indexeddb 9.0.12. Two editors simulating two clients, each with its **own `Y.Doc`**, updates relayed like a provider would; y-indexeddb persisting client A.

**What worked — the ergonomics are genuinely good.**
- Ceremony is tiny: `StarterKit.configure({ undoRedo: false })` + `Collaboration.configure({ document: ydoc })`. That's the whole editor delta.
- Bidirectional sync across the two docs: immediate, no conflicts.
- **Scoped undo works:** A's undo removed A's insert and left B's edit intact (Y.UndoManager tracks only local-origin transactions).
- **`getJSON()` still yields ProseMirror JSON** from a Y-backed editor — so papr's snapshot model (full content copies, FR-080) and every export path survive unchanged under either DR-008 path.
- Reload simulation: destroyed everything, loaded the IndexedDB store into a fresh `Y.Doc` — full content back in ~2 ms.
- Encoding overhead is negligible at rest: 2,487 B of PM JSON ↔ 2,618 B as a Yjs update (~5%) on a text-heavy doc.

**What was painful / traps found.**
- **The one-Y.Doc-two-editors trap:** binding two editors to the *same* `Y.Doc` (the obvious first attempt) breaks undo scoping — both editors share the y-prosemirror sync origin, so A's UndoManager captured B's edits and one undo **wiped the whole document**. Correct simulation (and correct future architecture) is one `Y.Doc` per client + provider relay.
- Collaboration *replaces* PM history; forgetting `undoRedo: false` means two histories fighting. Any future adoption must sweep every editor instantiation.

**Cost.** Spike bundle (TipTap + PM + Yjs stack) = 161 KB gz total; the Yjs share is ~80–90 KB gz (yjs alone 63 KB gz). It would ride in the *core editor* path, not a lazy chunk.

**DR-008 recommendation — explicit answer: DEFER (Path A).** Keep plain ProseMirror JSON as the MVP document model. Reasons:
1. **The spec's data contract is PM JSON** (`documents.content`, ARCHITECTURE.md §5; TipTap Migrations API for schema evolution; snapshot diffs over content copies). Path B makes the Y.Doc update log the source of truth, demoting `content` to a derived artifact — a DR-level data-model change rippling through `document-repo`, FR-031, FR-080–082 and their tests, for zero MVP user benefit (single-user, no provider).
2. **The spike shows deferral is cheap, which was the whole question.** The editor-side retrofit is one extension swap; y-prosemirror ships `prosemirrorJSONToYDoc`/`yDocToProsemirrorJSON`, so migrating stored PM JSON into Y.Docs later is a mechanical one-time transform through the repository layer. "Sync is add-a-provider" holds *later* without paying Yjs's costs *now*.
3. Adopting now adds ~85 KB gz to the lean shell, replaces PM history app-wide, and adds the undo-origin subtleties above to every feature built on the editor.

**Guardrails to keep Path B cheap** (Phase 1+ rules, no code now): all content reads/writes stay behind `document-repo` (already law); don't build features against PM `history` plugin internals beyond standard undo/redo commands; keep document identity = one `documents` row = one future `Y.Doc` boundary.

---

## Compile timings → DR-005 debounce values

| engine | cold start | warm compile | recommendation |
|---|---|---|---|
| Typst (typst.ts 0.7.0) | ~4.3 s (dominated by CDN fonts — self-host to shrink) | **~15 ms** median; 96 ms first | keep **~300 ms** debounce (could drop to ~200 ms later); instant-shimmer UX is right |
| LaTeX (texlyre-busytex, TL2026) | ~1.4 s local (+ one-time ~123 MB download first use) | **~450 ms** pdfTeX single pass; **~1.3 s** XeTeX multi-pass | **~800–1000 ms** debounce, or compile-on-pause; the distinct "Compiling… pass n" affordance is justified — with `rerun` this is seconds, never shimmer-fast |

---

## Spec follow-ups for the user to approve (would be edits to ARCHITECTURE.md/CLAUDE.md, not made yet)

1. **DR-005/009/011:** replace "SwiftLaTeX" as the named engine with BusyTeX-family (`texlyre-busytex` or MIT upstream rebuild); `setTexliveEndpoint('/papr-tex/')` becomes the `remoteEndpoint` compile option (same seam, verified).
2. **DR-011:** record the AGPL decision (§ spike C flag); record that papr hosts/builds its own package store (no public default server exists); note the engine's core bundle lives in emscripten's IndexedDB preload cache, or gets repackaged to OPFS.
3. **Typst fonts:** add "bundle/self-host Typst fonts" to the typeset-mode FRs so Typst is truly offline (currently CDN at first compile).
4. **DR-008:** mark decided — Path A (defer), with the guardrails above.

## Re-running the spikes

```bash
# A: cd spike/a-sveltekit-static && bun run build && bunx vite preview --port 4177
#    cd spike/tools && env -u LD_LIBRARY_PATH bun run run-a.ts http://localhost:4177
# B: cd spike/b-typst-worker && bunx vite preview --port 4174   (dist/ is prebuilt; bunx vite build to rebuild)
#    cd spike/tools && env -u LD_LIBRARY_PATH bun run run-page.ts http://localhost:4174/
# C: cd spike/c-latex && bunx vite --port 4175
#    cd spike/tools && env -u LD_LIBRARY_PATH bun run run-page.ts http://localhost:4175/ '' 300000
# D: cd spike/d-yjs-tiptap && bunx vite --port 4176
#    cd spike/tools && env -u LD_LIBRARY_PATH bun run run-page.ts http://localhost:4176/
```
