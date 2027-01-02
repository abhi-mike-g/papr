// Pure syncMeta bookkeeping for the capture middleware (FR-140, design §6.1):
// given a record's old row, new row and old meta, compute its new meta. No
// storage access here — capture.ts runs these inside the write's transaction.
import {
	EXTERNAL_UNITS,
	isSyncedSettingKey,
	primaryKeyOf,
	toFieldValues,
	unitsEqual
} from './fields';
import { HLC_ZERO } from './hlc';
import type { DeleteMarker, FieldValue, Hlc, SyncMetaRecord, SyncedTable } from './types';

/** What push and apply know about a document's content on the server: everyone else carries it over untouched. */
export function keepServerView(
	old: SyncMetaRecord | undefined
): Pick<SyncMetaRecord, 'contentBase' | 'contentSent'> {
	return {
		...(old?.contentBase === undefined ? {} : { contentBase: old.contentBase }),
		...(old?.contentSent === undefined ? {} : { contentSent: old.contentSent })
	};
}

/** Meta for a record that is new as a whole: every unit (plus external ones) at `clock`, dirty. */
export function freshMeta(
	table: SyncedTable,
	pk: string,
	units: Record<string, unknown>,
	clock: Hlc
): SyncMetaRecord {
	const clocks: Record<string, Hlc> = {};
	for (const unit of [...Object.keys(units), ...(EXTERNAL_UNITS[table] ?? [])])
		clocks[unit] = clock;
	return { table, pk, clocks, dirty: 1 };
}

/**
 * The units a put/add changes. A unit present before and missing now counts
 * (it became `absent`). `fresh` = no live predecessor (first write or
 * re-creation after a delete): everything, external units included. On
 * `diagrams` the scene lives in OPFS and every put is a scene save, so
 * `scene` is always stamped.
 */
export function changedUnits(
	table: SyncedTable,
	prev: unknown,
	next: unknown,
	opts: { fresh: boolean; add: boolean }
): string[] {
	const nextUnits = toFieldValues(table, next);
	const prevUnits = opts.fresh ? {} : toFieldValues(table, prev);
	const changed = new Set<string>();
	for (const unit of new Set([...Object.keys(prevUnits), ...Object.keys(nextUnits)]))
		if (!unitsEqual(prevUnits[unit], nextUnits[unit])) changed.add(unit);
	if (opts.fresh || opts.add) for (const unit of EXTERNAL_UNITS[table] ?? []) changed.add(unit);
	if (table === 'diagrams') changed.add('scene');
	return [...changed];
}

/**
 * Meta after a put/add, or undefined when nothing changed (no tick, no write).
 * `tick` is called at most once: all of one record's changed units share a clock.
 */
export function metaAfterPut(
	table: SyncedTable,
	pk: string,
	prev: unknown,
	next: unknown,
	old: SyncMetaRecord | undefined,
	add: boolean,
	tick: () => Hlc
): SyncMetaRecord | undefined {
	const fresh = prev === undefined || old?.deleted !== undefined;
	const changed = changedUnits(table, prev, next, { fresh, add });
	if (changed.length === 0) return undefined;
	const clock = tick();
	const clocks: Record<string, Hlc> = fresh ? {} : { ...(old?.clocks ?? {}) };
	for (const unit of changed) clocks[unit] = clock;
	// A put always clears `deleted`: the record is live again.
	return { table, pk, clocks, ...keepServerView(old), dirty: 1 };
}

/**
 * Meta after a delete: a marker recording what the deleter had seen. Projects
 * also keep their last fields (`last`) so a surviving child can restore them.
 */
export function metaAfterDelete(
	table: SyncedTable,
	pk: string,
	prev: unknown,
	old: SyncMetaRecord | undefined,
	at: Hlc
): SyncMetaRecord {
	const seen = { ...(old?.clocks ?? {}) };
	const deleted: DeleteMarker = { at, seen };
	if (table === 'projects') {
		const last: Record<string, FieldValue> = {};
		for (const [unit, value] of Object.entries(toFieldValues(table, prev)))
			last[unit] = { value, clock: Object.hasOwn(seen, unit) ? seen[unit] : HLC_ZERO };
		deleted.last = last;
	}
	return { table, pk, clocks: {}, ...keepServerView(old), deleted, dirty: 1 };
}

/**
 * Version-2 backfill for one pre-existing record: all units at clock 0 (oldest),
 * dirty; documents also get `contentBase` 0. Device-local settings and rows
 * that cannot be keyed are skipped — a malformed row must never block the upgrade.
 */
export function backfillMeta(table: SyncedTable, row: unknown): SyncMetaRecord | undefined {
	let pk: string;
	let units: Record<string, unknown>;
	try {
		pk = primaryKeyOf(table, row);
		units = toFieldValues(table, row);
	} catch {
		return undefined;
	}
	if (table === 'settings' && !isSyncedSettingKey(pk)) return undefined;
	const meta = freshMeta(table, pk, units, HLC_ZERO);
	return table === 'documents' ? { ...meta, contentBase: HLC_ZERO } : meta;
}
