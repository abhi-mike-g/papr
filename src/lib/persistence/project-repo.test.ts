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
	getProject,
	listProjects,
	updateProject
} from './project-repo';
import { createDocument } from './document-repo';
import { takeSnapshot } from './snapshot-repo';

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
});
