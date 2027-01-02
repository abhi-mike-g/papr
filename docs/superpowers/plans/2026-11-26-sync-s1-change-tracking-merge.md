# Cross-device sync, cluster S0+S1: spec + change tracking & merge — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rewrite the spec for cross-device sync (S0), then build the fully local foundation (S1, FR-140/FR-141).
Every write is stamped with per-field clocks, deletes leave markers, and two devices that exchange
record states converge without losing anything. This is proven by two in-memory devices syncing
through a fake server.

**Architecture:** A Dexie DBCore middleware in `src/lib/persistence/sync/` captures every write to the
synced tables, in the same IndexedDB transaction, into a `syncMeta` table: per-field HLC clocks, a
dirty flag, and delete markers.
- The sync wire unit is the full per-record state (`RecordState`).
- Pure modules merge two states: per-field last-writer-wins, plus a per-device content base for
  conflict copies and element-wise merge for Excalidraw scenes.
- `applyRemoteStates` writes merged results back in one tagged transaction that the middleware skips.
- `syncCycle(transport)` is the pull → apply → conditional-push loop. S2's server and S4's engine plug a
  real transport into it.

No network, no crypto, no UI in this cluster.

**Tech Stack:** TypeScript (strict), Dexie 4.4.4 (DBCore middleware), fake-indexeddb, Vitest. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-26-cross-device-sync-design.md` (approved; read §5, §6.1, §6.2, §6.6, §6.8 before starting).

**Scope:** S0 + S1 only. S2–S6 (server, crypto/linking, engine, UI, ship) get their own plans in later sessions. Per `CLAUDE.md`: stop for review when this cluster is done.

## Global Constraints

- All storage access lives in `src/lib/persistence/` (`bun run check:boundaries` must pass). `persistence/sync/` is inside the boundary.
- Never `localStorage`/`sessionStorage`. Device-local sync state goes in the Dexie `syncState` table.
- `plain()` (from `persistence/snapshot.svelte.ts`) on any value written that may come from callers.
- TypeScript strict, no `any` (use `unknown` + narrowing). Functional style: no classes except Dexie's own `PaprDb`.
- IDs via `crypto.randomUUID()` (use the existing `new*Id()` helpers in `shared/types.ts`).
- Run unit tests with `bun run test` (never bare `bun test`).
- **Synced tables:** `projects`, `documents`, `snapshots`, `folders`, `settings`, `diagrams`, `assets`.
  **Never synced:** `texCache`, `syncState`, `syncMeta`.
- **Device-local settings (never synced):** key `latex.storeEndpoint` and every key starting `panes:`.
- **HLC string format:** `${ms base36, padded to 9}-${counter base36, padded to 4}-${deviceId}`.
  `HLC_ZERO = '000000000-0000-'`. Clocks compare by plain string comparison.
- **Conflict copy titles:** book `"<title> (conflict copy)"`; typeset `"<stem> (conflict copy)<ext>"`
  (e.g. `main (conflict copy).typ`); note project `"<project name> (conflict copy)"`.
- Never await a non-IndexedDB promise (OPFS, `crypto.subtle`, timers) inside a Dexie transaction or the
  middleware's `mutate`. IndexedDB auto-commits, and the write would land outside the transaction.
- Commit per task, messages citing IDs; the pre-commit hook runs boundary + check + lint.

## Review Focus

1. **IDB transaction auto-commit.** An `await` on OPFS inside `applyRemoteStates`' transaction commits it
   early, giving partial writes. Expected: a batch is all-or-nothing. Test in Task 8 (`apply is
   all-or-nothing when a write throws`).
2. **Two tabs on one device.** Both share a `deviceId`. In-memory clocks could mint identical HLCs for
   different values, and the merge would then pick arbitrarily. Expected: clocks unique and increasing
   across tabs. Test in Task 6 (`two PaprDb instances on one database mint distinct increasing clocks`).
3. **Existing users' data (pre-v2).** Records written before this change have no `syncMeta`. Expected: the
   v2 upgrade backfills them, so they sync and merge rather than being skipped. Test in Task 6 (`v2 upgrade
   backfills meta for existing records`).
4. **A document arriving before its project** (pull pages split them). Expected: no crash, no placeholder
   project, and the document shows once its project arrives. Test in Task 8 (`orphan document is stored
   and left alone`).
5. **A device whose clock is far in the future.** Expected: its HLC is adopted. Later local edits still
   order after it and nothing throws. Test in Task 2 (`receive adopts a far-future remote clock`).

---

### Task 1: Spec rewrite (S0)

**Files:**
- Modify: `ARCHITECTURE.md` (§1 thesis line 54/59, §4 DR-003/DR-008 + new DR-013, §5, §6, §7, §9 new section O, FR-113, §10 NFR-07 + new NFR-08, §13, §14, §15)
- Modify: `Design.md` (§4 components, §5 interactions, §6 SCR-01, SCR-09, new SCR-11, §8 change log)
- Modify: `CLAUDE.md` (Quick Context "Target", Persistence tables + new layer 4, Module layout, Don'ts, Future)
- Modify: `docs/superpowers/specs/2026-11-26-cross-device-sync-design.md` (record the two refinements below)

**Interfaces:** Produces the IDs every later task cites. DR-013, FR-140–FR-147, NFR-08, SCR-11, CMP-27–CMP-30, INT-14–INT-15.

- [ ] **Step 1: Write DR-013 "Cross-device sync: encrypted record sync through papr's own server (decided)"** in §4 after DR-012.
  Content comes from design §4 (approaches table, condensed to Decision / Why / Rejected) and §6 headings.
  Amend DR-008 with one sentence: single-user cross-device sync is DR-013 and does not use Yjs; multi-user
  collaboration stays deferred; content stays ProseMirror JSON so Path B remains open. Add "Layer 4,
  optional: encrypted cross-device sync (DR-013)" to DR-003.

- [ ] **Step 2: Data model + modules.**
  - §5 gains two tables:
    - `syncState (key, value)`: device-local, never synced. Keys `deviceId`, `hlc`, `cursor`; later
      clusters add more.
    - `syncMeta ([table+pk], dirty)`: per-record field clocks, content base, delete marker, dirty flag.
  - Record the two refinements here and in the design doc §6.1:
    - **No `syncOutbox`.** Pending pushes are the `syncMeta` rows with `dirty = 1`.
    - **Settings sync by denylist.** Device-local keys are `latex.storeEndpoint` and `panes:*`.
  - §6 and §7 gain `persistence/sync/` (capture, merge, apply, cycle), with `lib/sync/` and `server/`
    noted as arriving in S2–S5.

- [ ] **Step 3: Requirements.**
  - §9: add the section "O — Cross-device sync (DR-013)" with FR-140–FR-147. Each FR gets one *AC* line:
    - **FR-140** Every write to a synced table, through any path (repositories, import, cascades,
      `clear()`), stamps per-field HLC clocks in `syncMeta` and marks the record dirty, whether sync is on
      or off. Deletes leave a marker carrying the clocks it saw; projects also keep their last fields.
      `texCache`, device-local settings, `syncState` and `syncMeta` are never tracked. Writes applied from
      remote are not re-tracked. The v2 upgrade backfills existing records. Clocks stay monotonic across
      tabs and reloads.
    - **FR-141** Two devices exchanging states converge in any delivery order. Fields edited on different
      devices both survive, and the same field resolves to the newer clock. Concurrent content edits
      produce exactly one `(conflict copy)` beside the original: a book sibling, a typeset sibling file,
      or a note project. Drawings merge element-wise. A delete loses to an edit it hadn't seen, restoring
      its project if needed; children of a deleted binder parent move to the root. A move that would
      create a cycle is dropped. A linking device adopts the profile's settings. A record's blob is in
      OPFS before the record appears.
    - **FR-142 to FR-147:** take each AC from design §6.3, §6.4, §6.5, §6.6, §6.7, one line apiece. Include
      the capacity decisions: 500 MB per profile, a server-wide disk limit with "server full", no expiry,
      100 MB per blob, deletion markers kept 90 days.
  - Rewrite **FR-113** as: "saved locally ✓" stays; no email/password/identity-provider accounts ever;
    device sync (DR-013), off by default, is the only remote affordance. *AC:* no sign-in or account UI
    exists, and nothing networked happens for sync until the user turns it on or links a device.
  - Rewrite **NFR-07** per design §6.8 and keep its existing AC. Add **NFR-08** with the AC from design §6.8.
  - §13: one traceability row per new FR.
  - §14: add a block "**Pre-launch — cross-device sync (DR-013), one cluster per line:**" with lines S1–S6
    from design §8.
  - §15: remove "cloud sync" from Out of scope (accounts/auth and real-time collaboration stay); add
    "cross-device sync" to In scope.

- [ ] **Step 4: Design.md.**
  - Add CMP-27–CMP-30 and INT-14–INT-15 from design §6.7, plus SCR-11 "Sync dialog", using the
    SCR template fields: Intent / Entry / Layout / Components / States / Interactions / Data / Satisfies /
    Acceptance / A11y.
  - Add CMP-27 to SCR-01's components and "Sync" to SCR-09's sections.
  - Add a §8 change-log entry.

- [ ] **Step 5: CLAUDE.md.**
  - Target line: optional additive services now include "the encrypted cross-device sync server (DR-013),
    off until the user links a device".
  - Persistence: add the two tables to the schema block and a "Layer 4: optional encrypted sync (DR-013)"
    paragraph.
  - Module layout: `persistence/sync/`, `lib/sync/`, `server/`.
  - Don'ts:
    - Replace the cloud/account line with "Never add accounts, sign-in or third-party identity UI. Device
      sync (DR-013) is the only remote affordance, off by default (FR-113)."
    - Extend the local-first line: "only LaTeX package resolution and user-enabled encrypted sync
      (DR-013) may touch network, and those moments must be visible".
    - Add "Never send unencrypted user data to the sync server (NFR-08)".
    - Add "Never write synced tables outside Dexie. The capture middleware must see every write (FR-140)."
  - Future: point collaboration readers at DR-013 for single-user sync.

- [ ] **Step 6: Verify and commit**

Run: `bun run lint && bun run check`. Expected: both pass (`.md` files are prettier-ignored; the check is that nothing else broke).
```bash
git add ARCHITECTURE.md Design.md CLAUDE.md docs/superpowers/specs/2026-11-26-cross-device-sync-design.md
git commit -m "spec: cross-device sync (DR-013, FR-140–147, NFR-08)"
```

---

### Task 2: Sync types + hybrid logical clock

**Files:**
- Create: `src/lib/persistence/sync/types.ts`
- Create: `src/lib/persistence/sync/hlc.ts`
- Test: `src/lib/persistence/sync/hlc.test.ts`

**Interfaces — Produces** (`types.ts`, used by every later task):
```ts
export type Hlc = string & { __brand: 'Hlc' };
export const SYNCED_TABLES = ['projects', 'documents', 'snapshots', 'folders', 'settings', 'diagrams', 'assets'] as const;
export type SyncedTable = (typeof SYNCED_TABLES)[number];
/** One merge unit's value + the clock of its last write. `absent` = the unit was removed (e.g. a metadata key). */
export interface FieldValue { value?: unknown; absent?: true; clock: Hlc }
/** `seen` = the field clocks the deleting device had; `last` = the record's fields (projects only, for restore). */
export interface DeleteMarker { at: Hlc; seen: Record<string, Hlc>; last?: Record<string, FieldValue> }
/** The sync wire unit: a record's full state. `fields` is {} when `deleted` is set. */
export interface RecordState { table: SyncedTable; pk: string; fields: Record<string, FieldValue>; deleted?: DeleteMarker }
export interface SyncMetaRecord {
  table: SyncedTable; pk: string;
  clocks: Record<string, Hlc>;
  /** documents only: the content clock this device last received from or pushed to the server. */
  contentBase?: Hlc;
  deleted?: DeleteMarker;
  dirty: 0 | 1;
}
export interface SyncStateRecord { key: string; value: unknown }
export interface SyncRuntime { deviceId: string; now: () => number; remoteApplyTx: WeakSet<object> }
```
**Produces** (`hlc.ts`):
`HLC_ZERO: Hlc` · `formatHlc(ms: number, counter: number, deviceId: string): Hlc` · `parseHlc(h: Hlc): { ms: number; counter: number; deviceId: string }` · `tickHlc(last: Hlc, now: number, deviceId: string): Hlc` · `receiveHlc(last: Hlc, remote: Hlc, now: number, deviceId: string): Hlc` · `maxHlc(...hs: Hlc[]): Hlc` · `deviceOfHlc(h: Hlc): string`

- [ ] **Step 1: Write the failing tests** (`hlc.test.ts`)
  - `formats fixed-width and round-trips`: `formatHlc(0, 0, 'd')` → `'000000000-0000-d'`; `parseHlc(formatHlc(1795680000000, 5, 'dev'))` → `{ ms: 1795680000000, counter: 5, deviceId: 'dev' }`.
  - `string order equals time order`: for `ms` 9 → 10 → 36 → 1e12 and counters 0 → 1 → 35 → 36, the formatted strings sort in the same order as the numbers.
  - `tick is strictly increasing when the wall clock stalls or goes back`: `a = tickHlc(HLC_ZERO, 1000, 'd')`, `b = tickHlc(a, 1000, 'd')`, `c = tickHlc(b, 500, 'd')` → `a < b < c` and `parseHlc(c).ms === 1000`.
  - `receive orders after the remote`: `r = formatHlc(5000, 3, 'x')`, `receiveHlc(formatHlc(1000,0,'d'), r, 2000, 'd') > r`.
  - `receive adopts a far-future remote clock` (Review Focus 5): `r = formatHlc(now + 365*86400000, 0, 'x')`. `l = receiveHlc(HLC_ZERO, r, now, 'd')` → `l > r`, and `tickHlc(l, now, 'd') > l`, with no throw.
  - `deviceOfHlc` returns the suffix; `maxHlc()` of none returns `HLC_ZERO`.

- [ ] **Step 2: Run** `bun run test src/lib/persistence/sync/hlc.test.ts`. Expected: FAIL (module not found).

- [ ] **Step 3: Implement `types.ts` and `hlc.ts`** using the standard HLC algorithm.
  - `tick`: `ms = max(now, last.ms)`; counter `last.counter + 1` if `ms === last.ms`, else 0.
  - `receive`: `ms = max(now, last.ms, remote.ms)`; the counter follows whichever of `last`/`remote`
    shares that `ms` (max + 1), else 0.
  - No drift rejection.

- [ ] **Step 4: Run** the same command. Expected: PASS.

- [ ] **Step 5: Commit** `feat: sync clock + state types (FR-140)`

---

### Task 3: Field model (record ⇄ merge units)

**Files:**
- Create: `src/lib/persistence/sync/fields.ts`
- Test: `src/lib/persistence/sync/fields.test.ts`

**Interfaces:**
- Consumes: `SyncedTable` (Task 2); record types from `$lib/shared/types`.
- Produces:
  - `toFieldValues(table: SyncedTable, record: unknown): Record<string, unknown>`: the record's merge
    units, keyed by unit name. Unit names:
    - `projects`: `name`, `type`, `folderId`, `tags`, `createdAt`, `updatedAt`, `metadata.<key>` (one unit per key)
    - `documents`: `projectId`, `title`, `type`, `engine`, `content`, `synopsis`, `label`, `status`,
      `placement` (`{ parentId, order }`), `metadata.<key>`
    - `snapshots`: `documentId`, `content`, `createdAt`, `label`
    - `folders`: `name`, `order`
    - `settings`: `value`
    - `diagrams`: `ownerRef`
    - `assets`: `projectId`, `kind`, `filename`, `meta`

    Units whose value is `undefined` (e.g. `engine` on a chapter) are omitted.
  - `EXTERNAL_UNITS: Partial<Record<SyncedTable, readonly string[]>>` = `{ diagrams: ['scene'], assets: ['blob'] }`.
    These units live in OPFS, not in the IndexedDB row.
  - `fromFieldValues(table: SyncedTable, pk: string, units: Record<string, unknown>): Record<string, unknown>`:
    the IndexedDB row. Derived fields:
    - `diagrams`: `{ id, ownerRef, sceneRef: '', thumbnail: '', updatedAt: Date.now() }`. Apply fills the refs.
    - `assets`: `blobRef: \`assets/${projectId}/${pk}\``.
    - `settings`: `{ key: pk, value }`.
    - `metadata.<key>` units fold back into `metadata`. `metadata` is omitted on documents when it has no keys.
  - `primaryKeyOf(table: SyncedTable, record: unknown): string`: `key` for settings, `id` otherwise.
  - `isSyncedSettingKey(key: string): boolean`: false for `latex.storeEndpoint` and `panes:*`.
  - `unitsEqual(a: unknown, b: unknown): boolean`: `JSON.stringify` equality. A false "changed" result
    from key order is harmless (it only marks a record dirty).

- [ ] **Step 1: Write the failing tests**
  - `round-trips every table`: for one sample record per table (book chapter with `metadata.corkboard`,
    typeset file with `engine`, project with `metadata.labels` + `metadata.pageSetup`, setting, folder,
    snapshot, asset, diagram), `fromFieldValues(t, pk, toFieldValues(t, r))` deep-equals `r`. Diagrams and
    assets are compared minus `sceneRef`/`thumbnail`/`updatedAt` and minus `blobRef` respectively.
  - `placement is one unit`: a document's units contain `placement: { parentId: null, order: 3 }` and no
    `parentId`/`order` keys.
  - `metadata splits per key`: a project with `metadata: { labels: [...], pageSetup: {...} }` has units
    `metadata.labels` and `metadata.pageSetup`.
  - `device-local settings are not synced`: `isSyncedSettingKey('latex.storeEndpoint') === false`,
    `isSyncedSettingKey('panes:abc') === false`, and `isSyncedSettingKey('theme') === true`; also true
    for `'layout:abc'`, `'editor.fontSize'` and `'vim'`.

- [ ] **Step 2: Run** `bun run test src/lib/persistence/sync/fields.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `fields.ts`** with one small table-specific mapping per table.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: sync field model per table (FR-140)`

---

### Task 4: Scene merge (pure)

**Files:**
- Create: `src/lib/persistence/sync/scene-merge.ts`
- Test: `src/lib/persistence/sync/scene-merge.test.ts`

**Interfaces — Produces:**
```ts
export interface SceneElement { id: string; version: number; versionNonce: number; isDeleted?: boolean; [k: string]: unknown }
export interface SceneJson { elements: SceneElement[]; appState?: Record<string, unknown>; files?: Record<string, unknown>; [k: string]: unknown }
/** The diagrams `scene` unit: the serialized scene (excalidraw-host serializeAsJSON) + its SVG thumbnail text. */
export interface SceneValue { scene: SceneJson; thumbnail: string | null }
export function mergeScenes(a: SceneValue, aClock: Hlc, b: SceneValue, bClock: Hlc): SceneValue
```
Rules:
- Per element `id`, the higher `version` wins. On equal `version`, the lower `versionNonce` wins
  (Excalidraw's own reconcile rule). `isDeleted` elements are kept.
- `files`: union by key.
- `appState`, the top-level non-element keys, and `thumbnail` come from the side with the higher clock.
- Element order: the newer side's array order (with winners substituted), then the older side's
  elements that the newer side lacks, in their original relative order.

- [ ] **Step 1: Write the failing tests**
  - `keeps strokes from both sides`: a has elements `{x v1}`, b has `{y v1}` → merged ids `[...]` contain both x and y.
  - `higher version wins per element`: a `{x v3 color:red}`, b `{x v2 color:blue}` → x is red whatever the argument order.
  - `equal version: lower versionNonce wins`, in both argument orders.
  - `deleted elements are kept as markers`: a `{x v4 isDeleted:true}`, b `{x v3}` → x has `isDeleted: true`.
  - `files union, appState + thumbnail from the newer clock`.
  - `commutative`: `mergeScenes(a,ca,b,cb)` deep-equals `mergeScenes(b,cb,a,ca)`.
  - `idempotent`: `mergeScenes(m,c,m,c)` equals `m`.

- [ ] **Step 2: Run** `bun run test src/lib/persistence/sync/scene-merge.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `mergeScenes`.** Pure, and never imports `@excalidraw/excalidraw` (NFR-01).
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: element-wise diagram scene merge (FR-141)`

---

### Task 5: Record merge (pure)

**Files:**
- Create: `src/lib/persistence/sync/merge.ts`
- Test: `src/lib/persistence/sync/merge.test.ts`

**Interfaces:**
- Consumes: `RecordState`, `FieldValue`, `DeleteMarker`, `Hlc`, `HLC_ZERO` (Task 2); `unitsEqual` (Task 3); `mergeScenes`, `SceneValue` (Task 4).
- Produces:
```ts
export interface MergeOptions { /** documents: this device's contentBase */ contentBase?: Hlc; /** settings on join: remote wins */ preferRemote?: boolean }
export interface MergeOutcome {
  state: RecordState;
  /** documents.content edited concurrently on both sides: the losing value, kept as a conflict copy. */
  loser?: { value: unknown; clock: Hlc; side: 'local' | 'remote' };
  /** units whose merged value differs from BOTH inputs (scene unions) — the caller must stamp a fresh clock. */
  restamp: string[];
}
export function mergeStates(local: RecordState | null, remote: RecordState, opts?: MergeOptions): MergeOutcome
export function survivesDelete(live: RecordState, marker: DeleteMarker): boolean
export function sameState(a: RecordState, b: RecordState): boolean   // compares clocks + deleted marker, not values
```
Rules (design §6.2, refined):
- `local === null` → remote.
- `preferRemote` → remote, unchanged.
- **Both deleted** → one marker: `at` = max; `seen` = per-unit max; `last` = from the marker with the greater `at`.
- **One deleted:** `survivesDelete(live, marker)` is true iff some unit `u` has
  `live.fields[u].clock > (marker.seen[u] ?? HLC_ZERO)`. Survives → the live state. Otherwise → the marker.
- **Both live:** for each unit, the higher clock wins. Equal clocks mean the same write.
- **Exceptions:**
  - `diagrams.scene`: when clocks differ, value = `mergeScenes(...)` and clock = the higher. If the merged
    value differs from both inputs (`unitsEqual`), list `scene` in `restamp`.
  - `documents.content`, with `L`/`R` the local/remote clocks and `B = opts.contentBase ?? HLC_ZERO`:
    - `R === L` → same.
    - `L === B` → take remote (local unchanged since last sync).
    - `R === B` → keep local.
    - Otherwise concurrent → the higher clock wins and `loser` = the other side's value, clock and side.

- [ ] **Step 1: Write the failing tests**
  - `different units both survive`: local `title@t2, status@t1`, remote `title@t1, status@t3` → `title` local, `status` remote.
  - `same unit: newer clock wins`, in both argument orders.
  - `absent unit (removed metadata key) wins when newer`: remote `metadata.x: { absent: true, clock: t5 }` over local `metadata.x@t2` → merged `absent`.
  - `content: local unchanged since base → remote, no loser`: L = B = t1, R = t4.
  - `content: remote unchanged since base → local, no loser`: R = B = t1, L = t4.
  - `content: concurrent → newer wins, older is loser`: B = t1, L = t3, R = t4 → content R, `loser.side === 'local'`, `loser.clock === t3`. With L = t5 → content L, `loser.side === 'remote'`.
  - `delete wins over edits it saw`: live `title@t2`, marker `seen: { title: t2 }` → deleted.
  - `edit the deleter never saw survives`: live `content@t6`, marker `seen: { content: t2 }` → live.
  - `a unit the deleter never had survives`: live `metadata.new@t1`, marker seen without that key → live.
  - `two markers merge`: `seen` per-unit max, `last` from the later `at`.
  - `scene union that differs from both inputs is listed in restamp`.
  - `preferRemote returns remote even when local is newer`.
  - `merge is commutative and idempotent on clocks`: a fixed table of ~20 generated (local, remote) pairs
    (live/live, live/deleted, deleted/deleted, no `contentBase`). `sameState(merge(a,b).state,
    merge(b,a).state)` holds, and `sameState(merge(m,m).state, m)` holds.

- [ ] **Step 2: Run** `bun run test src/lib/persistence/sync/merge.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `merge.ts`.** It is pure: no Dexie, no OPFS.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: per-field record merge + delete markers (FR-141)`

---

### Task 6: Dexie v2 + capture middleware

**Files:**
- Create: `src/lib/persistence/sync/capture.ts` (middleware + `freshMeta`)
- Modify: `src/lib/persistence/db.ts` (version 2, `sync` runtime, `use`, `on('ready')`)
- Test: `src/lib/persistence/sync/capture.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 3.
- Produces:
  - `PaprDb` gains:
    - `syncMeta!: Table<SyncMetaRecord, [string, string]>`
    - `syncState!: Table<SyncStateRecord, string>`
    - `readonly sync: SyncRuntime`, whose `deviceId` is loaded/created in `on('ready')` under syncState
      key `deviceId`
  - Version 2 stores: `{ syncState: 'key', syncMeta: '[table+pk], dirty' }`. Its `.upgrade()` backfills a
    meta row for every existing record of every synced table (settings filtered by `isSyncedSettingKey`).
    Each row gets all units, `EXTERNAL_UNITS` included, at `HLC_ZERO`; documents also get
    `contentBase: HLC_ZERO`; every row gets `dirty: 1`.
  - `createCaptureMiddleware(runtime: SyncRuntime): Middleware<DBCore>` (stack `'dbcore'`), registered in
    the `PaprDb` constructor via `this.use(...)`.
  - `markRemoteApply(tx: Transaction): void`: adds `tx.idbtrans` to `runtime.remoteApplyTx`.
  - `freshMeta(table: SyncedTable, pk: string, units: Record<string, unknown>, clock: Hlc): SyncMetaRecord`:
    all units (plus external ones) at `clock`, `dirty: 1`. Apply's conflict copies and restores use it.
  - `nextClockInTx(getHlc: () => Promise<Hlc | undefined>, putHlc: (h: Hlc) => Promise<void>, runtime): Promise<() => Hlc>`:
    loads the persisted `hlc` once per transaction and returns a ticker that persists the final value.

Middleware behaviour:
- **`transaction(stores, mode)`:** when `mode === 'readwrite'` and `stores` includes a synced table,
  append `syncMeta` and `syncState`.
- **`mutate(req)` pass-through cases:** not a synced table; `req.trans` in `runtime.remoteApplyTx`;
  `req.trans.mode === 'versionchange'`; a settings key that fails `isSyncedSettingKey`.
- **Otherwise:**
  1. Resolve keys. Use `req.keys`, or extract them from `values` via `primaryKeyOf`. For `deleteRange`,
     query keys in range first.
  2. `getMany` the old rows and their meta.
  3. Run the downlevel mutate.
  4. Load the clock once.
  5. For each record, tick once and update meta:
     - **put/add:** stamp each unit where `!unitsEqual(old, new)`. A unit present before and missing
       now counts as `absent`. On `diagrams`, stamp `scene` on every put; on `add`, stamp external units.
       If `content` changed it gets the clock (`contentBase` untouched). Set `dirty = 1` and clear
       `deleted`.
     - **delete:** `deleted = { at, seen: meta.clocks, last }`, where `last` (projects only) holds the
       old row's units with their clocks. Then `clocks = {}` and `dirty = 1`.
  6. Write the meta rows and the clock. Never await anything non-IDB.

  If `req.trans !== tx.idbtrans` for the remote-apply tag in Dexie 4.4.4, tag via `Dexie.currentTransaction` inside `mutate` instead. The test below decides which.

- [ ] **Step 1: Write the failing tests** (`capture.test.ts`, singleton `db`, OPFS mocked as in `blob-repos.test.ts`; `beforeEach` clears all tables)
  - `createProject stamps every unit and marks dirty`: meta for the project has clocks for `name`, `type`, `folderId`, `tags`, `createdAt`, `updatedAt`, all equal, `dirty: 1`.
  - `updateProjectMetadata stamps only the changed key`: after `updateProjectMetadata(id, { pageSetup })`,
    only `metadata.pageSetup` and `updatedAt` have a newer clock than `name`.
  - `saveContent stamps content only` (`contentBase` unchanged).
  - `moveDocument stamps placement` on every renumbered sibling.
  - `deleteDocument leaves markers for the doc, its descendants and their snapshots`: each `seen` equals
    the clocks before the delete and `fields` is gone.
  - `deleteProject marker keeps last fields`: `deleted.last.name.value === 'P'`.
  - `deleteFolder stamps folderId on its projects`: `modify()` is covered.
  - `clear() leaves markers for every row` (`deleteRange` path).
  - `direct table writes are captured`: `db.documents.bulkAdd([...])`, the path `importProjectZip` uses, → meta for each row.
  - `device-local settings and texCache are never captured`: `setSetting('panes:x', …)`,
    `setSetting('latex.storeEndpoint', …)` and a `texCache` put → no meta. `setSetting('theme', 'dark')` → meta.
  - `unchanged put stamps nothing`: `updateDocument(id, { title: sameTitle })` leaves clocks as they were.
  - `remote-apply writes are not captured`: inside `db.transaction('rw', [db.documents, db.syncMeta, db.syncState], tx => { markRemoteApply(tx); return db.documents.put(doc) })`, no meta change.
  - `two PaprDb instances on one database mint distinct increasing clocks` (Review Focus 2): `new PaprDb('papr-tabs')` twice, interleaved `put`s → every stamped clock distinct, increasing in write order.
  - `v2 upgrade backfills meta for existing records` (Review Focus 3):
    1. Open a raw Dexie at version 1 with the v1 schema under name `papr-upgrade`.
    2. Add a project, a document and settings `theme` + `panes:x`, then close.
    3. Open `new PaprDb('papr-upgrade')`.
    4. Expect meta for the project, the document (`contentBase: HLC_ZERO`) and `theme`, but not `panes:x`;
       all `dirty: 1`.
  - `clock persists across reopen`: close and reopen the db; the next stamped clock is greater than the last one before close.

- [ ] **Step 2: Run** `bun run test src/lib/persistence/sync/capture.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `capture.ts` and the `db.ts` changes. Never edit the version 1 block (db.ts rule).
- [ ] **Step 4: Run** the new tests, then the whole suite: `bun run test`. Expected: all PASS, existing persistence tests included (the middleware must not change repo behaviour).
- [ ] **Step 5: Commit** `feat: change capture middleware + Dexie v2 (FR-140)`

---

### Task 7: Local state read side (push input)

**Files:**
- Create: `src/lib/persistence/sync/local-state.ts`
- Modify: `src/lib/persistence/diagram-repo.ts` (`saveScene`: after the put, delete the previous record's `sceneRef`/`thumbnail` blobs when they differ from the fixed `diagrams/<id>/scene` / `thumbnail` paths)
- Test: `src/lib/persistence/sync/local-state.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 3, 6; `sameState` (Task 5); `readBlob` from `../opfs`.
- Produces:
  - `readRecordState(table: SyncedTable, pk: string): Promise<RecordState | null>`:
    - Live row: units from `toFieldValues` with meta clocks (`HLC_ZERO` if missing).
    - `diagrams`: `scene` = `{ scene: JSON.parse(sceneRef blob text), thumbnail: thumbnail blob text | null }`.
    - `assets`: `blob` = the OPFS Blob.
    - Deleted: `{ fields: {}, deleted }`.
    - Unknown: `null`.
  - `listDirty(limit = 200): Promise<RecordState[]>`
  - `markPushed(states: RecordState[]): Promise<void>`. In one transaction, for each state:
    - If its meta clocks + `deleted` still match the state (`sameState`), set `dirty = 0`.
    - Always set `contentBase` to the pushed `content` clock.
  - `markAllDirty(): Promise<void>`, for re-uploading to an empty/new server.
  - `getCursor(): Promise<number>` / `setCursor(n: number): Promise<void>` (syncState key `cursor`, default 0).

- [ ] **Step 1: Write the failing tests**
  - `reads a live document with its clocks`.
  - `reads a diagram scene and thumbnail from OPFS`: after `saveScene`, `fields.scene.value.scene.elements` equals the saved elements and `thumbnail` equals the SVG text.
  - `reads an asset blob`.
  - `reads a deleted record as a marker`.
  - `listDirty returns dirty records only, up to limit`.
  - `markPushed clears dirty unless the record changed meanwhile`:
    1. Read a state.
    2. `saveContent` again.
    3. `markPushed([state])` → still dirty, and `contentBase` equals the pushed clock.
  - `saveScene removes a superseded versioned scene blob`: set a diagram record's `sceneRef` to `diagrams/<id>/scene-x` with a blob there, call `saveScene` for it → the OPFS `memory` map no longer has `diagrams/<id>/scene-x`, and has `diagrams/<id>/scene`.

- [ ] **Step 2: Run** `bun run test src/lib/persistence/sync/local-state.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `local-state.ts`, plus the `saveScene` cleanup.
- [ ] **Step 4: Run** the same command, then `bun run test src/lib/persistence/diagram-repo.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: dirty-state read side for sync push (FR-140)`

---

### Task 8: Apply remote states (merge, conflict copies, fix-ups)

**Files:**
- Create: `src/lib/persistence/sync/apply.ts`
- Create: `src/lib/persistence/sync/conflict-copy.ts`
- Create: `src/lib/persistence/sync/fixups.ts`
- Modify: `src/lib/shared/types.ts`. Add `ConflictOrigin { documentId: DocumentId; clock: string; deviceId: string; at: number }` and `conflictOf?: ConflictOrigin` on `DocumentMetadata`; project copies use `metadata.conflictOf`.
- Test: `src/lib/persistence/sync/apply.test.ts`

**Interfaces:**
- Consumes: Tasks 2–7; `collectEmbedIds` from `$lib/shared/pm-embeds`; `writeBlob`/`deleteBlob`/`deleteTree` from `../opfs`.
- Produces:
```ts
export interface ApplyOptions { preferRemoteSettings?: boolean }
export interface ConflictCopyRef { table: 'documents' | 'projects'; pk: string; of: string }
export interface ApplyResult { changed: { table: SyncedTable; pk: string }[]; conflictCopies: ConflictCopyRef[]; deferred: RecordState[] }
export function applyRemoteStates(states: RecordState[], opts?: ApplyOptions): Promise<ApplyResult>
```
**Phase A**, outside any transaction, for `diagrams` and `assets` states only:
- Diagrams: read the local state and merge.
  - If the merged scene differs from local, write it to `diagrams/<id>/scene-<clock>` and the
    thumbnail to `diagrams/<id>/thumbnail-<clock>`.
  - Remember the local `scene` clock observed.
- Assets: write the incoming blob to `assets/<projectId>/<id>` if absent.

**Phase B**, one `db.transaction('rw', [all synced tables, syncMeta, syncState])` with `markRemoteApply(tx)`:
- Receive every incoming clock into the HLC.
- For each state, `mergeStates(localState, remote, { contentBase, preferRemote })`. Settings use
  `preferRemote` when `opts.preferRemoteSettings`.
- A diagram whose local `scene` clock changed since Phase A goes to `deferred` (skipped).
- `loser` → `createConflictCopy`. Dedupe on `metadata.conflictOf.{documentId, clock}`. Placement by
  the owning project's type:
  - `book`, or unknown/orphan: sibling document at `order + 0.5`.
  - `typst`/`latex`: sibling file renamed `<stem> (conflict copy)<ext>`.
  - `note`: a new note project with its one document, same folder, tags and metadata.

  Every copy is written with `freshMeta` (`dirty: 1`).
- `restamp` units get a fresh tick.
- Then `fixups.ts`, every fix-up re-stamped with a fresh tick and marked dirty:
  - **F1:** a live document whose project is deleted (locally or in this batch) → restore the project from
    `deleted.last`. With no `last`, leave the document alone.
  - **F2:** a live document whose `placement.parentId` is a deleted document → `{ parentId: null, order: max root order + 1 }`.
  - **F3:** a live project whose `folderId` is a deleted folder → `folderId: null`.
  - **F4:** an incoming placement that would create a cycle → keep the local placement.
  - **F5:** a diagram marker whose `ownerRef` is not a project id but is an embed id referenced by a live
    document (after merge) → refuse the marker and keep the local record.
- **Write.** Live → `fromFieldValues` row (diagrams get the refs from Phase A, or keep their existing ones).
  Deleted → delete the row. Meta → merged clocks and `deleted`; documents get
  `contentBase` = the remote content clock when the remote has content; `dirty = sameState(merged, remote) ? 0 : 1`.

**After commit:**
- Delete OPFS blobs of deleted diagrams/assets.
- Delete Phase-A blobs of deferred diagrams.
- Delete superseded versioned scene blobs.

- [ ] **Step 1: Write the failing tests** (`apply.test.ts`; states are built by hand with `formatHlc`, and the local side is created through repos)
  - `applies a new remote project + document`: rows exist, meta `dirty: 0`.
  - `merges per field and marks dirty when the merge differs from remote`.
  - `book: concurrent content → one sibling conflict copy`:
    - Title is `Chapter 3 (conflict copy)`, the content is the loser, `metadata.conflictOf.clock` is the
      loser clock, the order sits between the original and the next sibling, `dirty: 1`.
    - Applying the same state again creates no second copy.
  - `typst: conflict copy is a sibling file main (conflict copy).typ`, and the original keeps title `main.typ`.
  - `note: conflict copy is a new note project` named `"<name> (conflict copy)"`, in the same folder with the same tags.
  - `remote delete marker deletes the row`, and blobs are removed after commit for an asset marker.
  - `edit the deleter never saw survives the marker`, and the meta stays dirty so it propagates back.
  - `F1: surviving document restores its deleted project from last`.
  - `orphan document is stored and left alone` (Review Focus 4): a document for an unknown project
    applies with no project created. Applying the project afterwards makes `listDocumentsByProject` return it.
  - `F2: child of a deleted binder folder moves to root`.
  - `F3: project in a deleted dashboard folder gets folderId null`.
  - `F4: cyclic move is dropped`: local A under B; incoming B under A → A stays under B, B stays where it was locally.
  - `F5: GC marker for a referenced embed diagram is refused`.
  - `settings on join: remote wins with preferRemoteSettings`, and with the option off the newer clock wins.
  - `asset blob is in OPFS before its record`: the OPFS mock records write order; the blob key precedes
    the record's appearance (assert inside a `writeBlob` spy that `db.assets.get(id)` is undefined).
  - `diagram scenes merge and write a versioned scene`: the record's `sceneRef` ends `scene-<clock>` and
    the blob holds both sides' elements.
  - `diagram changed locally during apply is deferred`: a `writeBlob` spy calls `saveScene` mid-phase-A
    → the result has that state in `deferred` and its Phase-A blob is deleted.
  - `apply is all-or-nothing when a write throws` (Review Focus 1): a batch of 3 NEW documents; a
    `db.documents.hook('creating')` throws for the third id → `applyRejects`, and none of the three rows or
    metas exist.
  - `later local edit orders after applied remote clocks`: after applying a state stamped 1 h in the
    future, `saveContent` produces a clock greater than it.

- [ ] **Step 2: Run** `bun run test src/lib/persistence/sync/apply.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `conflict-copy.ts`, `fixups.ts`, `apply.ts`, and the `shared/types.ts` addition.
- [ ] **Step 4: Run** the same command, then `bun run test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: apply remote states, conflict copies, fix-ups (FR-141)`

---

### Task 9: Sync cycle + two-device convergence

**Files:**
- Create: `src/lib/persistence/sync/cycle.ts`
- Create: `src/lib/persistence/sync/test-harness.ts` (test-only helpers; imported only by `*.test.ts`)
- Test: `src/lib/persistence/sync/two-device.test.ts`

**Interfaces:**
- Consumes: Tasks 7, 8.
- Produces (`cycle.ts`, which S2/S4 build on, so keep the names):
```ts
export interface PullPage { states: RecordState[]; cursor: number; more: boolean }
export interface SyncTransport {
  pull(since: number): Promise<PullPage>;
  /** Rejected as 'stale' when any pushed record changed on the server after baseCursor. */
  push(states: RecordState[], baseCursor: number): Promise<{ ok: true } | { ok: false; reason: 'stale' }>;
}
export interface CycleResult { pulled: number; pushed: number; conflictCopies: ConflictCopyRef[]; changed: { table: SyncedTable; pk: string }[] }
export function syncCycle(transport: SyncTransport, opts?: ApplyOptions & { maxRounds?: number }): Promise<CycleResult>
```
Cycle steps (`maxRounds` default 5):
1. Pull every page since the cursor and `applyRemoteStates` each one. Retry `deferred` up to 3 times;
   if still deferred, throw `SyncDeferredError` without saving that page's cursor. Otherwise
   `setCursor(page.cursor)`.
2. Push `listDirty()` batches with `baseCursor` = the cursor. `ok` → `markPushed`. `stale` → next round.

The cursor advances only by pulling, never from a push result.

Produces (`test-harness.ts`):
- `createFakeServer(): FakeServer`. In memory: `Map<\`${table}:${pk}\`, { seq, state }>`, a global seq,
  pages of 50, and stale detection per the `SyncTransport` contract. States are cloned on the way in and
  out (Blobs may be shared). `transport(): SyncTransport`; `wipe(): void`.
- `loadDevice(name: string): Promise<Device>`:
  - Calls `vi.resetModules()`.
  - `vi.doMock`s `../db`, returning `{ ...orig, db: new orig.PaprDb(\`papr-${name}\`) }`.
  - `vi.doMock`s `../opfs` with a per-device `Map`.
  - Dynamically imports the repos and sync modules.
  - `Device` = `{ db, opfs, projects, documents, snapshots, folders, settings, diagrams, assets, cycle, local, setNow(fn) }`
    (module namespaces). `setNow` sets `db.sync.now`.

- [ ] **Step 1: Write the failing tests** (`two-device.test.ts`; each test has a fresh server plus devices `A`, `B`, and `C` where needed)
  - `a second device receives everything`: A creates a book with 3 chapters, a snapshot, a folder and a
    theme setting; `syncCycle(A)`, `syncCycle(B)` → B's rows deep-equal A's. That includes
    `panes:*`/`latex.storeEndpoint`: A sets them, and B still lacks them.
  - `edits on different fields both survive`: A renames chapter, B sets status; cycles A, B, A → both devices have the new title and new status.
  - `concurrent chapter edits → exactly one conflict copy, on both devices`: both offline edit the same
    chapter's content; cycles A, B, A, B → each device has the original (newer content) and exactly one
    `(conflict copy)` (older content). The same holds for a `typst` project (`main (conflict copy).typ`)
    and a `note` project (one `(conflict copy)` project on each device).
  - `drawing edited on both machines keeps both sides' strokes`: standalone diagram; A adds element x, B adds y → both devices' scene has x and y.
  - `delete vs edit: the edit restores the project`: A deletes project P; B (offline) edits chapter 2 of P → after cycles both devices have P with chapter 2 (B's content). Chapters B didn't edit stay deleted on both.
  - `clock skew: an edit made after seeing a change wins even with a slow wall clock`: B's `setNow` is 1 h behind; B pulls A's title, renames → after cycles both have B's title.
  - `rejoin after a long offline stretch loses nothing`: B stops cycling while both edit different
    projects for many writes → resuming converges with every edit present and no conflict copies.
  - `server wiped: re-upload converges without duplicates`: `server.wipe()`; both `markAllDirty()` +
    `setCursor(0)`; cycles → identical data, no conflict copies, no duplicated records.
  - `stale push pulls then retries`: A and B both edit, B pushes first; A's cycle returns `pushed > 0` after one stale round.
  - `three devices converge in any order`: random sequence (seeded) of 30 repo operations across A/B/C
    interleaved with cycles, then cycles until quiet. All three devices' synced tables are equal, and
    every content string ever typed exists in some document or conflict copy.

- [ ] **Step 2: Run** `bun run test src/lib/persistence/sync/two-device.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `cycle.ts` and `test-harness.ts`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: sync cycle + two-device convergence tests (FR-140, FR-141)`

---

### Task 10: Cluster verification + stop for review

**Files:** none new.

- [ ] **Step 1:** `bun run test`. Expected: all PASS (paste the summary line).
- [ ] **Step 2:** `bun run check && bun run lint && bun run check:boundaries`. Expected: 0 errors, Prettier clean, "✓ persistence boundary OK".
- [ ] **Step 3:** `bun run build`. Expected: succeeds. The export worker must not pick up the middleware
  (memory: keep Dexie out of worker graphs). If the build fails, check that no worker imports `db.ts`.
- [ ] **Step 4:** `env -u LD_LIBRARY_PATH bun run test:e2e`. Expected: the existing suite still passes
  (the middleware sits under every write; this catches DataCloneError-style regressions only e2e sees).
  Report failures verbatim.
- [ ] **Step 5:** Summarize by FR ID (FR-140, FR-141 built; DR-013 / FR-142–147 / NFR-08 specified). List
  the follow-ups below, then **stop**. Do not start S2.

**Follow-ups to list for later clusters (do not build now):**
- **S4:** the editor and typeset source editor must pass the content clock they loaded to `saveContent`,
  so a save based on stale content becomes a conflict copy instead of silently winning. This is a
  conditional-save primitive in `document-repo`. The open Excalidraw canvas must merge incoming scenes
  via `updateScene`.
- **S2:** the server's push must implement the `SyncTransport` stale rule exactly. Its pull pages map to `PullPage`.
- **S3:** encode `RecordState` (incl. `absent`, Blob units) before encryption; `FieldValue.absent` must survive the round trip.
