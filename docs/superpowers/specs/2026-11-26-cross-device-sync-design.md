# Cross-device sync — design

**Date:** 2026-11-26 · **Status:** approved 2026-11-26 · **Proposed IDs:** DR-013, FR-140–FR-147, NFR-08, SCR-11, CMP-27–CMP-30, INT-14–INT-15

**Amended 2027-01-02** by [the S2 decisions](Sync_Server_Decision.md): how link codes split into address and secret,
what the server sees, the two "start over" replies, and full-disk behaviour. Where they differ, the amendment wins.

## 1. Intent

Today a papr profile lives in one browser on one machine (IndexedDB + OPFS), and the only way to move
work is a `.zip` backup. Importing a backup always creates a **new** project with fresh ids
(`persistence/export.ts` `remapArchive`), so going back and forth forks the work instead of keeping one profile.

The owner wants **papr users to work on one profile across all of their desktop machines, from launch day,
with no setup beyond opening the papr URL.** Users should not install anything, create an account, or
configure a server. The implementation must rely only on free and open-source software.

"Profile" means everything a user has: all projects, documents, snapshots, diagrams, research files,
dashboard folders and settings.

## 2. Goals, non-goals, anti-goals

**Goals**
- Any current desktop browser (Chrome, Edge, Firefox, Safari) can join a profile. The user opens papr,
  clicks **Sync across devices**, and types a short code shown on a machine that already has the data.
- Each device keeps a **full local copy**. papr stays fast and works fully offline. Changes queue while
  offline and send when the machine reconnects.
- **Nothing a user typed is silently lost**, including when the same item was edited on two machines.
- The server stores **only encrypted data**. The operator (the papr owner) cannot read anyone's writing.
- Self-hosters can run the same server and point papr at it.
- Ships before launch, as part of v1.

**Non-goals**
- Mobile or tablet support.
- Two screens live-editing the same document at the same moment. The target user is one writer
  switching machines.
- Multi-user sharing, collaboration, comments (DR-008 stays deferred).
- Revoking a lost device's ability to decrypt data it already holds. Key rotation is post-MVP (§9).
- Syncing caches. The LaTeX package cache (`texCache`), the engine preload cache and font caches are
  rebuilt per device.

**Anti-goals** (failure even if it technically works)
- A one-device user ever depending on the server. Sync is **off until the user links a device**, and
  local use never needs a server (NFR-07).
- Email/password accounts, sign-in screens, or any third-party identity provider.
- The server, or anyone who copies its disk, being able to read titles, content or file names.
- Sync code bloating the initial bundle for users who never turn it on (NFR-01).
- A proprietary dependency anywhere in the chain.

## 3. Constraints (from the project)

- **Spec-first.** This reverses written decisions: §15 lists cloud sync as out of scope. FR-113 bans
  cloud/account UI. NFR-07 says no papr-operated backend. Copy in `Dashboard.svelte`, `NewChooser.svelte`,
  `LocalFirstSettings.svelte`, `settings-model.ts`, `README.md` and `package.json` says documents never
  leave the machine. The first cluster (§8, S0) rewrites the spec and `CLAUDE.md` before any code changes.
- **Persistence boundary (FR-110).** Only `src/lib/persistence/` touches Dexie/OPFS
  (`scripts/check-persistence-boundary.sh`). Change capture and remote-apply therefore live there.
- **No `localStorage`/`sessionStorage`.** Device-local sync state goes in Dexie.
- **`$state.snapshot()` at every persistence call site.** Repositories also call `plain()`.
- **Lazy-load (NFR-01).** Crypto, PAKE and the protocol client load only when sync is on or the dialog opens.
- **Licenses.** Only permissive or AGPL-compatible open-source dependencies, each recorded in
  `THIRD-PARTY-LICENSES.md`. The server is part of the AGPL-3.0-or-later repo.
- **bun** for everything. Note the existing rule: never bare `bun test` for the app.
- **Desktop only**, current versions of the four major browsers. Everything used must be in all four:
  WebCrypto AES-GCM/HKDF/HMAC, Web Locks, BroadcastChannel, OPFS.
- **The app reads data once on mount today.** It has no `liveQuery`, no BroadcastChannel and no handling
  of multiple tabs. Sync introduces writes that arrive while a view is open, so views must learn to refresh (§6.6).
- Documents have no `updatedAt`, and every delete is a hard delete
  (`document-repo.ts:140`, `project-repo.ts:148`). Change tracking must be added (§6.1).

## 4. Approaches considered

| | Approach | Trade-off | Outcome |
|---|---|---|---|
| **A** | **Encrypted record sync + small papr sync server (Bun + SQLite)**, devices joined by a short link code | Works in every desktop browser with zero setup. The owner runs a server (~$5/mo VPS) and needs quotas. Custom merge logic to build. | **Picked by the owner.** It is the only option that delivers "open the URL and it works" from day one. |
| B | Sync folder via File System Access + Syncthing (or any folder-sync app) | No server, and Syncthing is open source. But every user must install and pair Syncthing on every machine, and folder access works only in Chrome/Edge (not Firefox or Safari). | Rejected as the default. It could return as an optional power-user mode post-MVP. |
| C | Yjs + Hocuspocus (the DR-008 future path) | Real-time merging, but the server must see plaintext to merge and compact (encrypted Yjs updates lose compaction). It also migrates the content model and covers neither records nor binaries. It is built for live co-editing, which is a non-goal. | Rejected *(my call, inside A)*. |
| — | Dexie Cloud | Fits Dexie, but its server is proprietary/commercial. | Dropped (open-source requirement). |
| — | Google Drive / Dropbox APIs | Proprietary, and needs a provider sign-in inside papr. | Dropped. |
| — | remoteStorage / Solid | Open protocols, but each user must first get an account at a storage provider. | Dropped (setup). |
| — | Direct device-to-device (WebRTC) | Both machines must be on at the same time, and it still needs a signalling server. | Dropped. |

## 5. What the user experiences (decided with the owner)

- **Off until linked.** A one-device user never touches the server. The dashboard header carries a visible
  **Sync across devices** button from launch day (CMP-27).
- **First device: "Turn on sync".** papr creates the sync profile and shows a **recovery phrase**
  (12 words) once. The user must confirm they saved it. papr then uploads the profile with a progress
  bar and shows a **link code** (e.g. `maple-river-42`) valid for 10 minutes.
- **Another device: "I have a code".** The user types the code. papr downloads the profile with progress
  shown and from then on stays in sync. Any projects that device already had are **kept and merged in**
  (union). Nothing is discarded.
- **Recovery.** If every linked device is gone, the recovery phrase restores the profile on a new machine.
  Because the server cannot read anything, losing both every device and the phrase means the synced copy
  cannot be recovered. The UI says this plainly when showing the phrase.
- **What syncs** *(my call)*: projects, documents, snapshots, diagrams (scenes + thumbnails), research
  assets, dashboard folders, and settings except device-local ones. Device-local are the `syncState`
  rows (including the sync endpoint), `latex.storeEndpoint` and `panes:*`; durability state is not a synced
  record.
- **Same item edited on two machines** *(my proposal, accepted by the owner)*:
  - Different fields both survive. For example, a rename on one machine and a status change on the other.
  - When the **same field** is edited on both, the newer edit wins.
  - For document **content**, the losing version is also kept as a **visible copy beside the original**,
    so nothing is lost (INT-15). The owner chose this over snapshots because only book mode has a
    snapshots panel. The rule is the same in every project type:
    - **Book:** a sibling document `Chapter 3 (conflict copy)` placed right after the original in the binder.
    - **Typst / LaTeX:** a sibling file `main (conflict copy).typ` / `.tex` in the same folder of the file
      tree. It is never made the entry file, so compiles are unaffected.
    - **Note:** a new note project `Title (conflict copy)` on the dashboard, in the same folder with the
      same tags.
    - The copy records the device it came from and when, shown in its tooltip / inspector. Its id derives
      from the original document id and the losing clock (R19), so devices that apply the same losing side
      create the same record; otherwise it is an ordinary record and syncs like anything else. The user
      deletes it when done. Its name is unique among its siblings: `(conflict copy 2)`, `(conflict copy 3)`, …
    - Diagrams need no copy (§6.2 merges them element by element).
- **Offline.** Everything works. The status bar shows `synced ✓`, `3 changes waiting`,
  `offline — saved locally`, or a named error (CMP-28).
- **Server.** The owner runs one for the official site. Self-hosters change **Settings → Sync → Server**,
  the same pattern as the LaTeX store endpoint.

## 6. How it is built (decided parts, and my calls marked)

### 6.1 Change tracking (client, `persistence/`)
- **Dexie version 2** adds two tables (no edits to the existing version 1 block; see the db.ts rule):
  - `syncState` (key/value, **never synced**): `deviceId`, `hlc` (the last clock issued), `cursor` (the
    last pulled server cursor), `deferred` (pulled states that could not apply yet, re-applied each
    cycle); later clusters add the enabled flag, profile id, device name and token, the root secret, and
    the endpoint.
  - `syncMeta` (`[table+pk]`, indexed on `dirty`): per-record sync bookkeeping: per-field clocks, the
    content base (`contentBase`: the content clock this device last received from or pushed to the
    server, used for conflict detection, §6.6), the deletion marker, and a `dirty` flag.
  - **No `syncOutbox`** *(refinement made in S0)*. Pending pushes are the `syncMeta` rows with
    `dirty = 1`, so there is one bookkeeping store, not two to keep consistent.
- **Capture at the Dexie layer** *(my call)* via DBCore middleware on the synced tables (`projects`,
  `documents`, `snapshots`, `folders`, `settings` (all keys except the device-local denylist below), `diagrams`, `assets`), never
  `texCache`.
  - Capturing there, not in each repository, means no write path can bypass it. That includes the direct
    `db.*` writes inside `export.ts` import and the cascading deletes in `deleteProject`/`deleteDocument`.
  - The middleware is tiny and always installed. It **always** stamps per-field clocks in `syncMeta` and
    sets `dirty = 1`, even with sync off and on devices that never synced; that costs one extra small
    write per change. Only the push step, which runs only while sync is on, clears `dirty`.
    *(My call, from the review.)* The reason is that a device holding
    old data can come back into a profile. Examples:
    - stop syncing, then link again
    - removed by mistake
    - delete server data, then turn sync on again
    - recover onto a machine that still holds the data

    Because clocks were stamped all along, edits made while away merge correctly instead of either
    reverting the other devices or being dropped. On rejoin, pending pushes are the `syncMeta` rows with
    `dirty = 1`. Records that predate version 2 carry clock 0 (oldest).
  - Writes made while applying remote changes are tagged so they are not re-captured.
  - **Settings sync by denylist** *(refinement made in S0)*. Every `settings` key syncs except the
    device-local ones: `latex.storeEndpoint` and the `panes:*` keys (pane layout is per device). A new
    setting therefore syncs by default and cannot be forgotten.
- **Clocks** *(my call)*: a hybrid logical clock per device (wall time + counter + device id), so a machine
  with a skewed clock cannot permanently win or lose. Every field change and every delete is stamped.
- Deletes leave a **deletion marker** in `syncMeta` instead of vanishing, so other devices learn of them.

### 6.2 Merge rules (client, `persistence/sync/`)
- Merge is **per field**. This applies to `projects` (name, type, folderId, tags, each `metadata` key),
  `documents` (title, content, synopsis, label, status, `{parentId, order}` as one unit, each `metadata`
  key), `folders` (name, order), and each `settings` key as its own record.
- `snapshots` are immutable, so they never conflict.
- `assets` merge as whole records whose blob version is part of the record. Asset blobs never change in
  place, so they don't conflict.
- **Diagram scenes merge element by element** *(my call, from the review)*. Whole-record newest-wins would
  silently drop one side of a drawing edited on two machines, which contradicts §2.
  - Per element `id`, the higher `version` wins, with ties broken by `versionNonce`. `isDeleted` elements
    are kept as markers. This is the same rule Excalidraw's own collaboration uses.
  - The scene's `files` map (embedded images) merges as a union.
  - This is pure JSON logic in `persistence/sync/`. It never imports the Excalidraw package (NFR-01).
  - Both sides' strokes survive, so diagrams need no conflict copy.
  - Remote-apply can't render, so the thumbnail stays the newer side's until the diagram is next opened
    and saved.
- **Settings on joining** *(my call)*: when a device links into an existing profile, the profile's settings
  win over the joining device's (theme, fonts, typography). The device adopts "your papr". After that, settings
  merge per key like any other field.
- Newer clock wins per field.
- **Content conflicts:** if the incoming content wins over a local content edit the other side never saw,
  the local version is first written out as a **conflict copy** (§5: sibling document, sibling typeset
  file, or new note project), created through the repositories. The reverse also holds: if the local
  content wins, the incoming content becomes the conflict copy when it arrives. Only one device creates the
  copy: whichever applies the losing side. Each conflict therefore produces exactly one copy, never one
  per device.
- **Delete vs edit:** a delete only wins over edits it had seen. An edit made concurrently with, or after,
  a delete restores the item. If a surviving document's parent is gone, it moves to the binder root. If
  its project is gone, the project record is restored.
- **Tree moves:** if applying an incoming `{parentId, order}` would create a cycle, the incoming move is
  dropped and the local placement kept. Sibling `order` ties break by id.
- **Asset/diagram blobs:** a record is written locally only after its blob is present in OPFS, so the UI
  never shows a broken reference.

### 6.3 Crypto (client, `src/lib/sync/crypto/`, lazy)
- **Root secret:** 128 random bits, shown as a 12-word recovery phrase. *(My call:* `@scure/bip39`,
  MIT, audited; its English wordlist provides a checksum, so typos are caught.)
- Derived with WebCrypto **HKDF**:
  - `profileId`: the public identifier the server sees.
  - `recoveryAuth`: proves possession of the phrase. The server stores only its hash.
  - `encKey`: AES-256-GCM, for record and blob encryption.
  - `idKey`: HMAC, turning `table:pk` into opaque server-side record keys.
- **Encryption:** each record change and each blob is AES-GCM encrypted with a random 96-bit nonce. The
  record key is bound as associated data, so the server cannot swap records.
- The server sees: profile id, opaque record keys, ciphertext sizes, timestamps, device count, and IPs at
  the transport layer. It sees no names, titles, content or file names. The settings copy says this
  honestly: "The server can see how much you store and when, not what."
- **Link code (PAKE):** a short code (two wordlist words + two digits, ~28 bits) is too weak to encrypt the
  root directly, because the server could guess it offline.
  - Linking therefore runs a **password-authenticated key exchange** (Magic Wormhole-style SPAKE2 or
    CPace) relayed through the server. Only someone typing the code can complete it, and each wrong guess
    burns the code.
  - The exchanged key then encrypts the root secret for the new device.
  - Codes are single-use and expire after 10 minutes. *(My call:* `@noble/curves` + `@noble/hashes`,
    MIT, audited, loaded only during linking.)
- The root secret is stored in `syncState` (IndexedDB). This is the same trust boundary as the documents
  themselves, which are also stored there unencrypted.

### 6.4 Protocol + server (`server/`, new top-level directory)
- **Bun.serve + `bun:sqlite`**, with no other runtime dependency *(my call)*.
  - Config via env: `PORT`, `DB_PATH`, `BLOB_DIR`, `ALLOWED_ORIGINS` (CORS allowlist), `QUOTA_BYTES`,
    `MAX_BLOB_BYTES`, `SERVER_DISK_LIMIT_BYTES`.
  - Blobs go on disk under `BLOB_DIR`, addressed by ciphertext hash. Metadata goes in SQLite.
- **Auth:** per-device random bearer tokens. The server stores their SHA-256.
  - The first device creates the profile with `profileId`, its device token, and the `recoveryAuth` hash.
  - A linked device registers its own token, authorised through the link exchange.
  - Recovery registers a new device by presenting `recoveryAuth`.
- **Endpoints** (versioned `/v1`, shape left to builder):
  - create profile
  - register / list / rename / remove device (device names are encrypted)
  - **push** a batch of `{recordKey, ciphertext}`; the server assigns a per-profile monotonic `seq`
  - **pull** changes since a cursor
  - put / get blob
  - link relay (create channel, post/read PAKE messages, TTL 10 min, one attempt)
  - usage (bytes used / quota)
  - delete profile (wipes everything)
- **Retention:** the server keeps the latest ciphertext per record key (compaction). Deletion markers are
  kept 90 days *(my call)*. A device whose cursor is older than the oldest retained marker does a full
  reconcile instead of an incremental pull. Unreferenced blobs are collected after a grace period.
- **Capacity** (decided with the owner):
  - **Server-wide disk limit** (`SERVER_DISK_LIMIT_BYTES`). Once reached, the server refuses *new* profiles
    with a named "server full" response. Existing profiles keep syncing within their quotas.
  - **Profiles never expire**, so the recovery phrase always works.
  - Per-profile quota defaults to **500 MB** (`QUOTA_BYTES`).
- **Abuse limits** *(my call)*:
  - per-IP rate limits on profile creation and link attempts
  - a per-blob cap (default 100 MB)
  - a small admin CLI (`bun server/admin.ts`) that reports total disk use against the limit, lists profiles
    by size, and deletes one
- **Removing a device** revokes its token. It can no longer push or pull, but it keeps the local copy it
  already has. The UI states this.

### 6.5 Sync engine (client, `src/lib/sync/`, lazy)
- **One syncing tab per device** via Web Locks. Other tabs hear about changes over BroadcastChannel.
- **Schedule** *(my call)*:
  - push about 2 s after the last local change (after the editor's 500 ms debounce)
  - pull on start, on window focus, on the `online` event, and every 60 s while visible
  - exponential backoff on errors
- **Initial upload** (first device) and **initial download** (linked device) run in batches with byte and
  item progress. The linked device then uploads its own pre-existing data (union).
- The service worker already passes cross-origin requests through untouched. Keep sync requests out of
  any cache.
- **Errors are named, never silent (NFR-03):** offline, server unreachable, quota full ("changes stay on
  this device"), **server full** for new profiles ("The sync server is full right now. Your work is safe
  on this device."), profile deleted elsewhere, device removed, code wrong/expired.

### 6.6 Views react to remote changes
- Remote-apply emits a change event (table + ids), also relayed to other tabs:
  - The dashboard reloads its project/folder lists.
  - An open workspace reloads its binder/corkboard data.
- **The open editor:** if it has no unsaved edits, the new content replaces it in place. If it has unsaved
  edits, the local edit stays (it will carry the newer clock) and the incoming content becomes a conflict
  copy. The same applies to the typeset source editor.
- The editor's in-memory copy must never overwrite a remote change it hasn't seen without leaving a
  conflict copy. This is the most likely place for silent loss, so it needs an e2e test.
- **The open diagram canvas** (`ExcalidrawCanvas.svelte` autosaves its in-memory scene 500 ms after a
  change): an incoming scene is merged with the canvas's current elements by the §6.2 rule and pushed in
  through Excalidraw's `updateScene`. The next autosave then writes the merged scene, never a stale one. This
  also needs an e2e test.
- Conflict detection must not rely only on "never pushed": server compaction can hide a pushed edit
  another device never saw. Compare against the clock each field last synced at. *(Left to builder:* the
  exact bookkeeping. Repeated conflicts on the same document should not pile up duplicate copies.)

### 6.7 UI (Design.md additions, production tokens, no sketch skin)
- **CMP-27 Sync button** (SCR-01 dashboard header): `⇅ Sync across devices` while off. Once on, it shows
  the sync state and opens SCR-11.
- **SCR-11 Sync dialog** (modal, focus-trapped, Esc closes). States:
  - off (choose *Turn on sync* or *I have a code*)
  - recovery phrase (show, copy, "I saved it" confirmation)
  - uploading / downloading (progress)
  - link code shown (code in mono, countdown, single use)
  - code entry
  - recovery-phrase entry
  - done
  - every error state from §6.5
- **CMP-28 Sync status** (status bar, beside "saved locally ✓"): `synced ✓` · `n changes waiting` ·
  `offline — saved locally` · `sync error`. Never color alone; counts in `--font-mono`.
- **CMP-29 Devices list** (SCR-09 new **Sync** section): device name (editable), last seen (mono), *this
  device* marker, *Remove*. The section also holds:
  - server endpoint
  - usage vs quota
  - show recovery phrase
  - **Stop syncing on this device** (keeps local data)
  - **Delete synced data from server** (confirmation, wipes the profile for all devices; local copies kept)
- **CMP-30 Link code** (display + entry), with the code entry tolerant of case, spaces and dashes.
- **INT-14 Link a device**, end to end.
- **INT-15 Conflict copy:** the copy appears beside the original (§5) with the `(conflict copy)` suffix, and
  the open editor shows a quiet one-time notice ("Also edited on <device>. That version is saved as
  '<title> (conflict copy)'"). The notice has a button that opens the copy.
- **Copy changes:**
  - "Your documents never leave this device" becomes "Your documents stay on this device. If you turn on
    sync, they travel encrypted to your other devices."
  - The same change goes into the README tagline and the `package.json` description.

### 6.8 Spec changes (cluster S0)
- **DR-013 Cross-device sync** (new): §4 table plus §6 decisions.
- **DR-008:** amended to say single-user sync is DR-013 and does not use Yjs. Multi-user collaboration
  stays deferred, and content stays ProseMirror JSON, so Path B remains open.
- **DR-003:** gains an optional layer 4 (encrypted sync).
- **NFR-07 rewritten.** The sync server is an optional additive service, and local use never requires it.
  - *AC (kept):* with sync off and LaTeX unused, no non-asset network requests.
  - *AC (new):* with sync on, sync requests go only to the configured sync endpoint (LaTeX package fetches
    remain).
- **NFR-08 (new):** sync confidentiality.
  - *AC:* after a sync session, the server's SQLite file and blob directory contain none of the test's
    known titles, content strings or file names.
- **FR-113 rewritten.** "saved locally ✓" stays. No email/password/identity-provider accounts ever. Device
  sync, off by default, is the only remote affordance.
- **§15:** cloud sync leaves "out of scope". Accounts/auth and real-time collaboration stay out.
- **New FR section "O — Cross-device sync"**, each FR with acceptance criteria drawn from §5–§6:
  - FR-140 change tracking
  - FR-141 merge + conflict copies
  - FR-142 encryption + recovery phrase
  - FR-143 device linking
  - FR-144 sync server
  - FR-145 engine + offline queue
  - FR-146 views react to remote changes
  - FR-147 sync UI
- **Other doc updates:**
  - §5 data model (new tables), §6/§7 modules (`persistence/sync/`, `lib/sync/`, `server/`), §13
    traceability, §14 build sequence.
  - `CLAUDE.md`: Quick Context, module layout, Commands (`test:server`), Don'ts.
  - `Deploy.md` §1 and a new sync-server section.
- **Tests:** NFR-07's e2e (`tests/nfr.test.ts`) keeps its sync-off assertion and gains a sync-on variant.

## 7. Testing

- **Unit (Vitest + fake-indexeddb):**
  - capture middleware (every write path, including cascades and import)
  - merge rules as a table of cases, run by syncing two in-memory DBs through a fake transport:
    field-level merge, content conflict → exactly one visible copy (book, typeset and note variants),
    diagram element merge, rejoin after stop, delete-vs-edit restore, cycle drop, clock skew,
    blob-before-record
  - crypto round-trips and associated-data tamper rejection
  - PAKE wrong-code failure
- **Server:** Bun's test runner scoped to `server/` (`bun:sqlite` needs the Bun runtime, so Vitest-on-Node
  can't load it). A new `test:server` script runs `bun test server/`, which never touches the Playwright
  specs. Covered: auth, quotas, rate limits, retention/compaction, link channel single-use + TTL,
  profile deletion.
- **E2E (Playwright, production build)**, using two browser contexts as two devices against a locally
  spawned sync server:
  - link via code → edit on A appears on B
  - both offline, same chapter edited → one `(conflict copy)` beside it on both devices
  - drawing edited on both → both sides' strokes present
  - open canvas receives a remote scene
  - delete on A vs edit on B → item restored
  - open editor receives a remote change
  - stop syncing keeps local data
  - remove device → that device gets the named error
  - NFR-07 (sync off: no requests to the endpoint) and NFR-08 (no plaintext in server storage)
- **Dev smoke** after any worker change, per `CLAUDE.md`, in case the engine uses a worker.

## 8. Build order (one cluster per session, per CLAUDE.md)

- **S0. Spec:** §6.8 edits to `ARCHITECTURE.md`, `Design.md`, `CLAUDE.md`. Commit `spec: cross-device sync (DR-013, FR-140–147, NFR-08)`.
- **S1. Change tracking + merge (FR-140/141):** Dexie v2, middleware, clocks, markers, remote-apply, conflict
  snapshots. Fully local, tested with two in-memory DBs. This is the hardest logic, so it is de-risked first.
- **S2. Sync server (FR-144):** `server/` with all endpoints, quotas, retention, admin CLI, tests.
- **S3. Crypto + linking (FR-142/143):** key derivation, recovery phrase, record/blob encryption, PAKE
  linking, tested against the real server.
- **S4. Engine + live views (FR-145/146):** scheduler, Web Locks, initial upload/download, blobs, offline
  queue, error states, remote-change events into dashboard / workspace / open editor.
- **S5. UI (FR-147):** CMP-27–30, SCR-11, SCR-09 Sync section, status bar, copy changes, e2e flows.
- **S6. Ship:** Deploy.md (VPS + Caddy + systemd + SQLite/blob backups), CI runs server tests, NFR-07/08 audits.

## 9. Left to the builder

- Exact HLC encoding, `syncMeta` shape, batch sizes, endpoint request/response shapes.
- SPAKE2 vs CPace, within the noble libraries.
- Whether to compress before encrypting (CompressionStream).
- How views subscribe to change events (a store, a callback registry, or Dexie `liveQuery`).
- Device-name defaults (e.g. "Firefox on Linux").
- **Post-MVP, list but don't build:** key rotation ("start a fresh sync profile" for a stolen laptop),
  server push notifications (SSE/WebSocket) instead of polling, the optional Syncthing folder mode
  (approach B).
