// Revert + safety-snapshot ordering (FR-082): safety copy of the pre-revert
// state is taken BEFORE content is replaced, so a failure mid-revert never
// loses current work.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '$lib/persistence/db';
import { createDocument, getDocument, saveContent } from '$lib/persistence/document-repo';
import { createProject } from '$lib/persistence/project-repo';
import { listSnapshots, takeSnapshot } from '$lib/persistence/snapshot-repo';
import type { PmDocJson, SnapshotId } from '$lib/shared/types';
import { PRE_REVERT_LABEL, revertToSnapshot } from './revert';

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
});

const pm = (text: string): PmDocJson => ({
	type: 'doc',
	content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
});

async function seed() {
	const project = await createProject({ name: 'Book', type: 'book' });
	const doc = await createDocument({ projectId: project.id, title: 'ch1', type: 'chapter' });
	await saveContent(doc.id, pm('version one'));
	const snapshot = await takeSnapshot(doc.id, pm('version one'));
	await saveContent(doc.id, pm('version two'));
	return { doc, snapshot };
}

describe('revertToSnapshot (FR-082)', () => {
	it('replaces content with the snapshot and creates a labeled safety snapshot', async () => {
		const { doc, snapshot } = await seed();
		await revertToSnapshot(snapshot.id);

		expect((await getDocument(doc.id))?.content).toEqual(pm('version one'));

		const snapshots = await listSnapshots(doc.id);
		expect(snapshots).toHaveLength(2);
		// Newest-first: the safety snapshot is on top and holds the PRE-revert state.
		expect(snapshots[0].label).toBe(PRE_REVERT_LABEL);
		expect(snapshots[0].content).toEqual(pm('version two'));
	});

	it('takes the safety snapshot BEFORE writing content (ordering)', async () => {
		const { snapshot } = await seed();
		const originalAdd = db.snapshots.add.bind(db.snapshots);
		const originalUpdate = db.documents.update.bind(db.documents);
		const calls: string[] = [];
		const addSpy = vi.spyOn(db.snapshots, 'add').mockImplementation((record) => {
			calls.push('safety-snapshot');
			return originalAdd(record);
		});
		const updateSpy = vi.spyOn(db.documents, 'update').mockImplementation((id, patch) => {
			calls.push('content-write');
			return originalUpdate(id as never, patch as never);
		});

		await revertToSnapshot(snapshot.id);
		expect(calls).toEqual(['safety-snapshot', 'content-write']);
		addSpy.mockRestore();
		updateSpy.mockRestore();
	});

	it('leaves content untouched if the safety snapshot fails', async () => {
		const { doc, snapshot } = await seed();
		const addSpy = vi
			.spyOn(db.snapshots, 'add')
			.mockRejectedValue(new Error('quota exceeded') as never);

		await expect(revertToSnapshot(snapshot.id)).rejects.toThrow('quota exceeded');
		expect((await getDocument(doc.id))?.content).toEqual(pm('version two'));
		addSpy.mockRestore();
	});

	it('throws on a missing snapshot without touching anything', async () => {
		const { doc } = await seed();
		await expect(revertToSnapshot('nope' as SnapshotId)).rejects.toThrow('no snapshot');
		expect((await getDocument(doc.id))?.content).toEqual(pm('version two'));
		expect(await listSnapshots(doc.id)).toHaveLength(1);
	});

	it('reverted PM content is a deep copy, not shared with the snapshot record', async () => {
		const { doc, snapshot } = await seed();
		await revertToSnapshot(snapshot.id);
		const reverted = (await getDocument(doc.id))?.content;
		expect(reverted).toEqual(snapshot.content);
		expect(reverted).not.toBe(snapshot.content);
	});
});
