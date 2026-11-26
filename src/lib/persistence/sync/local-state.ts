import { db } from '../db';
import { readBlob } from '../opfs';
import { EXTERNAL_UNITS, toFieldValues } from './fields';
import { HLC_ZERO } from './hlc';
import { sameState } from './merge';
import type { FieldValue, Hlc, RecordState, SyncMetaRecord, SyncedTable } from './types';

const CURSOR_KEY = 'cursor';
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

/** Records with unpushed changes, in wire format. */
export async function listDirty(limit = 200): Promise<RecordState[]> {
	const metas = await db.syncMeta.where('dirty').equals(1).limit(limit).toArray();
	const states: RecordState[] = [];
	for (const m of metas) {
		const s = await readRecordState(m.table, m.pk);
		if (s) states.push(s);
	}
	return states;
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
			if (content) changes.contentBase = content.clock;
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
