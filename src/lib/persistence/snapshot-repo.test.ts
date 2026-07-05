import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { createDocument } from './document-repo';
import { createProject } from './project-repo';
import { deleteSnapshot, getSnapshot, listSnapshots, takeSnapshot } from './snapshot-repo';

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
});

describe('snapshot-repo (FR-080 groundwork)', () => {
	it('captures a full content copy with timestamp and optional label', async () => {
		const p = await createProject({ name: 'Book', type: 'book' });
		const doc = await createDocument({ projectId: p.id, title: 'ch1', type: 'chapter' });
		const content = { type: 'doc' as const, content: [] };
		const snap = await takeSnapshot(doc.id, content, 'before rewrite');
		const loaded = await getSnapshot(snap.id);
		expect(loaded?.content).toEqual(content);
		expect(loaded?.label).toBe('before rewrite');
		expect(loaded?.createdAt).toBeGreaterThan(0);
	});

	it('lists snapshots newest-first per document; delete removes one', async () => {
		const p = await createProject({ name: 'Book', type: 'book' });
		const doc = await createDocument({ projectId: p.id, title: 'ch1', type: 'chapter' });
		const s1 = await takeSnapshot(doc.id, 'v1');
		await new Promise((r) => setTimeout(r, 2));
		const s2 = await takeSnapshot(doc.id, 'v2');

		const listed = await listSnapshots(doc.id);
		expect(listed.map((s) => s.id)).toEqual([s2.id, s1.id]);

		await deleteSnapshot(s1.id);
		expect(await listSnapshots(doc.id)).toHaveLength(1);
	});
});
