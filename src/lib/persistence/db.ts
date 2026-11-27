// Dexie schema + versioned migrations (DR-003 layer 1; ARCHITECTURE.md §5).
// This module and its siblings in persistence/ are the ONLY code allowed to
// touch storage APIs (FR-110, enforced by scripts/check-persistence-boundary.sh).
//
// Schema evolution: never edit an existing .version() block — add a new
// .version(n).stores({...}).upgrade(...) below the last one (Dexie versioned
// migrations); content-shape changes go through the TipTap Migrations API.
import Dexie, { type EntityTable, type Table } from 'dexie';
import type {
	AssetRecord,
	DiagramRecord,
	DocumentRecord,
	FolderRecord,
	ProjectRecord,
	SettingRecord,
	SnapshotRecord,
	TexCacheRecord
} from '$lib/shared/types';
import { backfillSyncMeta, loadDeviceId } from './sync/bootstrap';
import { createCaptureMiddleware } from './sync/capture';
import type { SyncMetaRecord, SyncRuntime, SyncStateRecord } from './sync/types';

export class PaprDb extends Dexie {
	projects!: EntityTable<ProjectRecord, 'id'>;
	documents!: EntityTable<DocumentRecord, 'id'>;
	diagrams!: EntityTable<DiagramRecord, 'id'>;
	assets!: EntityTable<AssetRecord, 'id'>;
	snapshots!: EntityTable<SnapshotRecord, 'id'>;
	folders!: EntityTable<FolderRecord, 'id'>;
	/** App-global LaTeX package cache (DR-011); compound primary key. */
	texCache!: Table<TexCacheRecord, [string, string]>;
	settings!: Table<SettingRecord, string>;
	/** Per-record sync bookkeeping (FR-140, design §6.1): clocks, markers, dirty. */
	syncMeta!: Table<SyncMetaRecord, [string, string]>;
	/** Device-local sync state (deviceId, hlc, cursor, …); never synced. */
	syncState!: Table<SyncStateRecord, string>;
	/**
	 * This instance's capture runtime. Two instances on one database (two tabs)
	 * each have their own, sharing the persisted deviceId and hlc.
	 */
	readonly sync: SyncRuntime = {
		deviceId: '',
		now: () => Date.now(),
		remoteApplyTx: new WeakSet()
	};

	constructor(name = 'papr') {
		super(name);
		// Sync rule (FR-140): an .upgrade() that changes rows of a synced table must
		// stamp their syncMeta itself (changed units' clocks, dirty = 1). The capture
		// middleware skips `versionchange` transactions, so an unstamped upgrade
		// write is never pushed and loses every merge.
		this.version(1).stores({
			projects: 'id, name, type, folderId, updatedAt, *tags',
			// NOTE: parentId=null (root docs) is not indexable in IndexedDB —
			// child queries go through projectId + filter, never a parentId
			// compound index.
			documents: 'id, projectId, parentId, status',
			diagrams: 'id, ownerRef',
			assets: 'id, projectId, kind',
			snapshots: 'id, documentId, createdAt',
			folders: 'id, order',
			texCache: '[path+tlVersion], tlVersion, fetchedAt',
			settings: 'key'
		});
		// Cross-device sync change tracking (FR-140, DR-013): bookkeeping stores,
		// backfilled for records that predate them (clock 0 = oldest, dirty).
		this.version(2)
			.stores({ syncState: 'key', syncMeta: '[table+pk], dirty' })
			.upgrade(backfillSyncMeta);
		this.use(createCaptureMiddleware(this.sync));
		// Sticky: reloads the id on every (re)open.
		this.on('ready', (vipDb) => loadDeviceId(vipDb, this.sync), true);
	}
}

export const db = new PaprDb();
