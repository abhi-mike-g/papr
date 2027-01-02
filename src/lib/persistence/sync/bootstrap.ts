// Sync bookkeeping lifecycle for PaprDb (FR-140, design §6.1): the version-2
// backfill and the per-device id loaded on every open. The write-time side is
// the capture middleware (capture.ts).
import type { Dexie, Transaction } from 'dexie';
import { backfillMeta } from './capture-meta';
import { SYNC_META, SYNC_STATE } from './capture';
import {
	SYNCED_TABLES,
	type SyncMetaRecord,
	type SyncRuntime,
	type SyncStateRecord
} from './types';

const DEVICE_ID_KEY = 'deviceId';

/** Version-2 upgrade: a meta row for every existing synced record, at clock 0, dirty. */
export async function backfillSyncMeta(tx: Transaction): Promise<void> {
	const metas: SyncMetaRecord[] = [];
	for (const table of SYNCED_TABLES)
		await tx.table(table).each((row: unknown) => {
			const meta = backfillMeta(table, row);
			if (meta) metas.push(meta);
		});
	await tx.table(SYNC_META).bulkPut(metas);
}

/** On open: load this device's id, creating it the first time (in one transaction, so tabs agree). */
export function loadDeviceId(db: Dexie, runtime: SyncRuntime): Promise<void> {
	return db.transaction('rw', SYNC_STATE, async (tx) => {
		const table = tx.table<SyncStateRecord, string>(SYNC_STATE);
		const stored = (await table.get(DEVICE_ID_KEY))?.value;
		if (typeof stored === 'string' && stored !== '') {
			runtime.deviceId = stored;
			return;
		}
		const id = crypto.randomUUID();
		await table.put({ key: DEVICE_ID_KEY, value: id });
		runtime.deviceId = id;
	});
}
