# Contributing to papr

Thanks for your interest in papr — a local-first writing studio.

## Licensing

papr is licensed under **AGPL-3.0-or-later** (see [LICENSE](LICENSE)). There is **no CLA**:
contributions are accepted under the same license — inbound = outbound. By submitting a
contribution you agree it is licensed under AGPL-3.0-or-later.

## How papr is built

papr is developed **spec-first**. Before writing code, read:

1. [`CLAUDE.md`](CLAUDE.md) — the terse rule layer (module boundaries, conventions, don'ts).
2. [`ARCHITECTURE.md`](ARCHITECTURE.md) — functional requirements (`FR-###`), decisions (`DR-###`), the data model.
3. [`Design.md`](Design.md) — screens (`SCR-##`), components (`CMP-##`), interactions (`INT-##`), design tokens.

Every change should cite the IDs it implements (in commits and PRs), match the acceptance
criteria of its FR, and respect the module boundaries — in particular: **all storage goes
through `src/lib/persistence/` repositories** (enforced by a pre-commit check).

## Setup

papr uses [bun](https://bun.com) exclusively (never npm/pnpm):

```bash
bun install         # also points git at .githooks (pre-commit checks)
bun dev             # dev server
bun run check       # svelte-check (type errors)
bun run lint        # prettier + eslint
bun run test        # vitest unit tests
bun run test:e2e    # playwright end-to-end tests
bun run build       # static production build
```

## Conventions (short version)

- Svelte 5 runes (`$state`/`$derived`/`$effect`/`$props`), `{#snippet}` over `<slot>`.
- TypeScript strict, no `any`; branded ID types; `crypto.randomUUID()` for IDs.
- Color/type via the canonical CSS tokens — no ad-hoc hex values.
- Heavy dependencies are lazy-loaded; never in the initial bundle.
- Commit messages: imperative, < 72 chars, citing FR/SCR/DR IDs,
  e.g. `feat: binder drag-drop reorder (FR-024, SCR-04)`.
- Branches: `feat/…`, `fix/…`, `refactor/…`.

An FR is not done until its acceptance criteria are covered by at least one automated test
and `bun run check` + `bun run lint` pass.
