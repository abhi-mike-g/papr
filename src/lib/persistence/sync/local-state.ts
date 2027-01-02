import { db } from '../db';
import { readBlob } from '../opfs';
import { openClock } from './clock';
import { EXTERNAL_UNITS, toFieldValues } from './fields';
import { HLC_ZERO } from './hlc';
import { sameState } from './merge';
import type { FieldValue, Hlc, RecordState, SyncMetaRecord, SyncedTable } from './types';

const CURSOR_KEY = 'cursor';
const EPOCH_KEY = 'epoch';
const EMPTY_SCENE = { scene: { elements: [] as unknown[] }, thumbnail: null };

function clockOf(meta: SyncMetaRecord | undefined, unit: string): Hlc {
	return meta && Object.hasOwn(meta.clocks, unit) ? meta.clocks[unit] : HLC_ZERO;
}

async function readScene(record: Record<string, unknown>): Promise<unknown> {
	const sceneBlob =
		typeof record.sceneRef === 'string' && record.sceneRef ? await readBlob(record.sceneRef) : null;
	if (!sceneBlob) return EMPTY_SCENE;
	let scene: unknown;
	try {
		scene = JSON.parse(await sceneBlob.text());
	} catch {
		return EMPTY_SCENE;
	}
	if (typeof scene !== 'object' || scene === null) return EMPTY_SCENE;
	const thumbRef = typeof record.thumbnail === 'string' ? record.thumbnail : '';
	const thumbBlob = thumbRef ? await readBlob(thumbRef) : null;
	return { scene, thumbnail: thumbBlob ? await thumbBlob.text() : null };
}

/**
 * The values of a row's OPFS-held units: a diagram's `scene` (an empty scene when
 * the blob is missing or invalid) and an asset's `blob` (omitted when missing).
 */
export async function readExternalUnits(
	table: SyncedTable,
	row: Record<string, unknown>
): Promise<Record<string, unknown>> {
	if (table === 'diagrams') return { scene: await readScene(row) };
	if (table === 'assets') {
		const blob =
			typeof row.blobRef === 'string' && row.blobRef ? await readBlob(row.blobRef) : null;
		return blob ? { blob } : {};
	}
	return {};
}

/**
 * A record's wire state from its row + meta, with no OPFS access (safe inside a
 * transaction): `external` supplies the OPFS units' values. A unit the meta has
 * a clock for but the row lacks was removed (e.g. a metadata key): it is an
 * `absent` field at that clock, so an older remote value cannot bring it back.
 */
export function stateFromRowAndMeta(
	table: SyncedTable,
	pk: string,
	row: unknown,
	meta: SyncMetaRecord | undefined,
	external: Record<string, unknown> = {}
): RecordState | null {
	if (meta?.deleted) return { table, pk, fields: {}, deleted: meta.deleted };
	if (!row || typeof row !== 'object') return null;
	const units = toFieldValues(table, row);
	const externalUnits = EXTERNAL_UNITS[table] ?? [];
	const fields: Record<string, FieldValue> = {};
	for (const [unit, value] of Object.entries(units)) {
		fields[unit] = { value, clock: clockOf(meta, unit) };
	}
	for (const [unit, clock] of Object.entries(meta?.clocks ?? {})) {
		if (!Object.hasOwn(units, unit) && !externalUnits.includes(unit))
			fields[unit] = { absent: true, clock };
	}
	for (const [unit, value] of Object.entries(external)) {
		fields[unit] = { value, clock: clockOf(meta, unit) };
	}
	return { table, pk, fields };
}

/** This device's full state for one record, in wire format; null when unknown. */
export async function readRecordState(table: SyncedTable, pk: string): Promise<RecordState | null> {
	const meta = await db.syncMeta.get([table, pk]);
	if (meta?.deleted) return stateFromRowAndMeta(table, pk, undefined, meta);
	const row: unknown = await db.table(table).get(pk);
	if (!row || typeof row !== 'object') return null;
	const record = row as Record<string, unknown>;
	return stateFromRowAndMeta(table, pk, record, meta, await readExternalUnits(table, record));
}

export type MetaKey = [table: SyncedTable, pk: string];

/** IndexedDB's order on `[table+pk]` keys (strings compare by code unit, as in JS). */
const isAfter = (a: MetaKey, b: MetaKey): boolean => (a[0] !== b[0] ? a[0] > b[0] : a[1] > b[1]);

/**
 * A live meta whose row is gone — deleted without capture, e.g. by a tab still
 * running pre-sync code — becomes a delete marker (at a fresh tick; `seen` = its
 * clocks), so the deletion is pushed and the meta can clear instead of staying
 * dirty forever. Null when the record has no meta or its row is back.
 * IndexedDB only inside the transaction (syncMeta writes are not captured).
 */
function markOrphan(table: SyncedTable, pk: string): Promise<RecordState | null> {
	return db.transaction('rw', [db.table(table), db.syncMeta, db.syncState], async () => {
		const meta = await db.syncMeta.get([table, pk]);
		if (!meta) return null;
		if (!meta.deleted) {
			if ((await db.table(table).get(pk)) !== undefined) return null;
			const clock = await openClock(
				() =>
					db.syncState
						.get('hlc')
						.then((r) => (typeof r?.value === 'string' ? (r.value as Hlc) : undefined)),
				(h) => db.syncState.put({ key: 'hlc', value: h }).then(() => undefined),
				db.sync
			);
			meta.deleted = { at: clock.tick(), seen: { ...meta.clocks } };
			meta.clocks = {};
			meta.dirty = 1;
			await db.syncMeta.put(meta);
			await clock.flush();
		}
		return stateFromRowAndMeta(table, pk, undefined, meta);
	});
}

/**
 * Records with unpushed changes, in wire format: up to `limit` of them, in
 * `[table+pk]` order, after the key `after` (a page continues after the last
 * record of the one before). Every dirty meta yields a state, so no fixed
 * window of unpushable records can hide the ones behind it.
 */
export async function listDirty(limit = 200, after?: MetaKey): Promise<RecordState[]> {
	// Keys only (cheap): the dirty index lists them in primary-key order.
	let keys = (await db.syncMeta.where('dirty').equals(1).primaryKeys()) as MetaKey[];
	if (after) keys = keys.filter((k) => isAfter(k, after));
	const states: RecordState[] = [];
	for (const [table, pk] of keys.slice(0, limit)) {
		const s = (await readRecordState(table, pk)) ?? (await markOrphan(table, pk));
		if (s) states.push(s);
	}
	return states;
}

/** One document's content, sent in a push whose answer is not known yet. */
export interface SentContent {
	pk: string;
	clock: Hlc;
}

/**
 * Before a push: note the content it carries (`contentSent`), in case its reply never comes.
 * Returns what was newly noted, for `forgetSent` when the server refuses.
 */
export async function noteSent(states: RecordState[]): Promise<SentContent[]> {
	const docs = states.filter((s) => s.table === 'documents' && s.fields.content);
	if (docs.length === 0) return [];
	return db.transaction('rw', db.syncMeta, async () => {
		const noted: SentContent[] = [];
		for (const { table, pk, fields } of docs) {
			const meta = await db.syncMeta.get([table, pk]);
			const sent = meta?.contentSent ?? [];
			const { clock } = fields.content;
			if (!meta || sent.includes(clock)) continue;
			await db.syncMeta.update([table, pk], { contentSent: [...sent, clock] });
			noted.push({ pk, clock });
		}
		return noted;
	});
}

/** The server refused the push, so it stored none of it. Earlier pushes may still be unanswered. */
export async function forgetSent(noted: SentContent[]): Promise<void> {
	if (noted.length === 0) return;
	await db.transaction('rw', db.syncMeta, async () => {
		for (const { pk, clock } of noted) {
			const meta = await db.syncMeta.get(['documents', pk]);
			const left = (meta?.contentSent ?? []).filter((c) => c !== clock);
			await db.syncMeta.update(['documents', pk], {
				contentSent: left.length > 0 ? left : undefined
			});
		}
	});
}

/** Clear dirty on records unchanged since they were read; always advance documents' contentBase. */
export async function markPushed(states: RecordState[]): Promise<void> {
	await db.transaction('rw', db.syncMeta, async () => {
		for (const pushed of states) {
			const meta = await db.syncMeta.get([pushed.table, pushed.pk]);
			if (!meta) continue;
			// Compare against all meta clocks (a unit stamped since the read must block the
			// clear), except external units the read legitimately omitted (missing blob).
			const external = EXTERNAL_UNITS[meta.table] ?? [];
			const current: RecordState = {
				table: meta.table,
				pk: meta.pk,
				fields: Object.fromEntries(
					Object.entries(meta.clocks)
						.filter(([unit]) => unit in pushed.fields || !external.includes(unit))
						.map(([unit, clock]) => [unit, { clock }])
				),
				deleted: meta.deleted
			};
			const changes: Partial<SyncMetaRecord> = {};
			if (sameState(current, pushed)) changes.dirty = 0;
			const content = pushed.table === 'documents' ? pushed.fields.content : undefined;
			if (content) {
				changes.contentBase = content.clock;
				changes.contentSent = undefined; // answered: this is the server's latest
			}
			if (Object.keys(changes).length) await db.syncMeta.update([meta.table, meta.pk], changes);
		}
	});
}

/** Re-upload everything (empty or new server). */
export async function markAllDirty(): Promise<void> {
	await db.syncMeta.toCollection().modify({ dirty: 1 });
}

export async function getCursor(): Promise<number> {
	const row = await db.syncState.get(CURSOR_KEY);
	return typeof row?.value === 'number' ? row.value : 0;
}

export async function setCursor(n: number): Promise<void> {
	await db.syncState.put({ key: CURSOR_KEY, value: n });
}

/** The server history the cursor belongs to (opaque); undefined before the first pull. */
export async function getEpoch(): Promise<string | undefined> {
	const row = await db.syncState.get(EPOCH_KEY);
	return typeof row?.value === 'string' ? row.value : undefined;
}

export async function setEpoch(epoch: string): Promise<void> {
	await db.syncState.put({ key: EPOCH_KEY, value: epoch });
}

/**
 * The server's history was reset: queue every record for upload, and pull from
 * the start. One transaction, or a crash in between would skip the re-upload.
 */
export async function startOver(): Promise<void> {
	await db.transaction('rw', db.syncMeta, db.syncState, async () => {
		await markAllDirty();
		await db.syncState.bulkDelete([CURSOR_KEY, EPOCH_KEY]);
	});
}
