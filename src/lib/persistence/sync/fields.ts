import type { SyncedTable } from './types';

type Row = Record<string, unknown>;

/** Units that live in OPFS, not in the IndexedDB row. */
export const EXTERNAL_UNITS: Partial<Record<SyncedTable, readonly string[]>> = {
	diagrams: ['scene'],
	assets: ['blob']
};

const META_PREFIX = 'metadata.';

function asRow(table: string, record: unknown): Row {
	if (typeof record !== 'object' || record === null || Array.isArray(record))
		throw new Error(`sync fields: malformed ${table} record`);
	return record as Row;
}

function pick(row: Row, keys: readonly string[]): Row {
	const out: Row = {};
	for (const k of keys) if (row[k] !== undefined) out[k] = row[k];
	return out;
}

function metaUnits(meta: unknown): Row {
	const out: Row = {};
	if (typeof meta !== 'object' || meta === null) return out;
	for (const [k, v] of Object.entries(meta)) if (v !== undefined) out[META_PREFIX + k] = v;
	return out;
}

function metaFrom(units: Row): Row {
	const out: Row = {};
	for (const [k, v] of Object.entries(units))
		if (k.startsWith(META_PREFIX)) out[k.slice(META_PREFIX.length)] = v;
	return out;
}

const SIMPLE: Partial<Record<SyncedTable, readonly string[]>> = {
	snapshots: ['documentId', 'content', 'createdAt', 'label'],
	folders: ['name', 'order'],
	diagrams: ['ownerRef'],
	assets: ['projectId', 'kind', 'filename', 'meta']
};
const PROJECT_KEYS = ['name', 'type', 'folderId', 'tags', 'createdAt', 'updatedAt'] as const;
const DOC_KEYS = [
	'projectId',
	'title',
	'type',
	'engine',
	'content',
	'synopsis',
	'label',
	'status'
] as const;

export function primaryKeyOf(table: SyncedTable, record: unknown): string {
	const row = asRow(table, record);
	const pk = table === 'settings' ? row.key : row.id;
	if (typeof pk !== 'string' || pk === '')
		throw new Error(`sync fields: ${table} record has no primary key`);
	return pk;
}

export function toFieldValues(table: SyncedTable, record: unknown): Row {
	const row = asRow(table, record);
	primaryKeyOf(table, row);
	switch (table) {
		case 'projects':
			return { ...pick(row, PROJECT_KEYS), ...metaUnits(row.metadata) };
		case 'documents':
			return {
				...pick(row, DOC_KEYS),
				placement: { parentId: row.parentId ?? null, order: row.order },
				...metaUnits(row.metadata)
			};
		case 'settings':
			return pick(row, ['value']);
		default:
			return pick(row, SIMPLE[table] ?? []);
	}
}

export function fromFieldValues(table: SyncedTable, pk: string, units: Row): Row {
	const external = EXTERNAL_UNITS[table] ?? [];
	const u: Row = {};
	for (const [k, v] of Object.entries(units)) if (!external.includes(k)) u[k] = v;
	switch (table) {
		case 'projects':
			return { id: pk, ...pick(u, PROJECT_KEYS), metadata: metaFrom(u) };
		case 'documents': {
			const placement = (u.placement ?? {}) as Row;
			const metadata = metaFrom(u);
			return {
				id: pk,
				...pick(u, DOC_KEYS),
				parentId: placement.parentId ?? null,
				order: placement.order,
				...(Object.keys(metadata).length > 0 ? { metadata } : {})
			};
		}
		case 'settings':
			return { key: pk, value: u.value };
		case 'diagrams':
			return { id: pk, ownerRef: u.ownerRef, sceneRef: '', thumbnail: '', updatedAt: Date.now() };
		case 'assets':
			return {
				id: pk,
				...pick(u, SIMPLE.assets ?? []),
				blobRef: `assets/${String(u.projectId)}/${pk}`
			};
		default:
			return { id: pk, ...pick(u, SIMPLE[table] ?? []) };
	}
}

export function isSyncedSettingKey(key: string): boolean {
	return key !== 'latex.storeEndpoint' && !key.startsWith('panes:');
}

export function unitsEqual(a: unknown, b: unknown): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}
