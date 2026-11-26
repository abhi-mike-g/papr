import { db } from '../db';
import { readBlob } from '../opfs';
import { EXTERNAL_UNITS, toFieldValues } from './fields';
import { HLC_ZERO } from './hlc';
import { sameState } from './merge';
import type { FieldValue, Hlc, RecordState, SyncMetaRecord, SyncedTable } from './types';

const CURSOR_KEY = 'cursor';
const EMPTY_SCENE = { scene: { elements: [] as unknown[] }, thumbnail: null };

function clockOf(meta: SyncMetaRecord | undefined, unit: string): Hlc {
	return meta?.clocks[unit] ?? HLC_ZERO;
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

/** This device's full state for one record, in wire format; null when unknown. */
export async function readRecordState(table: SyncedTable, pk: string): Promise<RecordState | null> {
	const meta = await db.syncMeta.get([table, pk]);
	if (meta?.deleted) return { table, pk, fields: {}, deleted: meta.deleted };
	const row: unknown = await db.table(table).get(pk);
	if (!row || typeof row !== 'object') return null;
	const record = row as Record<string, unknown>;

	const fields: Record<string, FieldValue> = {};
	for (const [unit, value] of Object.entries(toFieldValues(table, record))) {
		fields[unit] = { value, clock: clockOf(meta, unit) };
	}
	for (const unit of EXTERNAL_UNITS[table] ?? []) {
		if (table === 'diagrams') {
			fields[unit] = { value: await readScene(record), clock: clockOf(meta, unit) };
		} else if (table === 'assets') {
			const blob =
				typeof record.blobRef === 'string' && record.blobRef
					? await readBlob(record.blobRef)
					: null;
			if (blob) fields[unit] = { value: blob, clock: clockOf(meta, unit) };
		}
	}
	return { table, pk, fields };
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
