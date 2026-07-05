import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { createFolder, deleteFolder, listFolders, renameFolder } from './folder-repo';
import { createProject, getProject } from './project-repo';
import { updateProject } from './project-repo';

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
});

describe('folder-repo', () => {
	it('creates folders with sequential order and lists them in order', async () => {
		const a = await createFolder('Fiction');
		const b = await createFolder('Research');
		expect(a.order).toBe(0);
		expect(b.order).toBe(1);
		expect((await listFolders()).map((f) => f.name)).toEqual(['Fiction', 'Research']);
	});

	it('renames a folder', async () => {
		const f = await createFolder('Drafts');
		await renameFolder(f.id, 'Old drafts');
		expect((await listFolders())[0].name).toBe('Old drafts');
	});

	it('deleteFolder unassigns projects instead of deleting them (FR-005 groundwork)', async () => {
		const f = await createFolder('Uni');
		const p = await createProject({ name: 'Thesis', type: 'book' });
		await updateProject(p.id, { folderId: f.id });

		await deleteFolder(f.id);

		expect(await listFolders()).toHaveLength(0);
		const loaded = await getProject(p.id);
		expect(loaded).toBeDefined();
		expect(loaded?.folderId).toBeNull();
	});
});
