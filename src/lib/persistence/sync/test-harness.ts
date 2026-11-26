// TEST-ONLY (imported by *.test.ts only, never by app code): an in-memory sync
// server and isolated "devices" for the multi-device sync tests (FR-140/141).
// Each device is the real repositories + sync modules bound to its own PaprDb
// (its own IndexedDB database in fake-indexeddb) and its own in-memory OPFS.
import { vi } from 'vitest';
import type * as DbModule from '../db';
import type { PaprDb } from '../db';
import type * as AssetRepo from '../asset-repo';
import type * as DiagramRepo from '../diagram-repo';
import type * as DocumentRepo from '../document-repo';
import type * as FolderRepo from '../folder-repo';
import type * as ProjectRepo from '../project-repo';
import type * as SettingsRepo from '../settings-repo';
import type * as SnapshotRepo from '../snapshot-repo';
import type * as Cycle from './cycle';
import type * as LocalState from './local-state';
import type { PullPage, SyncTransport } from './cycle';
import type { RecordState } from './types';

/** Deep copy of a wire value; Blobs are immutable and shared, as a real transport could. */
function cloneWire<T>(value: T): T {
	if (value instanceof Blob || value === null || typeof value !== 'object') return value;
	if (Array.isArray(value)) return value.map((v: unknown) => cloneWire(v)) as T;
	return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, cloneWire(v)])) as T;
}

const keyOf = (s: RecordState): string => `${s.table}:${s.pk}`;

export interface FakeServer {
	/** A transport onto this server (every transport shares its store). */
	transport(): SyncTransport;
	/** Forget everything, as a deleted or brand-new server (seq restarts at 0). */
	wipe(): void;
	/** The latest state of every record, in seq order (test introspection). */
	records(): RecordState[];
}

/**
 * The server side of the SyncTransport contract, in memory: the latest state
 * per record (compaction), a global seq, pages of `pageSize`, and stale
 * detection — a push is rejected whole when any of its records changed on the
 * server after `baseCursor`.
 */
export function createFakeServer(pageSize = 50): FakeServer {
	let seq = 0;
	const store = new Map<string, { seq: number; state: RecordState }>();
	const ordered = () => [...store.values()].sort((a, b) => a.seq - b.seq);

	const transport = (): SyncTransport => ({
		async pull(since: number): Promise<PullPage> {
			const newer = ordered().filter((e) => e.seq > since);
			const page = newer.slice(0, pageSize);
			const more = newer.length > page.length;
			return {
				states: page.map((e) => cloneWire(e.state)),
				cursor: more ? page[page.length - 1].seq : seq,
				more
			};
		},
		async push(states: RecordState[], baseCursor: number) {
			if (states.some((s) => (store.get(keyOf(s))?.seq ?? 0) > baseCursor))
				return { ok: false, reason: 'stale' } as const;
			for (const s of states) store.set(keyOf(s), { seq: ++seq, state: cloneWire(s) });
			return { ok: true } as const;
		}
	});

	return {
		transport,
		wipe() {
			store.clear();
			seq = 0;
		},
		records: () => ordered().map((e) => cloneWire(e.state))
	};
}

/** One device: module namespaces bound to its own database and OPFS. */
export interface Device {
	name: string;
	db: PaprDb;
	/** This device's OPFS: path → blob. */
	opfs: Map<string, Blob>;
	projects: typeof ProjectRepo;
	documents: typeof DocumentRepo;
	snapshots: typeof SnapshotRepo;
	folders: typeof FolderRepo;
	settings: typeof SettingsRepo;
	diagrams: typeof DiagramRepo;
	assets: typeof AssetRepo;
	cycle: typeof Cycle;
	local: typeof LocalState;
	/** Set this device's wall clock (its HLC's `now`). */
	setNow(fn: () => number): void;
	/** Close and delete this device's database. */
	dispose(): Promise<void>;
}

function memoryOpfs(files: Map<string, Blob>) {
	return {
		writeBlob: async (path: string, blob: Blob): Promise<void> => {
			files.set(path, blob);
		},
		readBlob: async (path: string): Promise<Blob | null> => files.get(path) ?? null,
		blobExists: async (path: string): Promise<boolean> => files.has(path),
		deleteBlob: async (path: string): Promise<void> => {
			files.delete(path);
		},
		deleteTree: async (path: string): Promise<void> => {
			for (const key of [...files.keys()]) if (key.startsWith(`${path}/`)) files.delete(key);
		}
	};
}

let loaded = 0;

/**
 * Load a fresh device. Resets the module registry, mocks `../db` with a
 * PaprDb on its own database and `../opfs` with its own Map, then imports the
 * repositories and sync modules, so every module of this device is bound to
 * them. Earlier devices keep their own bindings (their modules stay loaded).
 * Mock paths resolve relative to this file (vitest reads the caller's file).
 * The database name carries a counter so devices of earlier tests never share it.
 */
export async function loadDevice(name: string): Promise<Device> {
	vi.resetModules();
	const opfs = new Map<string, Blob>();
	const dbName = `papr-${name}-${++loaded}`;
	vi.doMock('../db', async (importOriginal) => {
		const orig = await importOriginal<typeof DbModule>();
		return { ...orig, db: new orig.PaprDb(dbName) };
	});
	vi.doMock('../opfs', () => memoryOpfs(opfs));

	const { db } = await import('../db');
	const device: Device = {
		name,
		db,
		opfs,
		projects: await import('../project-repo'),
		documents: await import('../document-repo'),
		snapshots: await import('../snapshot-repo'),
		folders: await import('../folder-repo'),
		settings: await import('../settings-repo'),
		diagrams: await import('../diagram-repo'),
		assets: await import('../asset-repo'),
		cycle: await import('./cycle'),
		local: await import('./local-state'),
		setNow(fn) {
			db.sync.now = fn;
		},
		async dispose() {
			await db.delete();
		}
	};
	await db.open(); // loads the device id
	return device;
}
