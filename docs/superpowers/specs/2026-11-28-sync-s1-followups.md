# Cross-device sync: follow-ups from S0+S1

**Date:** 2026-11-28 · **Branch:** `feat/cross-device-sync` · **Built:** FR-140, FR-141 (S1); spec for DR-013 / FR-140–147 / NFR-08 (S0)

These items came out of the per-task reviews and the final review of S0+S1. Each is assigned to the cluster that
must handle it. Items marked **BLOCKER** must land before automatic sync runs for users.

## S2: sync server

**Progress (2027-01-02):** both items below are done in S2 piece 3 (`server/records.ts`, `cycle.ts`). S1's whole
convergence suite also runs against the real server (`two-device.real.test.ts`). Still to come in S2: dropping expired
delete markers (piece 6) and the admin command for a restored backup (piece 7).

- Implement the `SyncTransport` contract exactly as documented in `src/lib/persistence/sync/cycle.ts`:
  - A push is all-or-nothing, and a stale push stores nothing.
  - A push is stale when any pushed record key's latest seq is greater than `baseCursor`. This includes the
    device's own earlier batches.
  - Seqs increase in batch order.
  - A pull returns only the latest state per record, in ascending seq order, with delete markers included.
  - The cursor never goes backwards within one server epoch.
- Make a server reset or wipe detectable, for example with an epoch id. Today a backwards cursor is accepted
  silently (`cycle.ts`). The client must then run `markAllDirty()` + `setCursor(0)`.

## S3: encryption and linking

- **Required (owner, 2027-01-02):** the link exchange must be a PAKE, e.g. CPace or SPAKE2, so neither the server
  nor an eavesdropper can test guesses offline. The code's first word is the mailbox address; the second word and
  digits are the secret and never reach the server in any form.
- **Gate (owner, 2027-01-02):** no real documents and no public deployment of the server before this cluster lands.
- Validate decoded states before handing them to `syncCycle`:
  - Reject clocks at the maximum ms (`zzzzzzzzz-…`). `successor()` throws on them, and R18's validator accepts them.
  - Check unit shapes before `fromFieldValues`, for example `placement` must be an object with a numeric `order`.
  - `parseHlc` does not validate untrusted input.
- The encoding must preserve `FieldValue.absent` and Blob units across the round trip.
- Require `last` on project delete markers in the decoder. Under the strict `last` merge, a later orphan project
  marker without `last` drops the restore data.

## S4: engine and live views

- **Gate (owner, 2027-01-02):** automatic sync stays off for users until both BLOCKERs below are fixed.
- **Required (owner, 2027-01-02):** the full reconcile after the server's *cursor expired* reply (a device away
  longer than the 90 days deletion markers are kept). It must never drop unsynced local work:
  - Records never uploaded are kept and uploaded.
  - Records edited locally but deleted elsewhere are kept as copies.
  - Only clean records the server no longer has are removed.

  Until it exists, `syncCycle` stops on that reply and changes nothing.
- Reduce conflict copies after a backup restore (owner, 2027-01-02). Today every document edited since the backup
  gets a copy of its older version, because a device can't tell an old version it has already moved past from an edit
  it never saw (R5). Remembering the content versions a device has already taken in would tell them apart. It must
  never drop a version no device has seen.
- Batch pushes by bytes as well as by count. The server caps one push request, and a batch of 200 full states (long
  chapters, drawings with embedded images) can exceed it. A single record over the cap needs its ciphertext stored
  as a file.
- Send deletions in their own pushes when the server reports a full disk or quota. A push is all-or-nothing, so a
  deletion batched with an edit would be refused along with it.
- **BLOCKER:** merge before autosave on the open diagram canvas. `saveScene` turns elements missing from the new
  scene into tombstones. A stale open-canvas autosave would therefore delete remote strokes that apply merged into
  the stored scene. The canvas must merge incoming scenes (`updateScene`) before its next autosave, which is
  §6.6 / FR-146.
- **BLOCKER:** deleted image bytes still travel. `mergeScenes` unions `files`, so a peer whose stored scene still
  holds a deleted image re-adds its bytes, in the same way as the R21a content leak. Drop files referenced only by
  tombstones, in merge and/or `saveScene`.
- Conditional content save: the rich-text and typeset editors must pass the content clock they loaded to
  `saveContent`. A save based on stale content then becomes a conflict copy instead of silently winning.
- Push a delete cascade's markers atomically, or children first. Splitting a cascade across pushes can resurrect
  binder children on a device doing a full download (R16 residual).
- A pulled state that makes `applyRemoteStates` throw blocks the cursor. Surface it as a named error and offer
  recovery. Deferred states in syncState `deferred` are unbounded and stored without `plain()`.
- Self-healing for rows written without capture, for example by a stale pre-v2 tab:
  - Backfill meta for rows that have none when sync is first turned on.
  - Seed unchanged units at `HLC_ZERO` when the old meta is missing.
  - Sweep clean metas whose row is gone.
- Add an executable guard against `table.hook(...)` outside tests, in `check:boundaries`. Hooks plus capture's
  per-transaction queue can deadlock.
- Performance:
  - `listDirty` paging reads every dirty key per page, which is O(n²/200); query the primary key with `above(after)`.
  - Every rich-text save re-stringifies the content.
  - The v2 backfill deserialises every row at boot.
  - F5, conflict-copy and root-order scans run inside the rw transaction.
  - A second push pass always costs a stale round.
- Consider `maxHlc(contentBase, remote)` if re-apply paths can feed superseded states. contentBase can regress
  when R < base.
- Garbage-collect diagram tombstones once every device has synced past them.

## S5: UI

- Make conflict-copy names unique across devices, not just per device. Two different copies can end up with the
  same name, which shadows a file in the typeset VFS. The entry file is never a copy.
- Document two known limitations in the UI or help:
  - When a record survives a delete, the deleting device's own unpushed edits to it are lost.
  - A restored survivor carries the older content.

  Only content the user chose to delete is affected.
- Consider merging `tags` and `metadata.labels` as a union. Today a whole-unit last-writer-wins loses one of two
  concurrently added labels.

## S6: ship

- **Required (owner, 2027-01-02):** a health check that restarts the server if it doesn't come up. It must ask
  `/v1/health`, at startup and while running. "The process exists" is not enough: see the hang below.
- Startup hang, measured on 2027-01-02. On Bun 1.3.7 a process that loads several source files can stop before any of
  our code runs: no database, no port, no output, and it never recovers.

  | Command | Bun 1.3.7 | Bun 1.5.0 |
  |---|---|---|
  | Server from its source files | 14 of 15,208 hung | 0 of 6,314 |
  | `bun test` on the server tests | 9 of 5,132 hung | 0 of 6,315 |
  | `bun build` of the server | 4 of 4,069 hung | 0 of 6,313 |
  | Server from one bundled file | 0 of 16,052 | not measured |

  So deploy on Bun 1.5.0 or later **and** as one bundled file (`bun build server/main.ts --target=bun`). CI uses 1.5.0.
- Back up a **running** server with SQLite's own means (`VACUUM INTO` or the backup API), never by copying
  `papr-sync.sqlite`: recent writes live in the `-wal` file beside it. A cleanly stopped server's file is complete.
- After restoring a backup, run the admin command that marks the server as restored. Documents edited since the
  backup then get one conflict copy each, holding the backup's older version (R5: it could be an edit nobody saw).

## Spec gaps

- ~~The stored-scene contract is recorded only in code.~~ Done on 2026-12-22: FR-045 now records the minimal
  tombstones and the rule that every reader skips `isDeleted`. The same commit adds both S4 blockers to the S4
  line in `ARCHITECTURE.md` §14, so a session started from that line sees them.

## Test-suite notes

- ~~`tests/dev-smoke.test.ts` can fail on a cold CI runner.~~ Fixed on 2027-01-02: Vite's dependency scan missed the
  service worker, the workers and some component imports, so it re-bundled and reloaded the page mid-test.
- In dev mode only, `codemirror-lang-typst` logs an unhandled rejection (`__wbindgen_export_3`) when a Typst project
  opens. The smoke tests pass with it. Not investigated; it predates S2.
- `tests/print-layout.test.ts` failed intermittently on this branch, once per full run, a different test each time:
  - INT-11 got a "500 Internal Error" on `/`.
  - FR-035/FR-121's typography slider didn't register.

  Both passed in 3× reruns. The cause is not determined. The working tree also carried an unrelated uncommitted
  change to `ExactPreview.svelte` when this was observed.
- Random sync test seeds don't fully reproduce, because record and device ids are random. Stub
  `crypto.randomUUID` per test if a seed needs to be replayed.
