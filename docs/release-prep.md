# Release prep checklist

Work deferred to release prep — none of it blocks the MVP build sequence, but
all of it must be done before a public launch. Grouped by area, with the spec
reference for each.

## 1. LaTeX package store — build + publish (§15, FR-057, DR-011)

Dev and e2e use the **local fixture** (`scripts/make-tex-store-fixture.ts`,
served at `/tex-store/`). The real store is not built yet.

- [ ] **Build the full store.** Run `bun scripts/build-tex-core.ts` to produce
      (a) the bundled core pack (downloads on first LaTeX use into the engine's
      `EM_PRELOAD_CACHE`) and (b) the long-tail static store (files addressable
      as `{kpseFormat}/{filename}`), both pinned to the `tlVersion` in
      `src/lib/typeset/latex/constants.ts` (`TL_VERSION`).
- [ ] **Publish** the long-tail store to a static host/CDN (GitHub Pages is
      fine). It is append-only per `tlVersion`.
- [ ] **Honest 404s (critical).** The host **must** return real `404`s for
      missing files — **not** an SPA-fallback `200` serving `index.html`. The
      resolver validates content-type / magic bytes and rejects HTML written
      into a `.sty` (DR-011 "never trust a bare 200"), but a host that 200s
      everything defeats the fast-miss path and wastes bandwidth. Verify with
      `curl -i <store>/tex/latex/nonexistent-pkg.sty` → `404`.
- [ ] **Flip the default endpoint.** Change `DEFAULT_TEX_STORE_ENDPOINT` in
      `constants.ts` from `/tex-store/` to the published store URL (FR-057). The
      Settings → Typesetting → "Package store endpoint" field lets self-hosters
      override it; keep that working.
- [ ] Re-run `tests/latex.test.ts` + `tests/latex-offline.test.ts` against the
      published store (not just the fixture) as a pre-launch smoke.

## 2. Provisional dark palette — visual pass (§2 tokens, NFR-04)

The dark theme tokens in `src/app.css` (`[data-theme='dark']`) are a
**provisional "ink" palette**, not a designed one. The Phase 9 a11y pass
measured every token pair (WCAG contrast) on **both** themes:

- **Text contrast passes AA on both themes** — `--text` (10.6–13.7:1) and
  `--text-soft` (5.3–6.9:1) clear 4.5:1 everywhere; `--accent` as text clears
  4.5:1 (4.85–6.35:1). No text recoloring needed. Good.
- **Borders score below 3:1** (`--border` on bg/surface ≈ 1.6–1.8:1 both
  themes). Acceptable for the MVP — a border is not the sole identifier of any
  component (content + shadow carry it) — but a designer may want stronger
  borders. **Do not silently recolor**; decide in the palette pass.
- Focus rings were switched from `--accent-soft` (1.38 / 2.16:1 — failed WCAG
  1.4.11) to `--accent` (4.85 / 6.35:1 — passes) in the a11y pass. Already fixed.

- [ ] Run a designer pass on the dark tokens; re-run a contrast checker after
      any change (`--border` is the one sub-3:1 item to weigh).

## 3. PWA icons (FR-130)

The manifest currently points at `static/favicon.svg` — the **scaffold Svelte
logo**, used as a placeholder.

- [ ] Replace with a real papr icon.
- [ ] Add raster PNG icons (192×192, 512×512, maskable) for install fidelity —
      several launchers and stores don't accept SVG-only icons. Reference them
      in the `manifest` block of `vite.config.ts` alongside the SVG.

## 4. Deploy host configuration

- [ ] The host must **rewrite unknown paths to `index.html`** (SPA fallback;
      adapter-static `fallback: 'index.html'`). Deep links like `/project/<id>`
      and `/settings` depend on it. (`/papr-tex/` is handled by the service
      worker at runtime, not the host.)
- [ ] Serve `service-worker.js` and `manifest.webmanifest` from the **root
      scope** with no path rewriting, so the SW controls the whole origin.
- [ ] Serve over HTTPS (service workers + `storage.persist()` require a secure
      context; `localhost` is exempt for dev).

## 5. Licensing

- [ ] Confirm the repository ships an **AGPL-3.0-or-later** `LICENSE` file and
      that the `texlyre-busytex` attribution is present (DR-011; the engine is
      AGPL and used as-is).
