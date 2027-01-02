// Change capture (FR-140, design §6.1): a Dexie DBCore middleware that, inside
// the SAME IndexedDB transaction as every write to a synced table, stamps
// per-unit hybrid-logical-clock clocks into `syncMeta`, marks the record dirty
// and leaves deletion markers. Capturing at the DBCore layer (not in each
// repository) means no write path bypasses it: repo calls, Table.put/add/
// delete/clear, bulk writes (export.ts import), Collection.modify/delete.
//
// IndexedDB auto-commits a transaction once no request is pending, so
// `mutate` awaits ONLY DBCore/IDB requests — never OPFS, crypto.subtle or
// timers. Per mutate call: one getMany for old rows, one for old metas, one hlc
// read, one meta write batch and one hlc write.
import Dexie, {
	type DBCore,
	type DBCoreMutateRequest,
	type DBCoreMutateResponse,
	type DBCoreTable,
	type DBCoreTransaction,
	type Middleware,
	type Transaction
} from 'dexie';
import { metaAfterDelete, metaAfterPut } from './capture-meta';
import { isSyncedSettingKey, primaryKeyOf } from './fields';
import { openClock, type Clock } from './clock';
import {
	SYNCED_TABLES,
	type Hlc,
	type SyncMetaRecord,
	type SyncRuntime,
	type SyncStateRecord,
	type SyncedTable
} from './types';

export { freshMeta } from './capture-meta';
export { openClock, type Clock } from './clock';

export const SYNC_META = 'syncMeta';
export const SYNC_STATE = 'syncState';
const HLC_KEY = 'hlc';

function isSyncedTable(name: string): name is SyncedTable {
	return (SYNCED_TABLES as readonly string[]).includes(name);
}

/**
 * Tag a transaction as applying remote changes, so its writes are not
 * re-captured. Dexie 4.4.4 hands DBCore the raw IDBTransaction, so
 * `req.trans === tx.idbtrans` holds inside `mutate` (Table._trans passes
 * `trans.idbtrans`; the built-in middlewares return it unwrapped) — verified by
 * the "remote-apply writes are not captured" test. No Dexie.currentTransaction
 * zone lookup needed.
 */
export function markRemoteApply(tx: Transaction): void {
	runtimeOf(tx.db).remoteApplyTx.add(tx.idbtrans);
}

function runtimeOf(db: Dexie): SyncRuntime {
	const sync: unknown = 'sync' in db ? db.sync : undefined;
	if (
		typeof sync !== 'object' ||
		sync === null ||
		!('remoteApplyTx' in sync) ||
		!(sync.remoteApplyTx instanceof WeakSet)
	)
		throw new Error('markRemoteApply: not a PaprDb transaction');
	return sync as SyncRuntime;
}

function modeOf(trans: DBCoreTransaction): unknown {
	return 'mode' in trans ? trans.mode : undefined;
}

function check(res: DBCoreMutateResponse): void {
	if (res.numFailures > 0) throw Object.values(res.failures)[0];
}

function asPk(key: unknown): string | undefined {
	return typeof key === 'string' && key !== '' ? key : undefined;
}

function pkOf(table: SyncedTable, value: unknown): string | undefined {
	try {
		return primaryKeyOf(table, value);
	} catch {
		return undefined; // no valid key: IndexedDB rejects the write itself
	}
}

type Target = { index: number; pk: string } & (
	{ kind: 'put'; value: unknown } | { kind: 'delete' }
);

/** The records a request touches; `known` holds old rows already read (deleteRange). */
async function resolveTargets(
	table: DBCoreTable,
	name: SyncedTable,
	req: DBCoreMutateRequest
): Promise<{ targets: Target[]; known?: Map<string, unknown> }> {
	let targets: Target[] = [];
	let known: Map<string, unknown> | undefined;
	if (req.type === 'add' || req.type === 'put') {
		req.values.forEach((value: unknown, index) => {
			const pk = asPk(req.keys?.[index]) ?? pkOf(name, value);
			if (pk !== undefined) targets.push({ index, pk, kind: 'put', value });
		});
	} else if (req.type === 'delete') {
		req.keys.forEach((key: unknown, index) => {
			const pk = asPk(key);
			if (pk !== undefined) targets.push({ index, pk, kind: 'delete' });
		});
	} else {
		const { result } = await table.query({
			trans: req.trans,
			values: true,
			query: { index: table.schema.primaryKey, range: req.range }
		});
		known = new Map();
		for (const row of result as unknown[]) {
			const pk = pkOf(name, row);
			if (pk === undefined) continue;
			known.set(pk, row);
			targets.push({ index: 0, pk, kind: 'delete' });
		}
	}
	if (name === 'settings') targets = targets.filter((t) => isSyncedSettingKey(t.pk));
	return { targets, known };
}

function failedAt(req: DBCoreMutateRequest, res: DBCoreMutateResponse, index: number): boolean {
	return req.type === 'deleteRange' ? res.numFailures > 0 : res.failures[index] != null;
}

/** Meta rows for the records a successful write changed (the running maps let a
 * request touching one key twice diff against its own earlier write). */
function stampTargets(
	name: SyncedTable,
	req: DBCoreMutateRequest,
	res: DBCoreMutateResponse,
	targets: Target[],
	rows: Map<string, unknown>,
	metas: Map<string, SyncMetaRecord | undefined>,
	clock: Clock
): SyncMetaRecord[] {
	const changed = new Map<string, SyncMetaRecord>();
	for (const t of targets) {
		if (failedAt(req, res, t.index)) continue;
		const prev = rows.get(t.pk);
		const old = metas.get(t.pk);
		let next: SyncMetaRecord | undefined;
		if (t.kind === 'delete') {
			if (prev === undefined) continue; // nothing was there to delete
			next = metaAfterDelete(name, t.pk, prev, old, clock.tick());
			rows.set(t.pk, undefined);
		} else {
			next = metaAfterPut(name, t.pk, prev, t.value, old, req.type === 'add', clock.tick);
			rows.set(t.pk, t.value);
		}
		if (next) {
			metas.set(t.pk, next);
			changed.set(t.pk, next);
		}
	}
	return [...changed.values()];
}

/**
 * Capture one write. Built as a Dexie.Promise chain, NOT async/await: Dexie's
 * built-in middlewares below this one (hooks, observability) read the
 * zone-local current transaction (PSD.trans), and a Dexie.Promise continuation
 * runs in the zone its `.then` was attached in — a native `await` would resume
 * outside it. Every step only awaits DBCore requests on `req.trans`.
 */
function capture(
	down: DBCore,
	table: DBCoreTable,
	name: SyncedTable,
	req: DBCoreMutateRequest,
	runtime: SyncRuntime
): Promise<DBCoreMutateResponse> {
	const { trans } = req;
	return Dexie.Promise.resolve(resolveTargets(table, name, req)).then(({ targets, known }) => {
		if (targets.length === 0) return table.mutate(req);
		const metaTable = down.table(SYNC_META);
		const stateTable = down.table(SYNC_STATE);
		const pks = [...new Set(targets.map((t) => t.pk))];
		return Dexie.Promise.all([
			known ? pks.map((pk) => known.get(pk)) : table.getMany({ trans, keys: pks }),
			metaTable.getMany({ trans, keys: pks.map((pk) => [name, pk]) }),
			openClock(
				async () => {
					const row: unknown = await stateTable.get({ trans, key: HLC_KEY });
					const value = (row as SyncStateRecord | undefined)?.value;
					return typeof value === 'string' ? (value as Hlc) : undefined;
				},
				async (h) => {
					const values = [{ key: HLC_KEY, value: h }];
					check(await stateTable.mutate({ trans, type: 'put', values }));
				},
				runtime
			)
		]).then(([oldRows, oldMetas, clock]) => {
			let written = false;
			// A failing downlevel write rejects here: no meta, the error propagates.
			return Dexie.Promise.resolve(table.mutate(req))
				.then((res) => {
					written = true;
					const rows = new Map<string, unknown>(pks.map((pk, i) => [pk, oldRows[i]]));
					const metas = new Map<string, SyncMetaRecord | undefined>(
						pks.map((pk, i) => [pk, oldMetas[i] as SyncMetaRecord | undefined])
					);
					const changed = stampTargets(name, req, res, targets, rows, metas, clock);
					if (changed.length === 0) return res;
					return Dexie.Promise.all([
						metaTable.mutate({ trans, type: 'put', values: changed }),
						clock.flush()
					]).then(([metaRes]) => {
						check(metaRes);
						return res;
					});
				})
				.catch((err: unknown) => {
					// The row is written but its meta is not: abort, or the row would
					// commit without meta, never dirty, never pushed. Rejecting alone is
					// not enough: Dexie's implicit transactions commit regardless, and a
					// caller may catch inside an explicit one.
					if (written) abortQuietly(trans);
					throw err;
				});
		});
	});
}

function abortQuietly(trans: DBCoreTransaction): void {
	try {
		trans.abort();
	} catch {
		// already finished or aborted
	}
}

/** The capture middleware for one PaprDb instance (its own runtime; no module state). */
export function createCaptureMiddleware(runtime: SyncRuntime): Middleware<DBCore> {
	return {
		stack: 'dbcore',
		name: 'SyncCapture',
		create: (down) => {
			// Captures on one transaction run one at a time. Two unawaited writes to
			// one key could otherwise interleave so the second reads the first's new
			// row but its OLD meta, and drop the first's stamps. Safe from deadlock
			// because nothing below this layer waits on Dexie's write lock while papr
			// subscribes no Dexie hooks (the hooks middleware takes that lock inside
			// mutate). Revisit before adding any table.hook(...).
			const queues = new WeakMap<object, Promise<unknown>>();
			const serialized = (
				trans: DBCoreTransaction,
				run: () => Promise<DBCoreMutateResponse>
			): Promise<DBCoreMutateResponse> => {
				const prev = queues.get(trans);
				const next = prev ? Dexie.Promise.resolve(prev).then(run) : run();
				queues.set(
					trans,
					next.then(
						() => undefined,
						() => undefined
					)
				);
				return next;
			};
			return {
				// Every readwrite transaction on a synced table also covers the
				// bookkeeping stores, so meta + clock commit or roll back with the
				// write; if capture fails after the write, it aborts the transaction.
				transaction: (stores, mode, options) =>
					down.transaction(
						mode === 'readwrite' && stores.some(isSyncedTable)
							? [...new Set([...stores, SYNC_META, SYNC_STATE])]
							: stores,
						mode,
						options
					),
				table: (name) => {
					const table = down.table(name);
					if (!isSyncedTable(name)) return table;
					return {
						...table,
						mutate: (req) =>
							runtime.remoteApplyTx.has(req.trans) || modeOf(req.trans) === 'versionchange'
								? table.mutate(req)
								: serialized(req.trans, () => capture(down, table, name, req, runtime))
					};
				}
			};
		}
	};
}
