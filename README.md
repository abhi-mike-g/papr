# papr

A **local-first writing studio** — quick notes, long-form books, Typst & LaTeX typesetting,
Excalidraw diagrams, and the research & planning scaffolding around serious writing, unified
under one visual grammar. Entirely in your browser. *Your words never leave this machine.*

## Status

Pre-release. The MVP build sequence (`ARCHITECTURE.md` §14, Phases 1–9) is implemented —
notes, books, corkboard, snapshots, research, diagrams, Typst + LaTeX typesetting, export and
the offline PWA shell. Remaining release work is tracked in `docs/release-prep.md`.

## Develop

Requires [bun](https://bun.com).

```bash
bun install
bun dev
```

`bun run check` · `bun run lint` · `bun run test` · `bun run test:e2e` · `bun run build`
(static output in `build/`; the host must rewrite unknown paths to `index.html`).

## Docs

- `ARCHITECTURE.md` — requirements, decisions, data model (the what/how-built spec)
- `Design.md` — screens, components, interactions, design tokens (the look/behaviour spec)
- `CLAUDE.md` — terse rules for AI-assisted development
- `docs/spikes/phase0-REPORT.md` — Phase 0 spike findings

## License

[AGPL-3.0-or-later](LICENSE). Third-party components: see
[THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md). Contributions: see
[CONTRIBUTING.md](CONTRIBUTING.md) (no CLA; inbound = outbound).
