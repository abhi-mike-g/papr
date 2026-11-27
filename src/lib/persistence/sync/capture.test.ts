import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// diagram/asset repos and deleteProject touch OPFS; an in-memory stand-in
// (as in blob-repos.test.ts) keeps the record side observable.
const memory = new Map<string, Blob>();
vi.mock('../opfs', () => ({
	writeBlob: vi.fn(async (path: string, blob: Blob) => {
		memory.set(path, blob);
	}),
	readBlob: vi.fn(async (path: string) => memory.get(path) ?? null),
	deleteBlob: vi.fn(async (path: string) => {
		memory.delete(path);
	}),
	blobExists: vi.fn(async (path: string) => memory.has(path)),
	deleteTree: vi.fn(async (path: string) => {
		for (const key of [...memory.keys()]) if (key.startsWith(`${path}/`)) memory.delete(key);
	})
}));

import Dexie, { liveQuery } from 'dexie';
import { db, PaprDb } from '../db';
import { createProject, deleteProject, updateProjectMetadata } from '../project-repo';
import {
	createDocument,
	deleteDocument,
	moveDocument,
	saveContent,
	updateDocument
} from '../document-repo';
import { createFolder, deleteFolder } from '../folder-repo';
import { setSetting } from '../settings-repo';
import { takeSnapshot } from '../snapshot-repo';
import { addAsset } from '../asset-repo';
import { saveScene } from '../diagram-repo';
import { putPackageFile } from '../tex-cache-repo';
import { freshMeta, markRemoteApply, openClock } from './capture';
import { HLC_ZERO, formatHlc, maxHlc, parseHlc } from './hlc';
import type { Hlc, SyncMetaRecord, SyncRuntime, SyncedTable } from './types';
import type { DocumentRecord, FolderId } from '$lib/shared/types';

const meta = (table: SyncedTable, pk: string): Promise<SyncMetaRecord | undefined> =>
	db.syncMeta.get([table, pk]);

async function mustMeta(table: SyncedTable, pk: string): Promise<SyncMetaRecord> {
	const m = await meta(table, pk);
	if (!m) throw new Error(`no syncMeta for ${table}/${pk}`);
	return m;
}

/** The unit keys of `m` whose clock is newer than `than`. */
const newerThan = (m: SyncMetaRecord, than: Hlc): string[] =>
	Object.keys(m.clocks)
		.filter((k) => m.clocks[k] > than)
		.sort();

const allClocks = (m: SyncMetaRecord): Hlc[] => Object.values(m.clocks);

const PROJECT_UNITS = ['createdAt', 'folderId', 'name', 'tags', 'type', 'updatedAt'];

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
	// Clearing synced tables leaves deletion markers (by design); start each
	// test from an empty bookkeeping store.
	await db.syncMeta.clear();
	memory.clear();
});

afterEach(() => {
	vi.useRealTimers();
});

describe('capture middleware (FR-140)', () => {
	it('createProject stamps every unit and marks dirty', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const m = await mustMeta('projects', p.id);
		expect(m.table).toBe('projects');
		expect(m.pk).toBe(p.id);
		expect(m.dirty).toBe(1);
		expect(m.deleted).toBeUndefined();
		expect(m.contentBase).toBeUndefined();
		expect(Object.keys(m.clocks).sort()).toEqual(PROJECT_UNITS);
		const c = m.clocks.name;
		expect(c > HLC_ZERO).toBe(true);
		expect(parseHlc(c).deviceId).toBe(db.sync.deviceId);
		for (const k of PROJECT_UNITS) expect(m.clocks[k]).toBe(c);
	});

	it('updateProjectMetadata stamps only the changed key', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(1_000_000);
		const p = await createProject({ name: 'P', type: 'book', metadata: { labels: [] } });
		vi.setSystemTime(2_000_000);
		await updateProjectMetadata(p.id, { pageSetup: { size: 'a4' } });
		const m = await mustMeta('projects', p.id);
		expect(newerThan(m, m.clocks.name)).toEqual(['metadata.pageSetup', 'updatedAt']);
		expect(m.clocks['metadata.labels']).toBe(m.clocks.name);
		expect(m.clocks['metadata.pageSetup']).toBe(m.clocks.updatedAt);
	});

	it('saveContent stamps content only (contentBase unchanged)', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const d = await createDocument({ projectId: p.id, title: 'A', type: 'chapter' });
		const created = await mustMeta('documents', d.id);
		expect(created.contentBase).toBeUndefined();
		const base = formatHlc(42, 0, 'other-device');
		await db.syncMeta.update(['documents', d.id], { contentBase: base, dirty: 0 });

		await saveContent(d.id, 'hello');
		const m = await mustMeta('documents', d.id);
		expect(newerThan(m, created.clocks.title)).toEqual(['content']);
		expect(m.contentBase).toBe(base);
		expect(m.dirty).toBe(1);
	});

	it('moveDocument stamps placement on every renumbered sibling', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const a = await createDocument({ projectId: p.id, title: 'A', type: 'chapter' });
		const b = await createDocument({ projectId: p.id, title: 'B', type: 'chapter' });
		const c = await createDocument({ projectId: p.id, title: 'C', type: 'chapter' });
		const d = await createDocument({ projectId: p.id, title: 'D', type: 'chapter' });
		const before = new Map<string, SyncMetaRecord>();
		for (const doc of [a, b, c, d]) before.set(doc.id, await mustMeta('documents', doc.id));

		// [a0 b1 c2 d3] → move c to the front → [c0 a1 b2 d3]: a, b, c renumbered.
		await moveDocument(p.id, c.id, null, 0);
		for (const doc of [a, b, c]) {
			const m = await mustMeta('documents', doc.id);
			expect(newerThan(m, before.get(doc.id)!.clocks.title)).toEqual(['placement']);
		}
		expect(await mustMeta('documents', d.id)).toEqual(before.get(d.id));
		// Each renumbered record got its own tick.
		const ticks = await Promise.all(
			[a, b, c].map(async (doc) => (await mustMeta('documents', doc.id)).clocks.placement)
		);
		expect(new Set(ticks).size).toBe(3);
	});

	it('deleteDocument leaves markers for the doc, its descendants and their snapshots', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const a = await createDocument({ projectId: p.id, title: 'A', type: 'folder' });
		const b = await createDocument({ projectId: p.id, parentId: a.id, title: 'B', type: 'scene' });
		const sa = await takeSnapshot(a.id, 'a-content');
		const sb = await takeSnapshot(b.id, 'b-content');
		const keys: [SyncedTable, string][] = [
			['documents', a.id],
			['documents', b.id],
			['snapshots', sa.id],
			['snapshots', sb.id]
		];
		const before = new Map<string, SyncMetaRecord>();
		for (const [t, pk] of keys) before.set(pk, await mustMeta(t, pk));
		await db.syncMeta.where('dirty').equals(1).modify({ dirty: 0 });

		await deleteDocument(a.id);
		for (const [t, pk] of keys) {
			const m = await mustMeta(t, pk);
			const prior = before.get(pk)!;
			expect(m.deleted?.seen).toEqual(prior.clocks);
			expect(m.deleted!.at > maxHlc(...allClocks(prior))).toBe(true);
			expect(m.deleted?.last).toBeUndefined();
			expect(m.clocks).toEqual({});
			expect(m.dirty).toBe(1);
		}
		expect(await db.documents.count()).toBe(0);
		expect(await db.snapshots.count()).toBe(0);
	});

	it('deleteProject marker keeps last fields', async () => {
		const p = await createProject({ name: 'P', type: 'book', tags: ['t'] });
		const d = await createDocument({ projectId: p.id, title: 'A', type: 'chapter' });
		const prior = await mustMeta('projects', p.id);

		await deleteProject(p.id);
		const m = await mustMeta('projects', p.id);
		expect(m.clocks).toEqual({});
		expect(m.deleted?.seen).toEqual(prior.clocks);
		expect(m.deleted?.last?.name).toEqual({ value: 'P', clock: prior.clocks.name });
		expect(m.deleted?.last?.tags).toEqual({ value: ['t'], clock: prior.clocks.tags });
		expect(Object.keys(m.deleted?.last ?? {}).sort()).toEqual(PROJECT_UNITS);
		expect((await mustMeta('documents', d.id)).deleted).toBeDefined();
	});

	it('deleteFolder stamps folderId on its projects (Collection.modify path)', async () => {
		const f = await createFolder('F');
		const inside = await createProject({ name: 'In', type: 'note', folderId: f.id });
		const outside = await createProject({ name: 'Out', type: 'note' });
		const inBefore = await mustMeta('projects', inside.id);
		const outBefore = await mustMeta('projects', outside.id);

		await deleteFolder(f.id);
		const m = await mustMeta('projects', inside.id);
		expect(newerThan(m, inBefore.clocks.name)).toEqual(['folderId']);
		expect(await mustMeta('projects', outside.id)).toEqual(outBefore);
		expect((await mustMeta('folders', f.id)).deleted).toBeDefined();
	});

	it('clear() leaves markers for every row (deleteRange path)', async () => {
		const f1 = await createFolder('A');
		const f2 = await createFolder('B');
		await setSetting('theme', 'dark');
		await setSetting('panes:x', { open: true });

		await db.folders.clear();
		await db.settings.clear();
		for (const f of [f1, f2]) {
			const m = await mustMeta('folders', f.id);
			expect(m.deleted?.seen).toEqual({ name: expect.any(String), order: expect.any(String) });
			expect(m.clocks).toEqual({});
		}
		expect((await mustMeta('settings', 'theme')).deleted).toBeDefined();
		expect(await meta('settings', 'panes:x')).toBeUndefined();
	});

	it('Collection.delete over a primary-key range is captured', async () => {
		await db.folders.bulkAdd([
			{ id: 'f-a' as FolderId, name: 'A', order: 0 },
			{ id: 'f-b' as FolderId, name: 'B', order: 1 },
			{ id: 'g-c' as FolderId, name: 'C', order: 2 }
		]);
		await db.folders.where('id').startsWith('f-').delete();
		expect((await mustMeta('folders', 'f-a')).deleted).toBeDefined();
		expect((await mustMeta('folders', 'f-b')).deleted).toBeDefined();
		expect((await mustMeta('folders', 'g-c')).deleted).toBeUndefined();
	});

	it('direct table writes are captured (bulkAdd, as importProjectZip does)', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const docs: DocumentRecord[] = ['x', 'y'].map((id, order) => ({
			id: `doc-${id}` as DocumentRecord['id'],
			projectId: p.id,
			parentId: null,
			order,
			title: id,
			type: 'chapter',
			content: '',
			synopsis: '',
			label: null,
			status: 'todo'
		}));
		await db.documents.bulkAdd(docs);
		for (const doc of docs) {
			const m = await mustMeta('documents', doc.id);
			expect(Object.keys(m.clocks).sort()).toEqual(
				['content', 'label', 'placement', 'projectId', 'status', 'synopsis', 'title', 'type'].sort()
			);
			expect(m.dirty).toBe(1);
		}
	});

	it('bulkPut, bulkUpdate, upsert and bulkDelete are captured', async () => {
		await db.folders.bulkPut([
			{ id: 'a' as FolderId, name: 'A', order: 0 },
			{ id: 'b' as FolderId, name: 'B', order: 1 }
		]);
		const a0 = await mustMeta('folders', 'a');
		const b0 = await mustMeta('folders', 'b');
		await db.folders.bulkUpdate([{ key: 'a' as FolderId, changes: { name: 'A2' } }]);
		expect(newerThan(await mustMeta('folders', 'a'), a0.clocks.order)).toEqual(['name']);
		await db.folders.upsert('b' as FolderId, { order: 5 });
		expect(newerThan(await mustMeta('folders', 'b'), b0.clocks.name)).toEqual(['order']);
		await db.folders.upsert('c' as FolderId, { name: 'C', order: 2 });
		expect(Object.keys((await mustMeta('folders', 'c')).clocks).sort()).toEqual(['name', 'order']);
		await db.folders.bulkDelete(['a', 'b'] as FolderId[]);
		expect((await mustMeta('folders', 'a')).deleted).toBeDefined();
		expect((await mustMeta('folders', 'b')).deleted).toBeDefined();
	});

	it('device-local settings and texCache are never captured', async () => {
		await setSetting('panes:x', { width: 200 });
		await setSetting('latex.storeEndpoint', 'https://example.test/');
		await putPackageFile('tex/latex/x.sty', 'tl2026', new Blob(['%']), 'fetch');
		expect(await meta('settings', 'panes:x')).toBeUndefined();
		expect(await meta('settings', 'latex.storeEndpoint')).toBeUndefined();
		expect(await db.syncMeta.count()).toBe(0);

		await setSetting('theme', 'dark');
		const m = await mustMeta('settings', 'theme');
		expect(Object.keys(m.clocks)).toEqual(['value']);
		expect(m.dirty).toBe(1);
	});

	it('unchanged put stamps nothing', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const d = await createDocument({ projectId: p.id, title: 'Same', type: 'chapter' });
		await db.syncMeta.update(['documents', d.id], { dirty: 0 });
		const before = await mustMeta('documents', d.id);

		await updateDocument(d.id, { title: 'Same' });
		expect(await mustMeta('documents', d.id)).toEqual(before);
	});

	it('remote-apply writes are not captured', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const d = await createDocument({ projectId: p.id, title: 'Local', type: 'chapter' });
		const before = await mustMeta('documents', d.id);
		const hlcBefore = await db.syncState.get('hlc');

		await db.transaction('rw', [db.documents, db.syncMeta, db.syncState], (tx) => {
			markRemoteApply(tx);
			return db.documents.put({ ...d, title: 'Remote' });
		});
		expect((await db.documents.get(d.id))?.title).toBe('Remote');
		expect(await mustMeta('documents', d.id)).toEqual(before);
		expect(await db.syncState.get('hlc')).toEqual(hlcBefore);

		// The tag is per transaction: the next ordinary write is captured again.
		await updateDocument(d.id, { title: 'Local again' });
		expect(newerThan(await mustMeta('documents', d.id), before.clocks.title)).toEqual(['title']);
	});

	it('a rolled-back transaction leaves no meta (same transaction as the write)', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		await expect(
			db.transaction('rw', db.documents, async () => {
				await db.documents.add({
					id: 'doc-rollback' as DocumentRecord['id'],
					projectId: p.id,
					parentId: null,
					order: 0,
					title: 'R',
					type: 'chapter',
					content: '',
					synopsis: '',
					label: null,
					status: 'todo'
				});
				throw new Error('abort');
			})
		).rejects.toThrow('abort');
		expect(await db.documents.get('doc-rollback' as DocumentRecord['id'])).toBeUndefined();
		expect(await meta('documents', 'doc-rollback')).toBeUndefined();
	});

	it('stamping failing after the row write aborts the write (no row without meta)', async () => {
		const now = db.sync.now;
		db.sync.now = () => {
			throw new Error('clock broke');
		};
		try {
			await expect(db.folders.put({ id: 'f1' as FolderId, name: 'F', order: 0 })).rejects.toThrow(
				'clock broke'
			);
		} finally {
			db.sync.now = now;
		}
		expect(await db.folders.get('f1' as FolderId)).toBeUndefined();
		expect(await meta('folders', 'f1')).toBeUndefined();
	});

	it('stamping failing aborts an explicit transaction even when the caller catches', async () => {
		const now = db.sync.now;
		db.sync.now = () => {
			throw new Error('clock broke');
		};
		try {
			await expect(
				db.transaction('rw', db.folders, async () => {
					await db.folders.put({ id: 'f2' as FolderId, name: 'F', order: 0 }).catch(() => {});
				})
			).rejects.toThrow();
		} finally {
			db.sync.now = now;
		}
		expect(await db.folders.get('f2' as FolderId)).toBeUndefined();
		expect(await meta('folders', 'f2')).toBeUndefined();
	});

	it('a rejected downlevel write does not abort a transaction the caller continues', async () => {
		await db.transaction('rw', db.folders, async () => {
			await db.folders.put({ id: 'ok' as FolderId, name: 'OK', order: 0 });
			const uncloneable = { id: 'bad', name: 'B', order: 1, fn: () => 1 } as unknown as {
				id: FolderId;
				name: string;
				order: number;
			};
			await expect(db.folders.put(uncloneable)).rejects.toThrow();
		});
		expect((await db.folders.get('ok' as FolderId))?.name).toBe('OK');
		expect((await mustMeta('folders', 'ok')).dirty).toBe(1);
		expect(await meta('folders', 'bad')).toBeUndefined();
	});

	it('a failed add writes no meta', async () => {
		const f = await createFolder('F');
		const before = await mustMeta('folders', f.id);
		await expect(db.folders.add({ id: f.id, name: 'Dup', order: 9 })).rejects.toThrow();
		expect(await mustMeta('folders', f.id)).toEqual(before);
	});

	it('overlapping writes to one key in one transaction keep meta consistent with the row', async () => {
		// The second put is issued after N other round-trips, sweeping it across
		// every point of the first put's capture (reads → row write → meta write).
		for (let n = 0; n < 12; n++) {
			const id = `race-${n}` as FolderId;
			await db.folders.put({ id, name: 'A', order: 0 });
			const before = await mustMeta('folders', id);
			await db.transaction('rw', db.folders, async () => {
				const first = db.folders.put({ id, name: 'B', order: 0 });
				for (let i = 0; i < n; i++) await db.folders.get('elsewhere' as FolderId);
				await db.folders.put({ id, name: 'B', order: 5 });
				await first;
			});
			const m = await mustMeta('folders', id);
			expect({ n, stamped: newerThan(m, before.clocks.name) }).toEqual({
				n,
				stamped: ['name', 'order']
			});
		}
	});

	it('deleting a key that does not exist leaves no marker', async () => {
		await db.folders.delete('nope' as FolderId);
		await db.documents.bulkDelete(['ghost' as DocumentRecord['id']]);
		expect(await db.syncMeta.count()).toBe(0);
	});

	it('re-creating a deleted record clears the marker and stamps all units fresh', async () => {
		const f = await createFolder('F');
		await db.folders.delete(f.id);
		const marker = await mustMeta('folders', f.id);
		expect(marker.deleted).toBeDefined();

		await db.folders.put({ id: f.id, name: 'F', order: 0 });
		const m = await mustMeta('folders', f.id);
		expect(m.deleted).toBeUndefined();
		expect(Object.keys(m.clocks).sort()).toEqual(['name', 'order']);
		expect(m.clocks.name > marker.deleted!.at).toBe(true);
		expect(m.clocks.order).toBe(m.clocks.name);
	});

	it('diagrams stamp scene on every put; assets stamp blob on add', async () => {
		const first = await saveScene({
			ownerRef: 'embed-1',
			scene: new Blob(['{"elements":[]}']),
			thumbnail: new Blob(['<svg/>'])
		});
		const m1 = await mustMeta('diagrams', first.id);
		expect(Object.keys(m1.clocks).sort()).toEqual(['ownerRef', 'scene']);

		await saveScene({ ownerRef: 'embed-1', scene: new Blob(['{"elements":[1]}']) });
		const m2 = await mustMeta('diagrams', first.id);
		expect(newerThan(m2, m1.clocks.ownerRef)).toEqual(['scene']);

		const p = await createProject({ name: 'P', type: 'book' });
		const asset = await addAsset({
			projectId: p.id,
			kind: 'pdf',
			filename: 'a.pdf',
			blob: new Blob(['%PDF'])
		});
		const am = await mustMeta('assets', asset.id);
		expect(Object.keys(am.clocks).sort()).toEqual([
			'blob',
			'filename',
			'kind',
			'meta',
			'projectId'
		]);
	});

	it('liveQuery on syncMeta sees captured writes (meta goes through Dexie observability)', async () => {
		const seen: number[] = [];
		const sub = liveQuery(() => db.syncMeta.where('dirty').equals(1).count()).subscribe({
			next: (n) => seen.push(n)
		});
		try {
			await vi.waitFor(() => expect(seen).toContain(0));
			await createFolder('F');
			await vi.waitFor(() => expect(seen).toContain(1));
		} finally {
			sub.unsubscribe();
		}
	});

	it('persists a device id in syncState', async () => {
		await db.open();
		expect(db.sync.deviceId).toMatch(/^[0-9a-f-]{36}$/);
	});

	it('two PaprDb instances on one database mint distinct increasing clocks', async () => {
		const name = 'papr-tabs';
		await Dexie.delete(name);
		const a = new PaprDb(name);
		const b = new PaprDb(name);
		try {
			await Promise.all([a.open(), b.open()]);
			// Tabs share the device id, so only the shared persisted clock keeps them apart.
			expect(a.sync.deviceId).toBe(b.sync.deviceId);
			a.sync.now = () => 1_000_000;
			b.sync.now = () => 1_000_000;

			const order: string[] = [];
			for (let i = 0; i < 4; i++) {
				for (const [tab, label] of [
					[a, 'a'],
					[b, 'b']
				] as const) {
					const id = `f-${i}-${label}`;
					await tab.folders.put({ id: id as FolderId, name: id, order: i });
					order.push(id);
				}
			}
			const clocks = await Promise.all(
				order.map(async (id) => (await a.syncMeta.get(['folders', id]))!.clocks.name)
			);
			expect(new Set(clocks).size).toBe(clocks.length);
			expect([...clocks].sort()).toEqual(clocks);

			// Concurrent writes from both tabs: still all distinct.
			const ids = Array.from({ length: 6 }, (_, i) => `g-${i}`);
			await Promise.all(
				ids.map((id, i) => (i % 2 ? a : b).folders.put({ id: id as FolderId, name: id, order: i }))
			);
			const concurrent = await Promise.all(
				ids.map(async (id) => (await b.syncMeta.get(['folders', id]))!.clocks.name)
			);
			expect(new Set([...clocks, ...concurrent]).size).toBe(clocks.length + concurrent.length);
		} finally {
			a.close();
			b.close();
			await Dexie.delete(name);
		}
	});

	it('v2 upgrade backfills meta for existing records', async () => {
		const name = 'papr-upgrade';
		await Dexie.delete(name);
		const v1 = new Dexie(name);
		v1.version(1).stores({
			projects: 'id, name, type, folderId, updatedAt, *tags',
			documents: 'id, projectId, parentId, status',
			diagrams: 'id, ownerRef',
			assets: 'id, projectId, kind',
			snapshots: 'id, documentId, createdAt',
			folders: 'id, order',
			texCache: '[path+tlVersion], tlVersion, fetchedAt',
			settings: 'key'
		});
		await v1.table('projects').add({
			id: 'p1',
			name: 'Old',
			type: 'book',
			folderId: null,
			tags: [],
			createdAt: 1,
			updatedAt: 1,
			metadata: { labels: [] }
		});
		await v1.table('documents').add({
			id: 'd1',
			projectId: 'p1',
			parentId: null,
			order: 0,
			title: 'T',
			type: 'chapter',
			content: 'c',
			synopsis: '',
			label: null,
			status: 'todo'
		});
		await v1
			.table('diagrams')
			.add({ id: 'g1', ownerRef: 'p1', sceneRef: 'diagrams/g1/scene', thumbnail: '' });
		await v1.table('settings').bulkAdd([
			{ key: 'theme', value: 'dark' },
			{ key: 'panes:x', value: 1 }
		]);
		v1.close();

		const v2 = new PaprDb(name);
		try {
			const pm = await v2.syncMeta.get(['projects', 'p1']);
			expect(pm).toEqual({
				table: 'projects',
				pk: 'p1',
				clocks: Object.fromEntries([...PROJECT_UNITS, 'metadata.labels'].map((k) => [k, HLC_ZERO])),
				dirty: 1
			});
			const dm = await v2.syncMeta.get(['documents', 'd1']);
			expect(dm?.contentBase).toBe(HLC_ZERO);
			expect(dm?.dirty).toBe(1);
			expect(dm?.clocks.content).toBe(HLC_ZERO);
			expect(dm?.clocks.placement).toBe(HLC_ZERO);
			const gm = await v2.syncMeta.get(['diagrams', 'g1']);
			expect(gm?.clocks).toEqual({ ownerRef: HLC_ZERO, scene: HLC_ZERO });
			expect((await v2.syncMeta.get(['settings', 'theme']))?.dirty).toBe(1);
			expect(await v2.syncMeta.get(['settings', 'panes:x'])).toBeUndefined();
			expect(await v2.syncMeta.count()).toBe(4);
			// Upgrade writes are not captured as edits: no clock was issued.
			expect(await v2.syncState.get('hlc')).toBeUndefined();
			expect(v2.sync.deviceId).not.toBe('');
		} finally {
			v2.close();
			await Dexie.delete(name);
		}
	});

	it('writes inside a schema upgrade (versionchange) are not captured', async () => {
		const name = 'papr-v3';
		await Dexie.delete(name);
		const before = new PaprDb(name);
		await before.folders.put({ id: 'f' as FolderId, name: 'F', order: 0 });
		const prior = (await before.syncMeta.get(['folders', 'f']))!;
		before.close();

		// A hypothetical future migration rewriting synced records.
		class FutureDb extends PaprDb {
			constructor(n: string) {
				super(n);
				this.version(3)
					.stores({})
					.upgrade((tx) =>
						tx
							.table('folders')
							.toCollection()
							.modify({ name: 'migrated' })
							.then(() => tx.table('folders').add({ id: 'g', name: 'G', order: 1 }))
					);
			}
		}
		const after = new FutureDb(name);
		try {
			expect((await after.folders.get('f' as FolderId))?.name).toBe('migrated');
			expect(await after.syncMeta.get(['folders', 'f'])).toEqual(prior);
			expect(await after.syncMeta.get(['folders', 'g'])).toBeUndefined();
		} finally {
			after.close();
			await Dexie.delete(name);
		}
	});

	it('clock persists across reopen', async () => {
		// Singleton: close + reopen keeps issuing newer clocks.
		const f1 = await createFolder('A');
		const c1 = (await mustMeta('folders', f1.id)).clocks.name;
		db.close();
		await db.open();
		const f2 = await createFolder('B');
		expect((await mustMeta('folders', f2.id)).clocks.name > c1).toBe(true);

		// A fresh instance (a page reload) has no in-memory clock: only the
		// persisted one keeps it ahead when the wall clock has not moved.
		const name = 'papr-reopen';
		await Dexie.delete(name);
		const first = new PaprDb(name);
		first.sync.now = () => 5_000_000;
		await first.folders.put({ id: 'a' as FolderId, name: 'a', order: 0 });
		const before = (await first.syncMeta.get(['folders', 'a']))!.clocks.name;
		const deviceId = first.sync.deviceId;
		first.close();

		const second = new PaprDb(name);
		second.sync.now = () => 5_000_000;
		try {
			await second.folders.put({ id: 'b' as FolderId, name: 'b', order: 1 });
			expect(second.sync.deviceId).toBe(deviceId);
			const after = (await second.syncMeta.get(['folders', 'b']))!.clocks.name;
			expect(after > before).toBe(true);
		} finally {
			second.close();
			await Dexie.delete(name);
		}
	});
});

describe('freshMeta', () => {
	it('stamps every unit plus external ones at the clock, dirty', () => {
		const c = formatHlc(7, 0, 'dev');
		expect(freshMeta('diagrams', 'g', { ownerRef: 'x' }, c)).toEqual({
			table: 'diagrams',
			pk: 'g',
			clocks: { ownerRef: c, scene: c },
			dirty: 1
		});
		expect(freshMeta('folders', 'f', { name: 'n', order: 0 }, c).clocks).toEqual({
			name: c,
			order: c
		});
	});
});

describe('openClock', () => {
	const runtime = (now: number): SyncRuntime => ({
		deviceId: 'dev',
		now: () => now,
		remoteApplyTx: new WeakSet()
	});

	it('ticks past the persisted clock and flushes the final value', async () => {
		let stored: Hlc | undefined = formatHlc(100, 5, 'dev');
		const rt = runtime(50);
		const clock = await openClock(
			async () => stored,
			async (h) => {
				stored = h;
			},
			rt
		);
		const t1 = clock.tick();
		const t2 = clock.tick();
		expect(t1).toBe(formatHlc(100, 6, 'dev'));
		expect(t2).toBe(formatHlc(100, 7, 'dev'));
		await clock.flush();
		expect(stored).toBe(t2);
	});

	it('receive moves the clock past a remote clock', async () => {
		let stored: Hlc | undefined;
		const rt = runtime(10);
		const clock = await openClock(
			async () => stored,
			async (h) => {
				stored = h;
			},
			rt
		);
		clock.receive(formatHlc(900, 3, 'other'));
		expect(clock.tick()).toBe(formatHlc(900, 5, 'dev'));
		await clock.flush();
		expect(stored).toBe(formatHlc(900, 5, 'dev'));
	});

	it('stays monotonic across opens even when storage lags (in-memory fast path)', async () => {
		const rt = runtime(10);
		const first = await openClock(
			async () => undefined,
			async () => {},
			rt
		);
		const a = first.tick();
		const second = await openClock(
			async () => undefined,
			async () => {},
			rt
		);
		expect(second.tick() > a).toBe(true);
	});

	it('does not write when nothing was issued', async () => {
		const put = vi.fn(async () => {});
		const clock = await openClock(async () => undefined, put, runtime(1));
		await clock.flush();
		expect(put).not.toHaveBeenCalled();
	});

	it('a save still succeeds when the persisted clock has a full counter', async () => {
		// E.g. after adopting a far-ahead remote clock and 36^4 writes since.
		const full = formatHlc(Date.now() + 365 * 86_400_000, 36 ** 4 - 1, 'other');
		const saved = db.sync.lastHlc;
		try {
			await db.syncState.put({ key: 'hlc', value: full });
			const p = await createProject({ name: 'Still saves', type: 'note' });
			const m = await mustMeta('projects', p.id);
			expect(allClocks(m).every((c) => c > full)).toBe(true);
			expect(parseHlc(m.clocks.name).ms).toBe(parseHlc(full).ms + 1);
		} finally {
			db.sync.lastHlc = saved;
		}
	});
});
