// Transaction-scope helpers shared by apply.ts, conflict-copy.ts and fixups.ts
// (FR-141). Everything here runs INSIDE applyRemoteStates' remote-apply
// transaction, which the capture middleware skips: every row write here also
// writes its syncMeta explicitly. IndexedDB only, never OPFS (an await on a
// non-IDB promise would let the transaction auto-commit early).
import { db } from '../db';
import { plain } from '../snapshot.svelte';
import type { Clock } from './clock';
import { EXTERNAL_UNITS, toFieldValues } from './fields';
import type { Hlc, SyncMetaRecord, SyncedTable } from './types';

export type Row = Record<string, unknown>;
export type Placement = { parentId: string | null; order: number };

export interface TxContext {
	clock: Clock;
	/** Every (table, pk) whose row or meta this apply changed, keyed `table:pk`. */
	changed: Map<string, { table: SyncedTable; pk: string }>;
}

export function markChanged(ctx: TxContext, table: SyncedTable, pk: string): void {
	ctx.changed.set(`${table}:${pk}`, { table, pk });
}

export function getRow(table: SyncedTable, pk: string): Promise<Row | undefined> {
	return db.table<Row, string>(table).get(pk);
}

export function getMeta(table: SyncedTable, pk: string): Promise<SyncMetaRecord | undefined> {
	return db.syncMeta.get([table, pk]);
}

export const isLive = (meta: SyncMetaRecord | undefined): boolean => !meta?.deleted;

/** Write a row (or delete it, for `undefined`) and its meta. */
export async function putRecord(
	ctx: TxContext,
	table: SyncedTable,
	pk: string,
	row: Row | undefined,
	meta: SyncMetaRecord
): Promise<void> {
	// plain(): row values come from the wire (callers), like any repo input.
	if (row) await db.table<Row, string>(table).put(plain(row));
	else await db.table<Row, string>(table).delete(pk);
	await db.syncMeta.put(meta);
	markChanged(ctx, table, pk);
}

/**
 * Write a record a fix-up changed: `units` (or, for `'all'`, every unit incl.
 * the OPFS-held ones: a restore) get one fresh tick, and the meta is dirty so
 * the fix propagates. A live meta keeps its other clocks; a deleted one is
 * replaced (the record is live again).
 */
export async function restampRecord(
	ctx: TxContext,
	table: SyncedTable,
	pk: string,
	row: Row,
	units: string[] | 'all'
): Promise<void> {
	const old = await getMeta(table, pk);
	const tick = ctx.clock.tick();
	const clocks: Record<string, Hlc> = old && isLive(old) ? { ...old.clocks } : {};
	const stamped =
		units === 'all'
			? [...Object.keys(toFieldValues(table, row)), ...(EXTERNAL_UNITS[table] ?? [])]
			: units;
	for (const unit of stamped) clocks[unit] = tick;
	await putRecord(ctx, table, pk, row, {
		table,
		pk,
		clocks,
		...(old?.contentBase !== undefined ? { contentBase: old.contentBase } : {}),
		dirty: 1
	});
}

export function placementOf(row: Row): Placement {
	return {
		parentId: typeof row.parentId === 'string' ? row.parentId : null,
		order: typeof row.order === 'number' ? row.order : 0
	};
}

/** The project's root documents' max order + 1 (0 when none), ignoring `exclude`. */
export async function nextRootOrder(projectId: unknown, exclude: string): Promise<number> {
	if (typeof projectId !== 'string') return 0;
	const docs = await db.documents.where('projectId').equals(projectId).toArray();
	let max = -1;
	for (const d of docs) if (d.parentId === null && d.id !== exclude) max = Math.max(max, d.order);
	return max + 1;
}
