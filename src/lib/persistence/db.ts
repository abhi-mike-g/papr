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

	constructor(name = 'papr') {
		super(name);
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
	}
}

export const db = new PaprDb();
