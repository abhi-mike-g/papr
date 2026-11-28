# Cross-device sync: decision log

**Covers:** the brainstorming, design, planning and build session of 2026-11-26 → 2026-11-28 (clusters S0 + S1).
**Branch:** `feat/cross-device-sync` (branched from `feat/tables-size-picker` at `2e626a7`).
**Companion docs:**
- [Design (approved)](2026-11-26-cross-device-sync-design.md), the authority.
- [S1 follow-ups](2026-11-28-sync-s1-followups.md), the to-do list by cluster.
- [S0+S1 plan](../plans/2026-11-26-sync-s1-change-tracking-merge.md).
- `ARCHITECTURE.md` (DR-013, §9 section O, §14), `Design.md` (SCR-11, CMP-27–30, INT-14/15), `CLAUDE.md`.

**Who decided:**
- **You:** your choice during brainstorming.
- **Proposed → approved:** my proposal, which you approved with the design doc.
- **Ruling:** a call I made during the build, with its cost if wrong.
- **Builder:** an implementation choice a build agent made and I accepted after review.

---

## 1. Product decisions (yours)

| # | Decision | Notes |
|---|---|---|
| P1 | papr is **desktop-only**: no mobile or tablet version | Any current desktop browser: Chrome, Edge, Firefox, Safari |
| P2 | **Only free and open-source software**, with no proprietary dependency anywhere in the chain | Rules out Dexie Cloud, Google Drive and Dropbox APIs |
| P3 | Cross-device use must work **before launch, from day one, with no setup**: open the URL and use papr | Drives the choice of a hosted sync service over folder sync |
| P4 | **Approach A: encrypted sync service + device linking** | Chosen over Syncthing / folder sync and others (§3) |
| P5 | **Sync is off until the user links a device.** A visible **"⇅ Sync across devices"** button sits on the dashboard from launch | One-device users never touch the server, and the local-first promise stays true |
| P6 | **A conflict copy appears beside the original, in every project type**: book sibling, typeset sibling file, note project | Chosen over snapshots, because only books have a snapshots panel |
| P7 | **Server capacity:** a server-wide disk limit that refuses *new* profiles ("server full"); **profiles never expire** | The recovery phrase always keeps working |
| P8 | **500 MB per profile** by default | Configurable on the server |
| P9 | Approved the design doc, then the S0+S1 plan, and chose **subagent-driven** execution | |
| P10 | Asked for every decision to be committed | |

## 2. Design decisions (proposed → approved)

### How it works for users
- **Linking:** "Link a device" shows a short code such as `maple-river-42`, single-use and valid for 10 minutes. The user types it on the other machine. There is no account, password or sign-in.
- **Recovery phrase:** 12 words, shown once when sync is turned on. It restores the profile if every device is lost. If both the devices and the phrase are lost, the synced copy is unrecoverable, and the UI says so plainly.
- **What syncs:** all projects, documents, snapshots, diagrams, research files, dashboard folders and settings.
  - **Never synced:** the LaTeX package cache, the engine preload cache, font caches, durability state and the device-local settings `latex.storeEndpoint` and `panes:*`.
- **Offline:** everything keeps working, and changes wait until the machine is back online. The status bar shows `synced ✓`, `n changes waiting`, `offline — saved locally` or a named error.
- **Same item edited on two machines:**
  - Different fields both survive.
  - The same field resolves to the newer edit.
  - For text, the losing version becomes a conflict copy.
  - Live co-editing of one document on two screens is a **non-goal**.
- **Server:** you run the official one. Self-hosters point **Settings → Sync → Server** at their own.

### How it's built
- **Server:** Bun + `bun:sqlite`, with no other runtime dependency, in a top-level `server/` directory (AGPL, self-hostable).
- **Crypto (all WebCrypto):**
  - A 128-bit root secret, shown as the phrase.
  - Keys derived with HKDF: `profileId`, `recoveryAuth`, `encKey` (AES-256-GCM) and `idKey` (HMAC, which hides record keys).
  - A random nonce per encryption, with the record key as associated data.
- **Libraries:** `@scure/bip39` for the phrase and `@noble/curves` + `@noble/hashes` for PAKE, all MIT.
- **Linking security:** a password-authenticated key exchange (SPAKE2 or CPace) relayed through the server, so the server cannot guess codes offline. A wrong code burns the code.
- **What the server sees:** profile id, opaque record keys, ciphertext sizes, timestamps and device count. It never sees titles, content or file names.
- **Auth:** per-device bearer tokens, stored hashed. "Remove device" revokes the token; that device keeps the local copy it already has.
- **Retention:** the latest ciphertext per record. Delete markers are kept for 90 days; a device behind that does a full reconcile.
- **Abuse limits:** per-IP rate limits on profile creation and linking, 100 MB per blob, and an admin CLI.
- **Engine:**
  - One syncing tab per device, chosen with Web Locks.
  - Push about 2 s after the last change; pull on start, on focus, when coming back online, and every 60 s while visible.
  - Exponential backoff.
  - The crypto and engine code lazy-loads.
- **Sync runs in the background.** The open editor and canvas react to remote changes (FR-146).
- **UI:**
  - CMP-27, the sync button.
  - SCR-11, the sync dialog with all its states.
  - CMP-28, the status-bar indicator.
  - CMP-29, the devices list in a new Settings → Sync section.
  - CMP-30, link code display and entry.
  - INT-14, linking.
  - INT-15, the conflict-copy notice.
- **Copy changes (S5):** "Your documents never leave this device" becomes "Your documents stay on this device. If you turn on sync, they travel encrypted to your other devices", in the README, `package.json`, the dashboard, the +New chooser and Settings.

### Answers to the design-review questions (approved)
- **Drawings merge element by element:** higher `version` wins, and on a tie the lower `versionNonce` wins. This is Excalidraw's own rule. Drawings never need a conflict copy.
- **Clocks are always stamped**, even with sync off, so a device that stops and rejoins never loses or reverts edits.
- **A device that joins adopts the profile's settings.** After that, settings merge per key.
- **The open diagram canvas merges incoming scenes** before its next autosave (S4).
- **Content conflicts** are detected against the version this device last synced, not "never pushed".

## 3. Alternatives considered and rejected

| Option | Why not |
|---|---|
| **Syncthing / sync folder** (File System Access) | Open source, but every user must install and pair Syncthing on each machine, and folder access works only in Chrome and Edge. *Could return later as an optional power-user mode.* |
| **Yjs + Hocuspocus** (the old DR-008 route) | The server must see plaintext to merge and compact. It also needs a content-model migration, doesn't cover records or binaries, and is built for live co-editing, which is a non-goal. |
| **Dexie Cloud** | The server is proprietary. |
| **Google Drive / Dropbox APIs** | Proprietary, and needs a provider sign-in inside papr. |
| **remoteStorage / Solid** | Open protocols, but each user needs an account with a storage provider first. |
| **Direct device-to-device (WebRTC)** | Both machines must be on at the same time, and it still needs a signalling server. |

## 4. Spec and planning decisions

| # | Decision | Who |
|---|---|---|
| D1 | New IDs: **DR-013**, **FR-140–147** (new §9 section O), **NFR-08** (the server never sees plaintext), **SCR-11**, **CMP-27–30**, **INT-14/15** | Proposed → approved |
| D2 | **Rewritten:**<br>• **NFR-07:** local use never requires a server; sync requests go only to the configured endpoint.<br>• **FR-113:** no accounts, ever; device sync is the only remote feature and is off by default.<br>• **§15:** cloud sync is now in scope.<br>• **DR-008:** multi-user collaboration stays deferred.<br>• **DR-003:** gains an optional Layer 4. | Proposed → approved |
| D3 | **Build order, one cluster per session:**<br>• S0 spec<br>• S1 change tracking + merge<br>• S2 server<br>• S3 crypto + linking<br>• S4 engine + live views<br>• S5 UI<br>• S6 ship | Proposed → approved |
| D4 | **No `syncOutbox` table.** Pending pushes are the `syncMeta` rows with `dirty = 1`. | Plan refinement |
| D5 | **Settings sync by denylist.** Everything syncs except `latex.storeEndpoint` and `panes:*`. | Plan refinement |
| D6 | **Text conflict detection uses a per-device `contentBase`** (the content clock last received or pushed), not an edit history. Editors save every 500 ms, so a short history would invent conflicts. | Plan refinement |
| D7 | **Clock format:** `${ms base36, padded to 9}-${counter base36, padded to 4}-${deviceId}`, with `HLC_ZERO = '000000000-0000-'`. Clocks compare as plain strings. | Plan |
| D8 | The wire unit is the **full per-record state** (`RecordState`). Merge is per field, last-writer-wins by clock. | Plan |
| D9 | **Conflict-copy names:**<br>• book: `"<title> (conflict copy)"`<br>• typeset: `"<stem> (conflict copy)<ext>"`<br>• note: `"<project name> (conflict copy)"` | Plan |
| D10 | Work on the branch in place, not in a worktree, branching from `feat/tables-size-picker` because its commit also edits the spec docs. Never stage the user's own uncommitted files. | Me |

## 5. Rulings during the build (R1–R26)

| ID | Ruling | Why | Cost if wrong | Status |
|---|---|---|---|---|
| R1 | Commit the plan file with the spec rewrite | You asked for every decision to be committed | One extra file in that commit | Done |
| R2 | One clock helper, `openClock` → `{ tick, receive, flush }`, shared by capture and apply | Apply must take in remote clocks | A rename | Built |
| R3 | The all-or-nothing apply test asserts a rejection and that no rows or records exist | Plain reading of the intent | None | Built |
| R4 | The random three-device test excludes deletes. It asserts: devices equal; final text = the highest-clock version; unsent edits survive as text or a copy; no duplicate copies | The plan's "every string ever typed exists" is false under its own rules | A weaker random test; dedicated tests cover deletes | Built |
| R5 | For text, a side unchanged since the last sync gives way **only to a newer** edit; otherwise it is a conflict | The plan's rule could silently roll back to an older version | An extra copy in an anomalous case | Built |
| R6 | A merged drawing is re-stamped when it differs from the **newer** side | The plan's "differs from both" let two devices diverge forever | Extra pushes | Built |
| R7 | A missing or unreadable stored scene is sent as an empty scene | The stroke-by-stroke merge makes an empty scene harmless; throwing would block every push | A drawing pushes empty until its next save | Built |
| R8 | An asset whose file is missing is sent without it; apply waits for the file | Don't fail, don't create broken records | The asset appears later | Built |
| R9 | Apply takes in only the **newest** incoming clock | Same ordering, and avoids counter overflow | None | Built |
| R10 | Removed fields, such as a deleted metadata key, are sent as `absent` | Removals were never pushed, and the record never cleared | None | Built |
| R11 | No conflict copy when both versions are identical | Avoid pointless copies | None | Built |
| R12 | An asset that already exists locally applies without its file | It only needs to wait when it is new | None | Built |
| R13 | Changes that can't apply yet are **stored and retried**, and the cursor still advances | An asset with no file anywhere would otherwise freeze sync | A file-less asset stays pending | Built |
| R14 | Restoring a deleted project or moving orphaned items to the root happens **only** for documents that survived their own delete or have unsent edits | The plan's rule resurrected projects the user deleted when data arrived in pieces | An orphan stays invisible until its own delete arrives | Built |
| R15 | Conflict-copy names are unique among siblings: `(conflict copy)`, `(conflict copy 2)`, … | Typeset files sharing a name shadow each other | None | Built |
| R16 | The R14 rule also covers documents that **arrive live** from the server | Otherwise a document the deleting device never saw is lost invisibly | A rare resurrection | Built |
| R17 | …but not when the parent's delete arrived **in the same batch** | Closes the resurrection when a large delete is split across pushes | None known | Built |
| R18 | Malformed incoming records are **skipped and reported**; only the last state per record in a page is kept | One bad record would otherwise stall sync on every retry | A bad record is skipped visibly | Built |
| R19 | Conflict-copy IDs are **derived from (document, losing edit)**, not random. A documented exception to the random-ID rule | With 3+ devices, one conflict produced several copies | Copies use a different ID format | Built, in spec |
| R20 | The random test checks for lost edits **after every sync round** | It previously checked only at the end and missed mid-run conflicts | None | Built |
| R21 | Deleted drawing strokes are stored as **tombstones** by `saveScene` | Stored scenes never kept deletions, so strokes came back | Tombstones accumulate until a later cleanup | Built |
| R21a | Tombstones are **minimal** `{ id, type, isDeleted, version, versionNonce, updated }`, with no content | A security review flagged deleted text persisting in storage, backups and sync | None known | Built |
| R22 | The final fix round covered every Critical and Important finding plus cheap minors | One fix round only | A slightly larger fix round | Done |
| R23 | The canvas and standalone export skip tombstones | Excalidraw's `restore()` throws on minimal line, arrow and freedraw tombstones | None | Built |
| R24 | **S4 blocker:** an open drawing must merge incoming changes before it autosaves | A stale autosave would turn remote strokes into tombstones | Nothing syncs before S4, so no risk yet | **Open, S4** |
| R25 | Rejecting incoming clocks at the far-future limit is deferred to S3's decode validation | There is no transport before S2/S3 | A corrupt record could stall apply until S3 | **Open, S3** |
| R26 | **S4 blocker:** stop deleted images travelling. The file map merges as a union, so peers re-add deleted image bytes | Same class as R21a | Deleted images stay in storage until S4 | **Open, S4** |

## 6. Implementation choices made by build agents (accepted after review)

- **Capture is DBCore middleware** (level 10, the outermost) that adds `syncMeta` and `syncState` to every readwrite transaction touching a synced table. It catches repository calls, bulk operations, `modify`, `clear`/`deleteRange` and the import path.
- **The middleware's `mutate` is a `Dexie.Promise` chain**, not async/await. A native await loses Dexie's zone, and with it the transaction.
- **Captures run one at a time per transaction.** Two unawaited writes to one record in one transaction could otherwise drop stamps. Hazard: Dexie table hooks combined with this queue can deadlock. papr has no hooks; a guard is planned for S4.
- **Remote-apply transactions are tagged** through `tx.idbtrans` (verified in Dexie 4.4.4) and skipped by capture. Only top-level transactions are tagged.
- **If stamping fails after the row write, the transaction is aborted,** so a row never commits without its sync record.
- **Device ID and clock:** the device ID is created once in `on('ready')`. The clock is read and written inside every captured transaction, so two tabs never mint the same clock.
- **The v2 upgrade backfills sync records for all existing data:** every unit at `HLC_ZERO`, `dirty = 1`.
- **Merge compares values key-order-insensitively** (`canonical`), so the order of `files` keys can't cause restamp ping-pong.
- **Apply runs in two phases:**
  - **Phase A** works outside any transaction: reading scenes from OPFS, merging, and writing versioned scene files (`diagrams/<id>/scene-<clock>`).
  - **Phase B** is one transaction across every synced table plus `syncMeta` and `syncState`, with no non-database awaits.
  - Old file versions are cleaned up after commit.
- **Conflict-copy ID hash:** synchronous `cyrb128`, formatted as a valid v8 UUID. No `crypto.subtle`, because the hash runs inside the transaction.
- **Clock rollover:** when the counter would overflow, the clock moves to the next millisecond with counter 0, instead of throwing.
- **`listDirty` pages by key.** A sync record whose row has vanished becomes a delete marker, so it can't block later pushes.
- **Cycle:**
  - Malformed pull pages throw.
  - Delete-marker restore data (`last`) comes strictly from the later marker.
  - The full server contract is written in `SyncTransport`'s doc comment.
- **Test harness:** each simulated device has its own database and OPFS, with every module bound to it. Isolation was verified by a reviewer probe.

## 7. Known limitations and open items

Full detail and owners are in [S1 follow-ups](2026-11-28-sync-s1-followups.md). The important ones:

- **S4 blockers:** R24 (merge before autosave) and R26 (deleted image bytes).
- **S2:** implement the `SyncTransport` contract exactly. Make a server reset detectable; today a backwards cursor is accepted silently.
- **S3:**
  - Validate decoded records: far-future clocks and unit shapes.
  - The encoding must keep `absent` and binary units intact.
  - Require restore data (`last`) on project delete markers.
- **S4:**
  - Conditional saves from editors.
  - Push a delete cascade's markers atomically.
  - Surface an apply that keeps throwing as a named error.
  - Self-heal rows written without tracking.
  - Add a hooks guard.
  - Garbage-collect tombstones.
  - Performance items.
- **S5:** copy names unique across devices; document the delete-versus-edit limitations; consider merging labels and tags as a union.
- **Accepted limitations:**
  - When a record survives a delete, the deleting device's own unsent edits to it are lost.
  - A restored record carries the older content.

  Only content the user chose to delete is affected.
- **Test suite:** `tests/print-layout.test.ts` failed intermittently, once per full run and a different test each time. Both failures passed in every rerun; the cause is not determined.

## 8. Where things live

| What | Where |
|---|---|
| Change tracking | `src/lib/persistence/sync/capture.ts`, `capture-meta.ts`, `clock.ts`, `bootstrap.ts`, `hlc.ts`, `types.ts`, `fields.ts` |
| Merge | `merge.ts`, `scene-merge.ts` |
| Push side | `local-state.ts` |
| Apply | `apply.ts`, `apply-tx.ts`, `apply-blobs.ts`, `conflict-copy.ts`, `fixups.ts` |
| Sync loop and server contract | `cycle.ts` (`SyncTransport`) |
| Tests and simulated devices | `*.test.ts`, `test-harness.ts`, `two-device.test.ts` |
| Schema v2 | `src/lib/persistence/db.ts` (`syncState`, `syncMeta`) |
| Diagram tombstones | `src/lib/persistence/diagram-repo.ts`; readers in `src/lib/diagram/initial-scene.ts` and `export-scene.ts` |
