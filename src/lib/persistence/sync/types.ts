export type Hlc = string & { __brand: 'Hlc' };

export const SYNCED_TABLES = [
	'projects',
	'documents',
	'snapshots',
	'folders',
	'settings',
	'diagrams',
	'assets'
] as const;
export type SyncedTable = (typeof SYNCED_TABLES)[number];

/** One merge unit's value + the clock of its last write. `absent` = the unit was removed (e.g. a metadata key). */
export interface FieldValue {
	value?: unknown;
	absent?: true;
	clock: Hlc;
}

/** `seen` = the field clocks the deleting device had; `last` = the record's fields (projects only, for restore). */
export interface DeleteMarker {
	at: Hlc;
	seen: Record<string, Hlc>;
	last?: Record<string, FieldValue>;
}

/** The sync wire unit: a record's full state. `fields` is {} when `deleted` is set. */
export interface RecordState {
	table: SyncedTable;
	pk: string;
	fields: Record<string, FieldValue>;
	deleted?: DeleteMarker;
}

export interface SyncMetaRecord {
	table: SyncedTable;
	pk: string;
	clocks: Record<string, Hlc>;
	/** documents only: the content clock this device last received from or pushed to the server. */
	contentBase?: Hlc;
	/**
	 * documents only: content clocks sent in a push that got no answer, so the server may
	 * hold any of them. When one comes back it is this device's own earlier text, which the
	 * local text grew out of — never another device's edit.
	 */
	contentSent?: Hlc[];
	deleted?: DeleteMarker;
	dirty: 0 | 1;
}

export interface SyncStateRecord {
	key: string;
	value: unknown;
}

export interface SyncRuntime {
	deviceId: string;
	now: () => number;
	remoteApplyTx: WeakSet<object>;
	/**
	 * The last clock this runtime issued (in-memory fast path, set by `openClock`).
	 * The persisted syncState `hlc` stays authoritative: other tabs share the device id.
	 */
	lastHlc?: Hlc;
}
