import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./opfs', () => ({
	writeBlob: vi.fn(async () => {}),
	readBlob: vi.fn(async () => null),
	deleteBlob: vi.fn(async () => {}),
	blobExists: vi.fn(async () => false),
	deleteTree: vi.fn(async () => {})
}));

import { db } from './db';
import { deleteTree } from './opfs';
import {
	createProject,
	deleteProject,
	duplicateProject,
	getProject,
	listProjects,
	updateProject,
	updateProjectMetadata
} from './project-repo';
import {
	createDocument,
	getDocument,
	listChildren,
	listDocumentsByProject,
	saveContent
} from './document-repo';
import { takeSnapshot } from './snapshot-repo';
import type { PmDocJson } from '$lib/shared/types';

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
	vi.clearAllMocks();
});

describe('project-repo', () => {
	it('creates and reads back a project (save → reload round-trip)', async () => {
		const created = await createProject({ name: 'Thesis', type: 'book', tags: ['phd'] });
		const loaded = await getProject(created.id);
		expect(loaded).toEqual(created);
		expect(loaded?.type).toBe('book');
		expect(loaded?.tags).toEqual(['phd']);
		expect(loaded?.folderId).toBeNull();
	});

	it('lists projects most-recently-updated first', async () => {
		const a = await createProject({ name: 'A', type: 'note' });
		const b = await createProject({ name: 'B', type: 'typst' });
		// updatedAt is ms-resolution — outrun B's timestamp or the order ties.
		await new Promise((r) => setTimeout(r, 2));
		await updateProject(a.id, { name: 'A2' });
		const names = (await listProjects()).map((p) => p.name);
		expect(names).toEqual(['A2', 'B']);
		expect((await getProject(b.id))?.name).toBe('B');
	});

	it('updateProject patches fields and bumps updatedAt', async () => {
		const p = await createProject({ name: 'X', type: 'note' });
		const before = p.updatedAt;
		await new Promise((r) => setTimeout(r, 2));
		await updateProject(p.id, { name: 'Y' });
		const loaded = await getProject(p.id);
		expect(loaded?.name).toBe('Y');
		expect(loaded?.updatedAt).toBeGreaterThan(before);
	});

	it('updateProjectMetadata merges one field onto the STORED metadata', async () => {
		const p = await createProject({ name: 'Book', type: 'book', metadata: { a: 1, b: 2 } });
		const merged = await updateProjectMetadata(p.id, { b: 3, c: 4 });
		expect(merged).toEqual({ a: 1, b: 3, c: 4 });
		expect((await getProject(p.id))?.metadata).toEqual({ a: 1, b: 3, c: 4 });
	});

	it("updateProjectMetadata never resurrects the caller's stale copy", async () => {
		// Two features share one metadata record. Each used to write
		// `{ ...mountedProject.metadata, itsField }` — so the second write erased
		// what the first had just stored.
		const mounted = await createProject({ name: 'Book', type: 'book' });
		await updateProjectMetadata(mounted.id, { labels: ['POV'] });
		await updateProjectMetadata(mounted.id, { pageSetup: { size: 'letter' } });
		expect(mounted.metadata).toEqual({}); // the mounted copy never learns of either
		expect((await getProject(mounted.id))?.metadata).toEqual({
			labels: ['POV'],
			pageSetup: { size: 'letter' }
		});
	});

	it('updateProjectMetadata rejects for a project that does not exist', async () => {
		await expect(updateProjectMetadata('nope' as never, { a: 1 })).rejects.toThrow('no project');
	});

	it('deleteProject cascades documents, snapshots and OPFS trees', async () => {
		const p = await createProject({ name: 'Doomed', type: 'book' });
		const doc = await createDocument({ projectId: p.id, title: 'ch1', type: 'chapter' });
		await takeSnapshot(doc.id, { type: 'doc' });
		await db.assets.add({
			id: crypto.randomUUID() as never,
			projectId: p.id,
			kind: 'pdf',
			blobRef: `assets/${p.id}/x`,
			filename: 'x.pdf',
			meta: {}
		});

		await deleteProject(p.id);

		expect(await getProject(p.id)).toBeUndefined();
		expect(await db.documents.count()).toBe(0);
		expect(await db.snapshots.count()).toBe(0);
		expect(await db.assets.count()).toBe(0);
		expect(deleteTree).toHaveBeenCalledWith(`assets/${p.id}`);
	});

	it('organize: folder + tag assignment persists (feeds FR-002 filtering)', async () => {
		const folderId = crypto.randomUUID() as never;
		const p = await createProject({ name: 'Loose', type: 'note' });
		await updateProject(p.id, { folderId, tags: ['phd', 'writing'] });
		const loaded = await getProject(p.id);
		expect(loaded?.folderId).toBe(folderId);
		expect(loaded?.tags).toEqual(['phd', 'writing']);
	});

	it('duplicateProject deep-copies the document tree with fresh ids', async () => {
		const p = await createProject({ name: 'Original', type: 'book', tags: ['x'] });
		const part = await createDocument({ projectId: p.id, title: 'Part', type: 'folder' });
		const ch1 = await createDocument({
			projectId: p.id,
			parentId: part.id,
			title: 'Chapter 1',
			type: 'chapter'
		});
		const pm: PmDocJson = {
			type: 'doc',
			content: [{ type: 'paragraph', content: [{ type: 'text', text: 'body' }] }]
		};
		await saveContent(ch1.id, pm);
		await updateProject(p.id, {}); // no-op to exercise updatedAt path

		const copy = await duplicateProject(p.id);

		expect(copy.id).not.toBe(p.id);
		expect(copy.name).toBe('Original (copy)');
		expect(copy.type).toBe('book');
		expect(copy.tags).toEqual(['x']);

		const originalDocs = await listDocumentsByProject(p.id);
		const copyDocs = await listDocumentsByProject(copy.id);
		expect(copyDocs).toHaveLength(originalDocs.length);

		// Tree shape preserved: one root folder with one chapter child.
		const roots = await listChildren(copy.id, null);
		expect(roots.map((d) => d.title)).toEqual(['Part']);
		const children = await listChildren(copy.id, roots[0].id);
		expect(children.map((d) => d.title)).toEqual(['Chapter 1']);

		// Content deep-copied, not shared, and ids are new.
		const copiedChapter = children[0];
		expect(copiedChapter.id).not.toBe(ch1.id);
		expect(copiedChapter.content).toEqual(pm);
		expect(copiedChapter.projectId).toBe(copy.id);
	});

	it('duplicated documents are independent of the original', async () => {
		const p = await createProject({ name: 'Src', type: 'note' });
		const d = await createDocument({ projectId: p.id, title: 'Doc', type: 'note' });
		await saveContent(d.id, { type: 'doc', content: [] });

		const copy = await duplicateProject(p.id);
		const copyDoc = (await listDocumentsByProject(copy.id))[0];

		// Edit the copy; the original must not change.
		await saveContent(copyDoc.id, {
			type: 'doc',
			content: [{ type: 'paragraph', content: [{ type: 'text', text: 'changed' }] }]
		});
		expect((await getDocument(d.id))?.content).toEqual({ type: 'doc', content: [] });
	});
});
