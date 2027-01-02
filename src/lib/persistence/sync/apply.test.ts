import { beforeEach, describe, expect, it, vi } from 'vitest';

// diagram/asset repos and apply's blob phases touch OPFS; an in-memory stand-in
// (as in blob-repos.test.ts) keeps the blob side observable.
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

import Dexie from 'dexie';
import { db } from '../db';
import * as opfs from '../opfs';
import { createProject, deleteProject } from '../project-repo';
import {
	createDocument,
	deleteDocument,
	listDocumentsByProject,
	moveDocument,
	saveContent,
	updateDocument
} from '../document-repo';
import { createFolder } from '../folder-repo';
import { setSetting } from '../settings-repo';
import { addAsset } from '../asset-repo';
import { saveScene } from '../diagram-repo';
import { applyRemoteStates } from './apply';
import { markRemoteApply } from './capture';
import { conflictCopyId } from './conflict-copy';
import { formatHlc, parseHlc } from './hlc';
import { listDirty, markPushed, readRecordState } from './local-state';
import type { SceneElement, SceneValue } from './scene-merge';
import type { FieldValue, Hlc, RecordState, SyncMetaRecord, SyncedTable } from './types';
import type { DocumentId, ProjectId } from '$lib/shared/types';

/** The in-memory OPFS, restored before each test (some tests wrap it). */
const opfsImpl = {
	writeBlob: async (path: string, blob: Blob): Promise<void> => {
		memory.set(path, blob);
	},
	readBlob: async (path: string): Promise<Blob | null> => memory.get(path) ?? null,
	deleteBlob: async (path: string): Promise<void> => {
		memory.delete(path);
	},
	blobExists: async (path: string): Promise<boolean> => memory.has(path),
	deleteTree: async (path: string): Promise<void> => {
		for (const key of [...memory.keys()]) if (key.startsWith(`${path}/`)) memory.delete(key);
	}
};

const DEV = 'remote-device';
let counter = 0;
/** A remote device's clock `offsetMs` from now (distinct per call). */
const rc = (offsetMs = 60_000): Hlc => formatHlc(Date.now() + offsetMs, counter++, DEV);

const fv = (value: unknown, clock: Hlc): FieldValue => ({ value, clock });

function liveState(
	table: SyncedTable,
	pk: string,
	values: Record<string, unknown>,
	clock: Hlc
): RecordState {
	return {
		table,
		pk,
		fields: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, fv(v, clock)]))
	};
}

function withFields(state: RecordState, fields: Record<string, FieldValue>): RecordState {
	return { table: state.table, pk: state.pk, fields: { ...state.fields, ...fields } };
}

function marker(table: SyncedTable, pk: string, seen: Record<string, Hlc>): RecordState {
	return { table, pk, fields: {}, deleted: { at: rc(), seen: { ...seen } } };
}

async function stateOf(table: SyncedTable, pk: string): Promise<RecordState> {
	const s = await readRecordState(table, pk);
	if (!s) throw new Error(`no state for ${table}/${pk}`);
	return s;
}

const meta = (table: SyncedTable, pk: string): Promise<SyncMetaRecord | undefined> =>
	db.syncMeta.get([table, pk]);

async function mustMeta(table: SyncedTable, pk: string): Promise<SyncMetaRecord> {
	const m = await meta(table, pk);
	if (!m) throw new Error(`no syncMeta for ${table}/${pk}`);
	return m;
}

const pmDoc = (text: string) => ({
	type: 'doc' as const,
	content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
});

const el = (id: string, version = 1): SceneElement => ({ id, version, versionNonce: 100 });
const sceneBlob = (elements: SceneElement[]) =>
	new Blob([JSON.stringify({ type: 'excalidraw', elements })]);
async function blobIds(path: string): Promise<string[]> {
	const blob = memory.get(path);
	if (!blob) throw new Error(`no blob at ${path}`);
	const scene = JSON.parse(await blob.text()) as { elements: SceneElement[] };
	return scene.elements.map((e) => e.id).sort();
}

const docState = (projectId: string, title: string, order = 0): Record<string, unknown> => ({
	projectId,
	title,
	type: 'chapter',
	content: pmDoc(title),
	synopsis: '',
	label: null,
	status: 'todo',
	placement: { parentId: null, order }
});

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
	// Clearing synced tables leaves deletion markers (by design); start each
	// test from an empty bookkeeping store and a clock that is not ahead of now.
	await db.syncMeta.clear();
	await db.syncState.clear();
	db.sync.lastHlc = undefined;
	memory.clear();
	vi.mocked(opfs.writeBlob).mockImplementation(opfsImpl.writeBlob);
	vi.mocked(opfs.readBlob).mockImplementation(opfsImpl.readBlob);
	vi.mocked(opfs.deleteBlob).mockImplementation(opfsImpl.deleteBlob);
	vi.mocked(opfs.blobExists).mockImplementation(opfsImpl.blobExists);
	vi.mocked(opfs.deleteTree).mockImplementation(opfsImpl.deleteTree);
});

describe('applyRemoteStates (FR-141)', () => {
	it('applies a new remote project + document', async () => {
		const c = rc();
		const project = liveState(
			'projects',
			'p-remote',
			{ name: 'Remote', type: 'book', folderId: null, tags: ['x'], createdAt: 1, updatedAt: 2 },
			c
		);
		const doc = liveState('documents', 'd-remote', docState('p-remote', 'Ch'), c);

		const res = await applyRemoteStates([project, doc]);

		expect(await db.projects.get('p-remote' as ProjectId)).toMatchObject({
			name: 'Remote',
			type: 'book',
			tags: ['x']
		});
		expect(await db.documents.get('d-remote' as DocumentId)).toMatchObject({
			projectId: 'p-remote',
			title: 'Ch',
			parentId: null,
			order: 0
		});
		expect((await mustMeta('projects', 'p-remote')).dirty).toBe(0);
		expect(await mustMeta('documents', 'd-remote')).toMatchObject({ dirty: 0, contentBase: c });
		expect(await readRecordState('documents', 'd-remote')).toEqual(doc);
		expect(res.changed).toEqual(
			expect.arrayContaining([
				{ table: 'projects', pk: 'p-remote' },
				{ table: 'documents', pk: 'd-remote' }
			])
		);
		expect(res.conflictCopies).toEqual([]);
		expect(res.deferred).toEqual([]);

		// Re-applying the same state changes nothing.
		expect((await applyRemoteStates([project, doc])).changed).toEqual([]);
	});

	it('merges per field and marks dirty when the merge differs from remote', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const d = await createDocument({ projectId: p.id, title: 'A', type: 'chapter' });
		const older = formatHlc(Date.now() - 60_000, 0, DEV);
		await updateDocument(d.id, { title: 'Local title' });
		const local = await stateOf('documents', d.id);
		const newer = rc();
		const remote = withFields(local, {
			title: fv('Remote title', older),
			status: fv('complete', newer)
		});

		await applyRemoteStates([remote]);

		expect(await db.documents.get(d.id)).toMatchObject({
			title: 'Local title',
			status: 'complete'
		});
		const m = await mustMeta('documents', d.id);
		expect(m.clocks.title).toBe(local.fields.title.clock);
		expect(m.clocks.status).toBe(newer);
		expect(m.dirty).toBe(1);
	});

	it('a local removal is not undone by an older remote value', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const d = await createDocument({ projectId: p.id, title: 'A', type: 'chapter' });
		const older = formatHlc(Date.now() - 60_000, 0, DEV);
		await updateDocument(d.id, { metadata: { corkboard: { x: 1, y: 2 } } });
		await updateDocument(d.id, { metadata: {} });
		const local = await stateOf('documents', d.id);
		expect(local.fields['metadata.corkboard']).toMatchObject({ absent: true });

		await applyRemoteStates([
			withFields(local, { 'metadata.corkboard': fv({ x: 9, y: 9 }, older) })
		]);

		expect((await db.documents.get(d.id))?.metadata?.corkboard).toBeUndefined();
	});

	describe('content conflicts', () => {
		async function book() {
			const p = await createProject({ name: 'Book', type: 'book' });
			const chapters = [];
			for (const title of ['Chapter 1', 'Chapter 2', 'Chapter 3', 'Chapter 4'])
				chapters.push(await createDocument({ projectId: p.id, title, type: 'chapter' }));
			return { p, chapters };
		}

		it('book: concurrent content → one sibling conflict copy', async () => {
			const { p, chapters } = await book();
			const ch3 = chapters[2];
			await saveContent(ch3.id, pmDoc('local words'));
			const local = await stateOf('documents', ch3.id);
			const rowBefore = await db.documents.get(ch3.id);
			const metaBefore = await mustMeta('documents', ch3.id);
			const remote = withFields(local, { content: fv(pmDoc('remote words'), rc()) });

			const res = await applyRemoteStates([remote]);

			expect((await db.documents.get(ch3.id))?.content).toEqual(pmDoc('remote words'));
			expect((await mustMeta('documents', ch3.id)).dirty).toBe(0);
			expect(res.conflictCopies).toHaveLength(1);
			const ref = res.conflictCopies[0];
			expect(ref).toMatchObject({ table: 'documents', of: ch3.id });
			const copy = await db.documents.get(ref.pk as DocumentId);
			expect(copy).toMatchObject({
				title: 'Chapter 3 (conflict copy)',
				projectId: p.id,
				parentId: null,
				type: 'chapter',
				content: pmDoc('local words')
			});
			const loserClock = local.fields.content.clock;
			expect(copy?.metadata?.conflictOf).toEqual({
				documentId: ch3.id,
				clock: loserClock,
				deviceId: db.sync.deviceId,
				at: parseHlc(loserClock).ms
			});
			expect(copy!.order).toBeGreaterThan(ch3.order);
			expect(copy!.order).toBeLessThan(chapters[3].order);
			expect((await mustMeta('documents', ref.pk)).dirty).toBe(1);
			expect(res.changed).toContainEqual({ table: 'documents', pk: ref.pk });

			// Applying the same state again creates no second copy.
			expect((await applyRemoteStates([remote])).conflictCopies).toEqual([]);

			// Nor does re-detecting the same conflict (same loser clock).
			await db.transaction('rw', [db.documents, db.syncMeta, db.syncState], async (tx) => {
				markRemoteApply(tx);
				await db.documents.put(rowBefore!);
				await db.syncMeta.put(metaBefore);
			});
			expect((await applyRemoteStates([remote])).conflictCopies).toEqual([]);
			const copies = (await listDocumentsByProject(p.id)).filter((d) =>
				d.title.endsWith('(conflict copy)')
			);
			expect(copies).toHaveLength(1);
		});

		it('book: local content wins → the incoming content becomes the copy', async () => {
			const { chapters } = await book();
			const ch = chapters[0];
			const older = formatHlc(Date.now() - 60_000, 0, DEV);
			await saveContent(ch.id, pmDoc('local newer'));
			const local = await stateOf('documents', ch.id);
			const remote = withFields(local, { content: fv(pmDoc('remote older'), older) });

			const res = await applyRemoteStates([remote]);

			expect((await db.documents.get(ch.id))?.content).toEqual(pmDoc('local newer'));
			expect(await mustMeta('documents', ch.id)).toMatchObject({ dirty: 1, contentBase: older });
			expect(res.conflictCopies).toHaveLength(1);
			const copy = await db.documents.get(res.conflictCopies[0].pk as DocumentId);
			expect(copy?.content).toEqual(pmDoc('remote older'));
			expect(copy?.metadata?.conflictOf).toMatchObject({ clock: older, deviceId: DEV });
		});

		it('typst: conflict copy is a sibling file main (conflict copy).typ', async () => {
			const p = await createProject({ name: 'Paper', type: 'typst' });
			const main = await createDocument({
				projectId: p.id,
				title: 'main.typ',
				type: 'typeset-file',
				engine: 'typst',
				content: '= Hello'
			});
			await saveContent(main.id, '= Local');
			const local = await stateOf('documents', main.id);

			const res = await applyRemoteStates([withFields(local, { content: fv('= Remote', rc()) })]);

			expect(await db.documents.get(main.id)).toMatchObject({
				title: 'main.typ',
				content: '= Remote'
			});
			expect(res.conflictCopies).toHaveLength(1);
			expect(await db.documents.get(res.conflictCopies[0].pk as DocumentId)).toMatchObject({
				projectId: p.id,
				title: 'main (conflict copy).typ',
				type: 'typeset-file',
				engine: 'typst',
				content: '= Local'
			});
		});

		it('note: conflict copy is a new note project', async () => {
			const folder = await createFolder('Drafts');
			const p = await createProject({
				name: 'Idea',
				type: 'note',
				folderId: folder.id,
				tags: ['t1'],
				metadata: { pinned: true }
			});
			const d = await createDocument({ projectId: p.id, title: 'Idea', type: 'note' });
			await saveContent(d.id, pmDoc('local note'));
			const local = await stateOf('documents', d.id);

			const res = await applyRemoteStates([
				withFields(local, { content: fv(pmDoc('remote note'), rc()) })
			]);

			expect(res.conflictCopies).toHaveLength(1);
			const ref = res.conflictCopies[0];
			expect(ref).toMatchObject({ table: 'projects', of: d.id });
			const copy = await db.projects.get(ref.pk as ProjectId);
			expect(copy).toMatchObject({
				name: 'Idea (conflict copy)',
				type: 'note',
				folderId: folder.id,
				tags: ['t1']
			});
			expect(copy?.metadata).toMatchObject({
				pinned: true,
				conflictOf: { documentId: d.id, clock: local.fields.content.clock }
			});
			const docs = await listDocumentsByProject(ref.pk as ProjectId);
			expect(docs).toHaveLength(1);
			expect(docs[0]).toMatchObject({
				title: 'Idea (conflict copy)',
				type: 'note',
				parentId: null,
				content: pmDoc('local note')
			});
			expect((await mustMeta('projects', ref.pk)).dirty).toBe(1);
			expect((await mustMeta('documents', docs[0].id)).dirty).toBe(1);
			// The original keeps its single document.
			expect(await listDocumentsByProject(p.id)).toHaveLength(1);
		});
	});

	describe('one copy per losing edit, across devices', () => {
		it('the copy id is derived from the document and the losing clock', async () => {
			const p = await createProject({ name: 'Book', type: 'book' });
			const ch = await createDocument({ projectId: p.id, title: 'Chapter', type: 'chapter' });
			await saveContent(ch.id, pmDoc('local'));
			const local = await stateOf('documents', ch.id);

			const res = await applyRemoteStates([
				withFields(local, { content: fv(pmDoc('remote'), rc()) })
			]);

			const loser = local.fields.content.clock;
			expect(res.conflictCopies).toEqual([
				{ table: 'documents', pk: conflictCopyId(ch.id, loser, 'document'), of: ch.id }
			]);
			expect(conflictCopyId(ch.id, loser, 'document')).toMatch(
				/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
			);
			expect(conflictCopyId(ch.id, loser, 'project')).not.toBe(
				conflictCopyId(ch.id, loser, 'document')
			);
			expect(conflictCopyId(ch.id, rc(), 'document')).not.toBe(
				conflictCopyId(ch.id, loser, 'document')
			);
		});

		it('a note copy derives both its project and its document id', async () => {
			const p = await createProject({ name: 'Idea', type: 'note' });
			const d = await createDocument({ projectId: p.id, title: 'Idea', type: 'note' });
			await saveContent(d.id, pmDoc('local'));
			const local = await stateOf('documents', d.id);

			const res = await applyRemoteStates([
				withFields(local, { content: fv(pmDoc('remote'), rc()) })
			]);

			const loser = local.fields.content.clock;
			const projectId = conflictCopyId(d.id, loser, 'project');
			expect(res.conflictCopies).toEqual([{ table: 'projects', pk: projectId, of: d.id }]);
			const docs = await listDocumentsByProject(projectId as ProjectId);
			expect(docs.map((x) => x.id)).toEqual([conflictCopyId(d.id, loser, 'document')]);
		});

		it("another device's copy of the same losing edit merges into this one", async () => {
			const p = await createProject({ name: 'Book', type: 'book' });
			const ch = await createDocument({ projectId: p.id, title: 'Chapter', type: 'chapter' });
			await saveContent(ch.id, pmDoc('local'));
			const local = await stateOf('documents', ch.id);
			const res = await applyRemoteStates([
				withFields(local, { content: fv(pmDoc('remote'), rc()) })
			]);
			const mine = await stateOf('documents', res.conflictCopies[0].pk);

			// The other device made the same copy (same id) at its own clock.
			const theirs = rc();
			const other: RecordState = {
				...mine,
				fields: Object.fromEntries(
					Object.entries(mine.fields).map(([k, f]) => [k, { ...f, clock: theirs }])
				)
			};
			const again = await applyRemoteStates([other]);

			expect(again.conflictCopies).toEqual([]);
			const copies = (await listDocumentsByProject(p.id)).filter((x) => x.metadata?.conflictOf);
			expect(copies.map((x) => [x.id, x.content])).toEqual([[mine.pk, pmDoc('local')]]);
		});

		it('a copy deleted here is not made again for the same losing edit', async () => {
			const p = await createProject({ name: 'Book', type: 'book' });
			const ch = await createDocument({ projectId: p.id, title: 'Chapter', type: 'chapter' });
			await saveContent(ch.id, pmDoc('local'));
			const local = await stateOf('documents', ch.id);
			const rowBefore = await db.documents.get(ch.id);
			const metaBefore = await mustMeta('documents', ch.id);
			const remote = withFields(local, { content: fv(pmDoc('remote'), rc()) });
			const first = await applyRemoteStates([remote]);
			await deleteDocument(first.conflictCopies[0].pk as DocumentId);

			// Re-detect the same conflict (same losing clock).
			await db.transaction('rw', [db.documents, db.syncMeta, db.syncState], async (tx) => {
				markRemoteApply(tx);
				await db.documents.put(rowBefore!);
				await db.syncMeta.put(metaBefore);
			});
			const again = await applyRemoteStates([remote]);

			expect(again.conflictCopies).toEqual([]);
			const copies = (await listDocumentsByProject(p.id)).filter((x) => x.metadata?.conflictOf);
			expect(copies).toEqual([]);
		});
	});

	describe('R15: unique conflict copy names', () => {
		it('two conflicts on one typeset file get distinct names', async () => {
			const p = await createProject({ name: 'Paper', type: 'typst' });
			const main = await createDocument({
				projectId: p.id,
				title: 'main.typ',
				type: 'typeset-file',
				engine: 'typst',
				content: '= Hello'
			});
			await saveContent(main.id, '= Local 1');
			const first = await applyRemoteStates([
				withFields(await stateOf('documents', main.id), { content: fv('= Remote 1', rc()) })
			]);
			await saveContent(main.id, '= Local 2');
			const second = await applyRemoteStates([
				withFields(await stateOf('documents', main.id), {
					content: fv('= Remote 2', rc(120_000))
				})
			]);

			const copies = [...first.conflictCopies, ...second.conflictCopies];
			expect(copies).toHaveLength(2);
			const rows = await Promise.all(copies.map((c) => db.documents.get(c.pk as DocumentId)));
			expect(rows.map((r) => [r?.title, r?.content])).toEqual([
				['main (conflict copy).typ', '= Local 1'],
				['main (conflict copy 2).typ', '= Local 2']
			]);
		});

		it('a book copy name is unique among its siblings', async () => {
			const p = await createProject({ name: 'Book', type: 'book' });
			const ch = await createDocument({ projectId: p.id, title: 'Chapter 3', type: 'chapter' });
			await createDocument({
				projectId: p.id,
				title: 'Chapter 3 (conflict copy)',
				type: 'chapter'
			});
			await saveContent(ch.id, pmDoc('local'));

			const res = await applyRemoteStates([
				withFields(await stateOf('documents', ch.id), { content: fv(pmDoc('remote'), rc()) })
			]);

			expect((await db.documents.get(res.conflictCopies[0].pk as DocumentId))?.title).toBe(
				'Chapter 3 (conflict copy 2)'
			);
		});

		it('a note copy project name is unique among all projects', async () => {
			const p = await createProject({ name: 'Idea', type: 'note' });
			const d = await createDocument({ projectId: p.id, title: 'Idea', type: 'note' });
			await createProject({ name: 'Idea (conflict copy)', type: 'book' });
			await saveContent(d.id, pmDoc('local'));

			const res = await applyRemoteStates([
				withFields(await stateOf('documents', d.id), { content: fv(pmDoc('remote'), rc()) })
			]);

			const copy = await db.projects.get(res.conflictCopies[0].pk as ProjectId);
			expect(copy?.name).toBe('Idea (conflict copy 2)');
			const docs = await listDocumentsByProject(copy!.id);
			expect(docs[0].title).toBe('Idea (conflict copy 2)');
		});
	});

	it('remote delete marker deletes the row', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const d = await createDocument({ projectId: p.id, title: 'A', type: 'chapter' });
		const a = await addAsset({
			projectId: p.id,
			kind: 'pdf',
			filename: 'a.pdf',
			blob: new Blob(['%PDF'])
		});
		const docMarker = marker('documents', d.id, (await mustMeta('documents', d.id)).clocks);
		const assetMarker = marker('assets', a.id, (await mustMeta('assets', a.id)).clocks);

		const res = await applyRemoteStates([docMarker, assetMarker]);

		expect(await db.documents.get(d.id)).toBeUndefined();
		expect(await db.assets.get(a.id)).toBeUndefined();
		expect(memory.has(a.blobRef)).toBe(false);
		expect(await mustMeta('assets', a.id)).toMatchObject({
			clocks: {},
			deleted: assetMarker.deleted,
			dirty: 0
		});
		expect(res.changed).toEqual(
			expect.arrayContaining([
				{ table: 'documents', pk: d.id },
				{ table: 'assets', pk: a.id }
			])
		);
	});

	it('edit the deleter never saw survives the marker', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const d = await createDocument({ projectId: p.id, title: 'A', type: 'chapter' });
		const seen = (await mustMeta('documents', d.id)).clocks;
		await saveContent(d.id, pmDoc('after the delete'));

		await applyRemoteStates([marker('documents', d.id, seen)]);

		expect((await db.documents.get(d.id))?.content).toEqual(pmDoc('after the delete'));
		const m = await mustMeta('documents', d.id);
		expect(m.deleted).toBeUndefined();
		expect(m.dirty).toBe(1);
	});

	it('F1: surviving document restores its deleted project from last', async () => {
		const p = await createProject({ name: 'Gone', type: 'book', tags: ['k'] });
		const ch = await createDocument({ projectId: p.id, title: 'Ch 2', type: 'chapter' });
		const chState = await stateOf('documents', ch.id);
		await deleteProject(p.id);
		const remote = withFields(chState, { content: fv(pmDoc('kept'), rc()) });

		const res = await applyRemoteStates([remote]);

		expect((await db.documents.get(ch.id))?.content).toEqual(pmDoc('kept'));
		expect(await db.projects.get(p.id)).toMatchObject({ name: 'Gone', type: 'book', tags: ['k'] });
		const pm = await mustMeta('projects', p.id);
		expect(pm.deleted).toBeUndefined();
		expect(pm.dirty).toBe(1);
		expect(Object.values(pm.clocks).every((c) => c > remote.fields.content.clock)).toBe(true);
		expect(res.changed).toContainEqual({ table: 'projects', pk: p.id });
	});

	it('F1 (same batch): a project deleted remotely is restored for an edit it never saw', async () => {
		const p = await createProject({ name: 'Gone', type: 'book' });
		const ch1 = await createDocument({ projectId: p.id, title: 'Ch 1', type: 'chapter' });
		const ch2 = await createDocument({ projectId: p.id, title: 'Ch 2', type: 'chapter' });
		const pMeta = await mustMeta('projects', p.id);
		const pState = await stateOf('projects', p.id);
		const seen1 = (await mustMeta('documents', ch1.id)).clocks;
		const seen2 = (await mustMeta('documents', ch2.id)).clocks;
		await saveContent(ch2.id, pmDoc('edited offline'));
		const projectMarker: RecordState = {
			table: 'projects',
			pk: p.id,
			fields: {},
			deleted: { at: rc(), seen: { ...pMeta.clocks }, last: pState.fields }
		};

		await applyRemoteStates([
			projectMarker,
			marker('documents', ch1.id, seen1),
			marker('documents', ch2.id, seen2)
		]);

		expect(await db.documents.get(ch1.id)).toBeUndefined();
		expect((await db.documents.get(ch2.id))?.content).toEqual(pmDoc('edited offline'));
		expect(await db.projects.get(p.id)).toMatchObject({ name: 'Gone' });
		expect((await mustMeta('projects', p.id)).deleted).toBeUndefined();
	});

	describe('R14: split cascades leave clean documents alone', () => {
		/** A book project with two chapters, everything pushed (clean). */
		async function cleanBook() {
			const p = await createProject({ name: 'Gone', type: 'book' });
			const d1 = await createDocument({ projectId: p.id, title: 'Ch 1', type: 'chapter' });
			const d2 = await createDocument({ projectId: p.id, title: 'Ch 2', type: 'chapter' });
			await markPushed(await listDirty()); // pushed: clean, contentBase advanced
			const projectMarker: RecordState = {
				table: 'projects',
				pk: p.id,
				fields: {},
				deleted: {
					at: rc(),
					seen: { ...(await mustMeta('projects', p.id)).clocks },
					last: (await stateOf('projects', p.id)).fields
				}
			};
			const seen1 = (await mustMeta('documents', d1.id)).clocks;
			const seen2 = (await mustMeta('documents', d2.id)).clocks;
			return { p, d1, d2, projectMarker, seen1, seen2 };
		}

		it('project marker first, document markers later: nothing is resurrected', async () => {
			const { p, d1, d2, projectMarker, seen1, seen2 } = await cleanBook();
			const before = await Promise.all([
				db.documents.get(d1.id),
				db.documents.get(d2.id),
				meta('documents', d1.id),
				meta('documents', d2.id)
			]);

			const first = await applyRemoteStates([projectMarker]);

			expect(await db.projects.get(p.id)).toBeUndefined();
			expect(
				await Promise.all([
					db.documents.get(d1.id),
					db.documents.get(d2.id),
					meta('documents', d1.id),
					meta('documents', d2.id)
				])
			).toEqual(before); // untouched: not moved, not re-stamped, still dirty 0
			expect(first.changed).toEqual([{ table: 'projects', pk: p.id }]);

			await applyRemoteStates([
				marker('documents', d1.id, seen1),
				marker('documents', d2.id, seen2)
			]);

			expect(await db.documents.get(d1.id)).toBeUndefined();
			expect(await db.documents.get(d2.id)).toBeUndefined();
			expect(await db.projects.get(p.id)).toBeUndefined();
			expect((await mustMeta('projects', p.id)).deleted).toBeDefined();
		});

		it('an unpushed local edit restores the project; clean siblings still go', async () => {
			const { p, d1, d2, projectMarker, seen1, seen2 } = await cleanBook();
			await saveContent(d2.id, pmDoc('unpushed')); // dirty: the deleter cannot have seen it
			const d1Meta = await mustMeta('documents', d1.id);

			await applyRemoteStates([projectMarker]);

			expect(await db.projects.get(p.id)).toMatchObject({ name: 'Gone' });
			expect((await mustMeta('projects', p.id)).deleted).toBeUndefined();
			expect((await db.documents.get(d2.id))?.content).toEqual(pmDoc('unpushed'));
			expect(await mustMeta('documents', d1.id)).toEqual(d1Meta); // clean sibling untouched

			await applyRemoteStates([
				marker('documents', d1.id, seen1),
				marker('documents', d2.id, seen2)
			]);

			expect(await db.documents.get(d1.id)).toBeUndefined();
			expect((await db.documents.get(d2.id))?.content).toEqual(pmDoc('unpushed'));
			expect(await db.projects.get(p.id)).toBeDefined();
		});

		it('F2: a binder folder marker first leaves clean children; a dirty child moves to root', async () => {
			const p = await createProject({ name: 'P', type: 'book' });
			const part = await createDocument({ projectId: p.id, title: 'Part', type: 'folder' });
			const clean = await createDocument({
				projectId: p.id,
				parentId: part.id,
				title: 'Clean',
				type: 'chapter'
			});
			const edited = await createDocument({
				projectId: p.id,
				parentId: part.id,
				title: 'Edited',
				type: 'chapter'
			});
			await markPushed(await listDirty()); // pushed: clean, contentBase advanced
			const partSeen = (await mustMeta('documents', part.id)).clocks;
			const cleanSeen = (await mustMeta('documents', clean.id)).clocks;
			const editedSeen = (await mustMeta('documents', edited.id)).clocks;
			await saveContent(edited.id, pmDoc('unpushed'));
			const cleanBefore = [await db.documents.get(clean.id), await meta('documents', clean.id)];

			await applyRemoteStates([marker('documents', part.id, partSeen)]);

			expect([await db.documents.get(clean.id), await meta('documents', clean.id)]).toEqual(
				cleanBefore
			);
			expect(await db.documents.get(edited.id)).toMatchObject({ parentId: null, order: 0 });

			await applyRemoteStates([
				marker('documents', clean.id, cleanSeen),
				marker('documents', edited.id, editedSeen)
			]);

			expect(await db.documents.get(clean.id)).toBeUndefined();
			expect(await db.documents.get(edited.id)).toMatchObject({
				parentId: null,
				content: pmDoc('unpushed')
			});
		});

		it('a document the deleter never knew (arriving live) restores its project', async () => {
			const p = await createProject({ name: 'Gone', type: 'book' });
			await createDocument({ projectId: p.id, title: 'Known', type: 'chapter' });
			await deleteProject(p.id);
			const c = rc();
			const unknown = liveState('documents', 'd-new', docState(p.id, 'Created elsewhere'), c);

			await applyRemoteStates([unknown]);

			expect(await db.projects.get(p.id)).toMatchObject({ name: 'Gone' });
			expect(await listDocumentsByProject(p.id)).toHaveLength(1);
		});

		/** The clocks a deleter that had seen `state` records as its marker's `seen`. */
		const seenOf = (state: RecordState): Record<string, Hlc> =>
			Object.fromEntries(Object.entries(state.fields).map(([u, f]) => [u, f.clock]));

		/** Book with binder folder Part > X, all pushed; the deleter's pre-delete edit of X. */
		async function partWithChild() {
			const p = await createProject({ name: 'P', type: 'book' });
			const part = await createDocument({ projectId: p.id, title: 'Part', type: 'folder' });
			const x = await createDocument({
				projectId: p.id,
				parentId: part.id,
				title: 'X',
				type: 'chapter'
			});
			await markPushed(await listDirty()); // pushed: clean, contentBase advanced
			const remoteX = withFields(await stateOf('documents', x.id), {
				content: fv(pmDoc('edited before the delete'), rc())
			});
			const partMarker = marker(
				'documents',
				part.id,
				(await mustMeta('documents', part.id)).clocks
			);
			return { part, x, remoteX, partMarker };
		}

		it("R17 (F2): a clean child arriving live with its parent's marker is not moved", async () => {
			// The deleter edited X and pushed it, then deleted Part: Part's marker went in
			// one push and X's in a later one, so X's pre-delete state shares Part's batch.
			const { part, x, remoteX, partMarker } = await partWithChild();
			const placementBefore = (await mustMeta('documents', x.id)).clocks.placement;

			await applyRemoteStates([remoteX, partMarker]);

			expect(await db.documents.get(part.id)).toBeUndefined();
			expect(await db.documents.get(x.id)).toMatchObject({
				parentId: part.id,
				content: pmDoc('edited before the delete')
			});
			const m = await mustMeta('documents', x.id);
			expect(m.clocks.placement).toBe(placementBefore); // not re-stamped
			expect(m.dirty).toBe(0);

			await applyRemoteStates([marker('documents', x.id, seenOf(remoteX))]);

			expect(await db.documents.get(x.id)).toBeUndefined();
			expect(await db.documents.get(part.id)).toBeUndefined();
			expect((await mustMeta('documents', x.id)).deleted).toBeDefined();
		});

		it('R17 (F2): an arriving child with an unpushed local edit still moves to root', async () => {
			const { x, remoteX, partMarker } = await partWithChild();
			await updateDocument(x.id, { status: 'drafting' }); // unpushed: the deleter never saw it

			await applyRemoteStates([remoteX, partMarker]);

			expect(await db.documents.get(x.id)).toMatchObject({
				parentId: null,
				status: 'drafting',
				content: pmDoc('edited before the delete')
			});
		});

		it("R17 (F1): a clean document arriving live with its project's marker restores nothing", async () => {
			const { p, d1, projectMarker } = await cleanBook();
			const remoteD1 = withFields(await stateOf('documents', d1.id), {
				content: fv(pmDoc('edited before the delete'), rc())
			});

			await applyRemoteStates([remoteD1, projectMarker]);

			expect(await db.projects.get(p.id)).toBeUndefined();
			expect((await db.documents.get(d1.id))?.content).toEqual(pmDoc('edited before the delete'));
			expect((await mustMeta('documents', d1.id)).dirty).toBe(0);

			await applyRemoteStates([marker('documents', d1.id, seenOf(remoteD1))]);

			expect(await db.documents.get(d1.id)).toBeUndefined();
			expect(await db.projects.get(p.id)).toBeUndefined();
		});
	});

	it('orphan document is stored and left alone', async () => {
		const c = rc();
		const doc = liveState('documents', 'd-early', docState('p-late', 'Early'), c);

		await applyRemoteStates([doc]);

		expect(await db.documents.get('d-early' as DocumentId)).toBeDefined();
		expect(await db.projects.count()).toBe(0);
		expect(await meta('projects', 'p-late')).toBeUndefined();

		const project = liveState(
			'projects',
			'p-late',
			{ name: 'Late', type: 'book', folderId: null, tags: [], createdAt: 1, updatedAt: 1 },
			rc()
		);
		await applyRemoteStates([project]);
		const docs = await listDocumentsByProject('p-late' as ProjectId);
		expect(docs.map((d) => d.id)).toEqual(['d-early']);
	});

	it('F2: child of a deleted binder folder moves to root', async () => {
		// The child was created here and never pushed (dirty), so the deleter cannot have seen it.
		const p = await createProject({ name: 'P', type: 'book' });
		await createDocument({ projectId: p.id, title: 'Intro', type: 'chapter' });
		const part = await createDocument({ projectId: p.id, title: 'Part', type: 'folder' });
		const child = await createDocument({
			projectId: p.id,
			parentId: part.id,
			title: 'Child',
			type: 'chapter'
		});
		const placementBefore = (await mustMeta('documents', child.id)).clocks.placement;
		const folderMarker = marker(
			'documents',
			part.id,
			(await mustMeta('documents', part.id)).clocks
		);

		const res = await applyRemoteStates([folderMarker]);

		expect(await db.documents.get(part.id)).toBeUndefined();
		expect(await db.documents.get(child.id)).toMatchObject({ parentId: null, order: 1 });
		const m = await mustMeta('documents', child.id);
		expect(m.clocks.placement > placementBefore).toBe(true);
		expect(m.dirty).toBe(1);
		expect(res.changed).toContainEqual({ table: 'documents', pk: child.id });
	});

	it('F2: an incoming child whose parent was deleted locally moves to root', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const part = await createDocument({ projectId: p.id, title: 'Part', type: 'folder' });
		const child = await createDocument({
			projectId: p.id,
			parentId: part.id,
			title: 'Child',
			type: 'chapter'
		});
		const childState = await stateOf('documents', child.id);
		await deleteDocument(part.id);

		await applyRemoteStates([withFields(childState, { content: fv(pmDoc('edited'), rc()) })]);

		expect(await db.documents.get(child.id)).toMatchObject({
			parentId: null,
			order: 0,
			content: pmDoc('edited')
		});
	});

	it('F3: project in a deleted dashboard folder gets folderId null', async () => {
		const f = await createFolder('Old');
		const p = await createProject({ name: 'P', type: 'book', folderId: f.id });
		const before = (await mustMeta('projects', p.id)).clocks.folderId;

		await applyRemoteStates([marker('folders', f.id, (await mustMeta('folders', f.id)).clocks)]);

		expect(await db.folders.get(f.id)).toBeUndefined();
		expect((await db.projects.get(p.id))?.folderId).toBeNull();
		const m = await mustMeta('projects', p.id);
		expect(m.clocks.folderId > before).toBe(true);
		expect(m.dirty).toBe(1);
	});

	it('F4: cyclic move is dropped', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const a = await createDocument({ projectId: p.id, title: 'A', type: 'chapter' });
		const b = await createDocument({ projectId: p.id, title: 'B', type: 'chapter' });
		await moveDocument(p.id, a.id, b.id, 0); // local: A under B
		const bLocal = await stateOf('documents', b.id);
		const incoming = rc();

		await applyRemoteStates([
			withFields(bLocal, { placement: fv({ parentId: a.id, order: 0 }, incoming) })
		]);

		expect((await db.documents.get(a.id))?.parentId).toBe(b.id);
		const bRow = await db.documents.get(b.id);
		expect({ parentId: bRow?.parentId, order: bRow?.order }).toEqual(bLocal.fields.placement.value);
		const m = await mustMeta('documents', b.id);
		expect(m.clocks.placement > incoming).toBe(true);
		expect(m.dirty).toBe(1);
	});

	it('F5: GC marker for a referenced embed diagram is refused', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const embedId = 'embed-1';
		await createDocument({
			projectId: p.id,
			title: 'With drawing',
			type: 'chapter',
			content: { type: 'doc', content: [{ type: 'excalidrawEmbed', attrs: { embedId } }] }
		});
		const kept = await saveScene({ ownerRef: embedId, scene: sceneBlob([el('x')]) });
		const orphan = await saveScene({ ownerRef: 'embed-gone', scene: sceneBlob([el('y')]) });
		const keptMarker = marker('diagrams', kept.id, (await mustMeta('diagrams', kept.id)).clocks);
		const orphanMarker = marker(
			'diagrams',
			orphan.id,
			(await mustMeta('diagrams', orphan.id)).clocks
		);

		await applyRemoteStates([keptMarker, orphanMarker]);

		expect(await db.diagrams.get(kept.id)).toBeDefined();
		expect(memory.has(kept.sceneRef)).toBe(true);
		const m = await mustMeta('diagrams', kept.id);
		expect(m.deleted).toBeUndefined();
		expect(m.dirty).toBe(1);
		expect(m.clocks.scene > keptMarker.deleted!.at).toBe(true);
		expect(m.clocks.ownerRef > keptMarker.deleted!.at).toBe(true);

		// An unreferenced embed's marker is applied, blobs and all.
		expect(await db.diagrams.get(orphan.id)).toBeUndefined();
		expect(memory.has(orphan.sceneRef)).toBe(false);
	});

	it('settings on join: remote wins with preferRemoteSettings', async () => {
		await setSetting('theme', 'dark');
		const older = formatHlc(Date.now() - 60_000, 0, DEV);
		const remote = liveState('settings', 'theme', { value: 'light' }, older);

		await applyRemoteStates([remote]);
		expect((await db.settings.get('theme'))?.value).toBe('dark');
		expect((await mustMeta('settings', 'theme')).dirty).toBe(1);

		await applyRemoteStates([remote], { preferRemoteSettings: true });
		expect((await db.settings.get('theme'))?.value).toBe('light');
		expect((await mustMeta('settings', 'theme')).dirty).toBe(0);
	});

	it('device-local settings are never applied', async () => {
		await applyRemoteStates([
			liveState('settings', 'panes:book', { value: { left: 1 } }, rc()),
			liveState('settings', 'latex.storeEndpoint', { value: 'https://x' }, rc())
		]);
		expect(await db.settings.count()).toBe(0);
		expect(await db.syncMeta.count()).toBe(0);
	});

	it('asset blob is in OPFS before its record', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const id = 'asset-new';
		const seen: string[] = [];
		vi.mocked(opfs.writeBlob).mockImplementation(async (path, blob) => {
			seen.push(`${path}:${(await db.assets.get(id as never)) ? 'record' : 'no-record'}`);
			memory.set(path, blob);
		});
		const state = liveState(
			'assets',
			id,
			{ projectId: p.id, kind: 'pdf', filename: 'x.pdf', meta: {}, blob: new Blob(['%PDF-r']) },
			rc()
		);

		await applyRemoteStates([state]);

		const path = `assets/${p.id}/${id}`;
		expect(seen).toEqual([`${path}:no-record`]);
		expect(await db.assets.get(id as never)).toMatchObject({ blobRef: path, filename: 'x.pdf' });
		expect(await memory.get(path)!.text()).toBe('%PDF-r');
		expect((await mustMeta('assets', id)).dirty).toBe(0);
	});

	it('an asset without its blob is deferred', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const state = liveState(
			'assets',
			'asset-noblob',
			{ projectId: p.id, kind: 'pdf', filename: 'x.pdf', meta: {} },
			rc()
		);

		const res = await applyRemoteStates([state]);

		expect(res.deferred).toEqual([state]);
		expect(await db.assets.get('asset-noblob' as never)).toBeUndefined();
		expect(await meta('assets', 'asset-noblob')).toBeUndefined();
	});

	it('an existing asset whose blob is missing everywhere is not deferred', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const a = await addAsset({
			projectId: p.id,
			kind: 'pdf',
			filename: 'a.pdf',
			blob: new Blob(['%PDF'])
		});
		memory.delete(a.blobRef); // evicted here, and the remote has no blob either
		const local = await stateOf('assets', a.id);
		const remote = withFields(local, { filename: fv('renamed.pdf', rc()) });

		const res = await applyRemoteStates([remote]);

		expect(res.deferred).toEqual([]);
		expect((await db.assets.get(a.id))?.filename).toBe('renamed.pdf');
	});

	it('diagram scenes merge and write a versioned scene', async () => {
		const p = await createProject({ name: 'Drawing', type: 'diagram' });
		const rec = await saveScene({
			ownerRef: p.id,
			scene: sceneBlob([el('x')]),
			thumbnail: new Blob(['<svg>local</svg>'])
		});
		const local = await stateOf('diagrams', rec.id);
		const remoteClock = rc();
		const remoteScene: SceneValue = {
			scene: { type: 'excalidraw', elements: [el('y')] },
			thumbnail: '<svg>remote</svg>'
		};

		const res = await applyRemoteStates([
			withFields(local, { scene: fv(remoteScene, remoteClock) })
		]);

		const row = await db.diagrams.get(rec.id);
		expect(row?.sceneRef).toBe(`diagrams/${rec.id}/scene-${remoteClock}`);
		expect(await blobIds(row!.sceneRef)).toEqual(['x', 'y']);
		expect(row?.thumbnail).toBe(`diagrams/${rec.id}/thumbnail-${remoteClock}`);
		expect(await memory.get(row!.thumbnail)!.text()).toBe('<svg>remote</svg>');
		const m = await mustMeta('diagrams', rec.id);
		expect(m.clocks.scene > remoteClock).toBe(true); // the union is a new value: restamped
		expect(m.dirty).toBe(1);
		expect(res.changed).toContainEqual({ table: 'diagrams', pk: rec.id });

		// A later remote scene supersedes the versioned blobs, which are then removed.
		const next = await stateOf('diagrams', rec.id);
		const laterClock = rc(120_000);
		const laterScene: SceneValue = {
			scene: { type: 'excalidraw', elements: [el('x'), el('y'), el('z')] },
			thumbnail: '<svg>later</svg>'
		};
		await applyRemoteStates([withFields(next, { scene: fv(laterScene, laterClock) })]);
		const row2 = await db.diagrams.get(rec.id);
		expect(row2?.sceneRef).toBe(`diagrams/${rec.id}/scene-${laterClock}`);
		expect(await blobIds(row2!.sceneRef)).toEqual(['x', 'y', 'z']);
		expect(memory.has(row!.sceneRef)).toBe(false);
		expect(memory.has(row!.thumbnail)).toBe(false);
		expect((await mustMeta('diagrams', rec.id)).clocks.scene).toBe(laterClock);
	});

	it('diagram changed locally during apply is deferred', async () => {
		const p = await createProject({ name: 'Drawing', type: 'diagram' });
		const rec = await saveScene({ ownerRef: p.id, scene: sceneBlob([el('x')]) });
		const local = await stateOf('diagrams', rec.id);
		const remote = withFields(local, {
			scene: fv({ scene: { type: 'excalidraw', elements: [el('y')] }, thumbnail: null }, rc())
		});
		const phaseA: string[] = [];
		vi.mocked(opfs.writeBlob).mockImplementation(async (path, blob) => {
			memory.set(path, blob);
			if (path.includes('/scene-') && phaseA.length === 0) {
				phaseA.push(path);
				await saveScene({ id: rec.id, ownerRef: p.id, scene: sceneBlob([el('x'), el('z')]) });
			}
		});

		const res = await applyRemoteStates([remote]);

		expect(res.deferred).toEqual([remote]);
		expect(res.changed).toEqual([]);
		expect(phaseA).toHaveLength(1);
		expect(memory.has(phaseA[0])).toBe(false);
		const row = await db.diagrams.get(rec.id);
		expect(row?.sceneRef).toBe(`diagrams/${rec.id}/scene`);
		expect(await blobIds(row!.sceneRef)).toEqual(['x', 'z']);
	});

	it('apply is all-or-nothing when a write throws', async () => {
		const c = rc();
		const ids = ['d-1', 'd-2', 'd-3'];
		const batch = ids.map((id, i) => liveState('documents', id, docState('p-x', id, i), c));
		const hook = (primKey: unknown) => {
			if (primKey === ids[2]) throw new Error('injected write failure');
		};
		db.documents.hook('creating', hook);
		try {
			await expect(applyRemoteStates(batch)).rejects.toThrow();
		} finally {
			db.documents.hook('creating').unsubscribe(hook);
		}
		for (const id of ids) {
			expect(await db.documents.get(id as DocumentId)).toBeUndefined();
			expect(await meta('documents', id)).toBeUndefined();
		}
	});

	it('touches OPFS only outside the record transaction', async () => {
		const calls: { name: string; inTx: boolean }[] = [];
		const record = (name: string) => calls.push({ name, inTx: Dexie.currentTransaction !== null });
		vi.mocked(opfs.writeBlob).mockImplementation(async (path, blob) => {
			record('writeBlob');
			await opfsImpl.writeBlob(path, blob);
		});
		vi.mocked(opfs.readBlob).mockImplementation(async (path) => {
			record('readBlob');
			return opfsImpl.readBlob(path);
		});
		vi.mocked(opfs.deleteBlob).mockImplementation(async (path) => {
			record('deleteBlob');
			await opfsImpl.deleteBlob(path);
		});
		vi.mocked(opfs.blobExists).mockImplementation(async (path) => {
			record('blobExists');
			return opfsImpl.blobExists(path);
		});
		vi.mocked(opfs.deleteTree).mockImplementation(async (path) => {
			record('deleteTree');
			await opfsImpl.deleteTree(path);
		});
		const p = await createProject({ name: 'P', type: 'diagram' });
		const drawing = await saveScene({ ownerRef: p.id, scene: sceneBlob([el('x')]) });
		const gone = await saveScene({ ownerRef: 'embed-gone', scene: sceneBlob([el('g')]) });
		const old = await addAsset({
			projectId: p.id,
			kind: 'pdf',
			filename: 'o.pdf',
			blob: new Blob(['o'])
		});
		const drawingState = await stateOf('diagrams', drawing.id);
		calls.length = 0;

		await applyRemoteStates([
			withFields(drawingState, {
				scene: fv({ scene: { elements: [el('y')] }, thumbnail: '<svg/>' }, rc())
			}),
			marker('diagrams', gone.id, (await mustMeta('diagrams', gone.id)).clocks),
			marker('assets', old.id, (await mustMeta('assets', old.id)).clocks),
			liveState(
				'assets',
				'asset-in',
				{ projectId: p.id, kind: 'pdf', filename: 'n.pdf', meta: {}, blob: new Blob(['n']) },
				rc()
			)
		]);

		expect(new Set(calls.map((c) => c.name))).toEqual(
			new Set(['writeBlob', 'readBlob', 'deleteBlob', 'blobExists', 'deleteTree'])
		);
		expect(calls.filter((c) => c.inTx)).toEqual([]);
	});

	it('refuses to run inside another transaction', async () => {
		await expect(db.transaction('rw', db.settings, () => applyRemoteStates([]))).rejects.toThrow(
			/transaction/
		);
	});

	it('later local edit orders after applied remote clocks', async () => {
		const future = formatHlc(Date.now() + 3_600_000, 0, DEV);
		await applyRemoteStates([
			liveState('documents', 'd-future', docState('p-f', 'Future'), future)
		]);
		await saveContent('d-future' as DocumentId, pmDoc('mine'));
		expect((await mustMeta('documents', 'd-future')).clocks.content > future).toBe(true);
	});
});
