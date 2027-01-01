# S2 sync server: plan and decisions

**Date:** 2027-01-02 · **Branch:** `feat/cross-device-sync` (at `25aa382`) · **Covers:** FR-144, DR-013

**Status: approved by the owner on 2027-01-02, with the conditions in section 4.1. Running costs stay open until S6.**

The binding text is in `ARCHITECTURE.md` (DR-013, FR-143–145, NFR-08, §14) and `CLAUDE.md`. This file records why.

**Companion docs:**
- [Design](2026-11-26-cross-device-sync-design.md)
- [Decision log, S0+S1](2026-11-28-cross-device-sync-decision-log.md)
- [S1 follow-ups](2026-11-28-sync-s1-followups.md)

S2 can be built and tested entirely on the local machine, so no server needs to be rented yet.

## 1. What S2 builds (FR-144)

A new top-level `server/` directory using Bun and SQLite, with no other runtime dependencies:

1. **Foundation:** config, database schema, `/v1` routing, named errors, allowed origins, and a type-check for
   `server/` (`bun run check` doesn't cover it).
2. **Profiles and devices:** create, recover, list, rename, remove and delete. Device tokens are stored hashed.
3. **Push and pull:** the exact `SyncTransport` contract in `src/lib/persistence/sync/cycle.ts`.
4. **Files:** uploads streamed to disk, hash-checked and capped at 100 MB. These get tested at network speed,
   because on Bun 1.3.7 `Bun.write(path, response)` hangs when a body with a `Content-Length` arrives at network
   speed (found and fixed for the asset sync in `783de48`).
5. **Link relay:** single-use mailboxes that expire after 10 minutes.
6. **Limits and cleanup:** 500 MB quota, "server full", rate limits, 90-day delete markers and removal of unused
   files.
7. **Admin tool:** disk use, profiles by size, delete a profile, and mark the server as restored from backup.
8. **Tests:** `bun test server/`, plus S1's two-device tests run against the real server.

## 2. Follow-up items

S2 covers both items in the S2 section of the follow-ups doc:

- **The `SyncTransport` contract**, exactly as documented in `cycle.ts`.
- **A detectable server reset.** This needs a small change to `cycle.ts`, so the client re-uploads everything after
  a reset (`markAllDirty()` + `setCursor(0)`).

**Left for later sessions:**

| Session | What it covers |
|---|---|
| S3 | Encryption, recovery phrase, the linking key exchange, checking decoded records |
| S4 | The sync engine, both blockers, conditional saves, self-healing, performance |
| S5 | All UI, conflict-copy names, merging labels and tags |
| S6 | The real deployment, backups, privacy audits |

## 3. Gaps found in the spec, with proposed fixes

1. **Link codes.** The server needs part of the code to find the right mailbox, but a hash of the whole code would
   let it guess the code offline.
   - *Proposed:* the first word is the public address; the second word and the digits stay secret. That leaves one
     guess in about 205,000 per single-use code. The code looks the same to users.
2. **What the server sees.** To expire delete markers and clean up files, it must know which records are deletions
   and which files they use. It still sees no names or content.
   - *Proposed:* say so in the spec.
3. **"Server was reset" and "you've been away over 90 days" need different replies.** The first means upload
   everything. The second means download everything and drop what was deleted. Mixing them up could wipe local data.
   - *Proposed:* S2 sends both replies. Handling the second on the client isn't on any list yet, so add it to S4.
4. **Full disk.** Existing profiles can keep growing after the server starts refusing new ones.
   - *Proposed:* a free-space floor where pushes stop with a named error.

## 4. Decisions (owner)

| # | Question | Recommendation | Needed by | Answer |
|---|---|---|---|---|
| 1 | **Hosting:** is a single small VPS still right? SQLite and local files rule out serverless hosts, so S2's design depends on this. | Yes. Pick the provider in S6. | Before S2 | **Yes**, single VPS |
| 2 | **Sign-in:** confirm no accounts, only device tokens, link codes and the recovery phrase. | Yes, plus one setting that closes new profiles, for private self-hosters and as an emergency brake. | Before S2 | **Yes**, including the setting |
| 3 | **Running costs:** what monthly ceiling? | See section 5. | S6 | *Deferred to S6* |
| 4 | **Spec changes:** accept the four fixes in section 3? | Yes, updating `ARCHITECTURE.md` and `CLAUDE.md` in the same change. | Before S2 | **Yes**, with the conditions in 4.1 |
| 5 | **Server tests in CI:** the plan adds them in S6. | Add that one step in S2 instead. | Before S2 | **Yes**, now |
| 6 | **Draft pull request** from this branch to `master`, so CI runs on it (section 6)? | Yes, before writing S2 code, so we know S1 is green first. | Before S2 | **Done**, open as #1 |

### 4.1 Conditions on the approval

- **a. Link codes.** S3's exchange must be a PAKE (e.g. CPace or SPAKE2), so neither the server nor an eavesdropper
  can test guesses offline. The S2 relay must support its message rounds, close the mailbox after one failed attempt,
  rate-limit lookups, and never issue an address word already in use. If the design conflicts with this, stop and ask.
- **b. Away over 90 days.** Never drop unsynced local work. Records never uploaded are kept and uploaded; records
  edited locally but deleted elsewhere are kept as copies. Required in S4. Until then, the client must stop and
  change nothing when it gets that reply.
- **c. Server full or over quota.** Deletions, pulls and profile deletion must still work.
- **d.** No real documents and no public deployment before S3's encryption.
- **e.** Automatic sync stays off for users until both S4 blockers are fixed.

**Build order:** the spec changes first, then one commit per numbered piece in section 1. Stop for the owner's review
after piece 3 (push and pull) before starting piece 4.

## 5. Running costs

The design's ~$5/month is out of date. Prices looked up on 2027-01-02, mostly from third-party sites; check the
provider's own page before ordering.

| Item | Per month, before VAT |
|---|---|
| Hetzner CX23 (40 GB disk) + IPv4 | about €6 |
| 1 TB backup storage (Hetzner BX11) | €3.20 (undated listing) |
| Extra disk, per 100 GB | about €5.70 |

- The price is fixed, so heavy use or abuse fills the disk rather than raising the bill.
- A 30 GB limit holds 60 completely full profiles (500 MB each), or about 1,500 at a guessed 20 MB each.
- Some reports say the CX23 is often out of stock.

Sources: [CostGoat](https://costgoat.com/pricing/hetzner), [Webfin](https://webfin.org/hetzner-review/),
[WPThinker](https://wpthinker.com/hetzner-cloud-review/),
[Hetzner BX11](https://www.hetzner.com/storage/storage-box/bx11/)

## 6. Does CI run on this branch?

**Yes, since 2027-01-02, through draft pull request #1.** What follows is the situation before it was opened.

`.github/workflows/ci.yml` runs on pushes to `master` or `main`, and on pull requests. This branch had no
pull request, so its 30 commits had never been through CI. A draft pull request to `master` fixes that with no
workflow change, and it's free on a public repo.

`master` passed with the CI fix (`783de48`): 555 unit tests, 98 e2e and both dev smoke tests, in under 4 minutes.
