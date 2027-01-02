import { beforeEach, describe, expect, it, vi } from 'vitest';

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

import { db } from '../db';
import { createProject } from '../project-repo';
import { createDocument, saveContent, deleteDocument, updateDocument } from '../document-repo';
import { addAsset } from '../asset-repo';
import { saveScene } from '../diagram-repo';
import { markRemoteApply } from './capture';
import { HLC_ZERO, maxHlc } from './hlc';
import {
	getCursor,
	listDirty,
	markAllDirty,
	markPushed,
	readRecordState,
	setCursor
} from './local-state';
import type { Hlc, SyncedTable } from './types';

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
	await db.syncMeta.clear();
	memory.clear();
});

describe('local state read side (FR-140)', () => {
	it('reads a live document with its clocks', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const d = await createDocument({ projectId: p.id, title: 'A', type: 'chapter' });
		const s = await readRecordState('documents', d.id);
		const m = await db.syncMeta.get(['documents', d.id]);
		expect(s?.fields.title.value).toBe('A');
		expect(s?.fields.title.clock).toBe(m!.clocks.title);
		expect(s?.deleted).toBeUndefined();
	});

	it('reads a diagram scene and thumbnail from OPFS', async () => {
		const elements = [{ id: 'e1' }];
		const rec = await saveScene({
			ownerRef: 'proj',
			scene: new Blob([JSON.stringify({ elements })]),
			thumbnail: new Blob(['<svg/>'])
		});
		const s = await readRecordState('diagrams', rec.id);
		const v = s!.fields.scene.value as { scene: { elements: unknown[] }; thumbnail: string };
		expect(v.scene.elements).toEqual(elements);
		expect(v.thumbnail).toBe('<svg/>');
		expect(s!.fields.scene.clock > HLC_ZERO).toBe(true);
	});

	it('falls back to an empty scene when the blob is missing or invalid', async () => {
		const rec = await saveScene({ ownerRef: 'proj', scene: new Blob(['not json']) });
		const s = await readRecordState('diagrams', rec.id);
		expect(s!.fields.scene.value).toEqual({ scene: { elements: [] }, thumbnail: null });
	});

	it('reads an asset blob', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const a = await addAsset({
			projectId: p.id,
			kind: 'pdf',
			filename: 'a.pdf',
			blob: new Blob(['%PDF'])
		});
		const s = await readRecordState('assets', a.id);
		expect(await (s!.fields.blob.value as Blob).text()).toBe('%PDF');
		memory.delete(a.blobRef);
		expect((await readRecordState('assets', a.id))!.fields.blob).toBeUndefined();
	});

	it('reads a deleted record as a marker', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const d = await createDocument({ projectId: p.id, title: 'A', type: 'chapter' });
		await deleteDocument(d.id);
		const s = await readRecordState('documents', d.id);
		expect(s?.fields).toEqual({});
		expect(s?.deleted).toBeDefined();
		expect(await readRecordState('documents', 'nope')).toBeNull();
	});

	it('listDirty returns dirty records only, up to limit', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		await createDocument({ projectId: p.id, title: 'A', type: 'chapter' });
		await createDocument({ projectId: p.id, title: 'B', type: 'chapter' });
		expect(await listDirty()).toHaveLength(3);
		expect(await listDirty(2)).toHaveLength(2);
		await db.syncMeta.toCollection().modify({ dirty: 0 });
		expect(await listDirty()).toHaveLength(0);
		await markAllDirty();
		expect(await listDirty()).toHaveLength(3);
	});

	it('listDirty pages by key: each page continues after the last one', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		for (const title of ['A', 'B', 'C', 'D'])
			await createDocument({ projectId: p.id, title, type: 'chapter' });
		const all = (await listDirty()).map((s) => `${s.table}:${s.pk}`);
		expect(all).toHaveLength(5);

		const seen: string[] = [];
		let after: [SyncedTable, string] | undefined;
		for (let guard = 0; guard < 10; guard++) {
			const page = await listDirty(2, after);
			if (page.length === 0) break;
			expect(page.length).toBeLessThanOrEqual(2);
			seen.push(...page.map((s) => `${s.table}:${s.pk}`));
			const last = page[page.length - 1];
			after = [last.table, last.pk];
		}
		expect(seen).toEqual(all);
	});

	it('a live meta whose row is gone (deleted without capture) becomes a delete marker', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const d = await createDocument({ projectId: p.id, title: 'A', type: 'chapter' });
		await markPushed(await listDirty()); // pushed once: contentBase set
		await updateDocument(d.id, { title: 'A2' }); // an unpushed edit: dirty again
		const before = (await db.syncMeta.get(['documents', d.id]))!;
		expect(before.contentBase).toBeDefined();
		// E.g. a tab still running pre-sync code: the row goes, its meta stays live.
		await db.transaction('rw', [db.documents, db.syncMeta, db.syncState], async (tx) => {
			markRemoteApply(tx);
			await db.documents.delete(d.id);
		});

		const states = await listDirty();
		const s = states.find((x) => x.pk === d.id);
		expect(s?.fields).toEqual({});
		expect(s?.deleted?.seen).toEqual(before.clocks);
		const at = s!.deleted!.at;
		expect(at > maxHlc(...Object.values(before.clocks))).toBe(true);

		const m = (await db.syncMeta.get(['documents', d.id]))!;
		expect(m).toMatchObject({ clocks: {}, dirty: 1, deleted: { at, seen: before.clocks } });
		expect(m.contentBase).toBe(before.contentBase);
		expect((await db.syncState.get('hlc'))?.value).toBe(at);
		// The marker is an ordinary pushed state now: markPushed clears it.
		await markPushed(states);
		expect((await db.syncMeta.get(['documents', d.id]))!.dirty).toBe(0);
	});

	it('markPushed clears dirty unless the record changed meanwhile', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const d = await createDocument({ projectId: p.id, title: 'A', type: 'chapter' });
		const state = (await readRecordState('documents', d.id))!;
		await saveContent(d.id, 'again');
		await markPushed([state]);
		const m = await db.syncMeta.get(['documents', d.id]);
		expect(m!.dirty).toBe(1);
		expect(m!.contentBase).toBe(state.fields.content.clock);

		const fresh = (await readRecordState('documents', d.id))!;
		await markPushed([fresh]);
		const m2 = await db.syncMeta.get(['documents', d.id]);
		expect(m2!.dirty).toBe(0);
		expect(m2!.contentBase).toBe(fresh.fields.content.clock as Hlc);
	});

	it('a removed unit reads as an absent tombstone, so markPushed can clear dirty', async () => {
		const p = await createProject({ name: 'P', type: 'book' });
		const d = await createDocument({ projectId: p.id, title: 'A', type: 'chapter' });
		await updateDocument(d.id, { metadata: { corkboard: { x: 1, y: 2 } } });
		await updateDocument(d.id, { metadata: {} });
		const m = await db.syncMeta.get(['documents', d.id]);
		const state = (await readRecordState('documents', d.id))!;
		expect(state.fields['metadata.corkboard']).toEqual({
			absent: true,
			clock: m!.clocks['metadata.corkboard']
		});
		await markPushed([state]);
		expect((await db.syncMeta.get(['documents', d.id]))!.dirty).toBe(0);
	});

	it('cursor defaults to 0 and persists', async () => {
		expect(await getCursor()).toBe(0);
		await setCursor(42);
		expect(await getCursor()).toBe(42);
	});
});

describe('saveScene cleanup', () => {
	it('removes a superseded versioned scene blob', async () => {
		const rec = await saveScene({ ownerRef: 'o', scene: new Blob(['{}']) });
		const old = `diagrams/${rec.id}/scene-x`;
		memory.set(old, new Blob(['{}']));
		await db.diagrams.update(rec.id, { sceneRef: old });
		await saveScene({ id: rec.id, ownerRef: 'o', scene: new Blob(['{"a":1}']) });
		expect(memory.has(old)).toBe(false);
		expect(memory.has(`diagrams/${rec.id}/scene`)).toBe(true);
	});
});
