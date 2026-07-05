import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import {
	createDocument,
	deleteDocument,
	getDocument,
	listChildren,
	listDocumentsByProject,
	saveContent,
	updateDocument
} from './document-repo';
import { createProject } from './project-repo';
import { takeSnapshot } from './snapshot-repo';
import type { PmDocJson } from '$lib/shared/types';

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
});

async function makeProject() {
	return createProject({ name: 'Book', type: 'book' });
}

describe('document-repo', () => {
	it('creates documents with defaults and sequential sibling order', async () => {
		const p = await makeProject();
		const a = await createDocument({ projectId: p.id, title: 'One', type: 'chapter' });
		const b = await createDocument({ projectId: p.id, title: 'Two', type: 'chapter' });
		expect(a.order).toBe(0);
		expect(b.order).toBe(1);
		expect(a.status).toBe('todo');
		expect(a.parentId).toBeNull();
	});

	it('content round-trips as ProseMirror JSON (never HTML)', async () => {
		const p = await makeProject();
		const doc = await createDocument({ projectId: p.id, title: 'Note', type: 'note' });
		const pm: PmDocJson = {
			type: 'doc',
			content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello papr' }] }]
		};
		await saveContent(doc.id, pm);
		const loaded = await getDocument(doc.id);
		expect(loaded?.content).toEqual(pm);
	});

	it('typeset files carry an engine and UTF-8 source content', async () => {
		const p = await createProject({ name: 'Paper', type: 'latex' });
		const file = await createDocument({
			projectId: p.id,
			title: 'main.tex',
			type: 'typeset-file',
			engine: 'latex',
			content: '\\documentclass{article}'
		});
		const loaded = await getDocument(file.id);
		expect(loaded?.engine).toBe('latex');
		expect(loaded?.content).toBe('\\documentclass{article}');
	});

	it('lists children of root (null parent) and of a node, sorted by order', async () => {
		const p = await makeProject();
		const root = await createDocument({ projectId: p.id, title: 'Part', type: 'folder' });
		const childB = await createDocument({
			projectId: p.id,
			parentId: root.id,
			title: 'B',
			type: 'scene',
			order: 1
		});
		const childA = await createDocument({
			projectId: p.id,
			parentId: root.id,
			title: 'A',
			type: 'scene',
			order: 0
		});
		expect((await listChildren(p.id, null)).map((d) => d.id)).toEqual([root.id]);
		expect((await listChildren(p.id, root.id)).map((d) => d.id)).toEqual([childA.id, childB.id]);
		expect(await listDocumentsByProject(p.id)).toHaveLength(3);
	});

	it('updates metadata fields (synopsis, label, status)', async () => {
		const p = await makeProject();
		const doc = await createDocument({ projectId: p.id, title: 'ch', type: 'chapter' });
		await updateDocument(doc.id, { synopsis: 'setup', label: 'pov-anna', status: 'drafting' });
		const loaded = await getDocument(doc.id);
		expect(loaded?.synopsis).toBe('setup');
		expect(loaded?.label).toBe('pov-anna');
		expect(loaded?.status).toBe('drafting');
	});

	it('deleteDocument removes descendants and their snapshots', async () => {
		const p = await makeProject();
		const part = await createDocument({ projectId: p.id, title: 'Part', type: 'folder' });
		const scene = await createDocument({
			projectId: p.id,
			parentId: part.id,
			title: 'Scene',
			type: 'scene'
		});
		const nested = await createDocument({
			projectId: p.id,
			parentId: scene.id,
			title: 'Beat',
			type: 'note'
		});
		const keeper = await createDocument({ projectId: p.id, title: 'Keeper', type: 'chapter' });
		await takeSnapshot(scene.id, 'v1');
		await takeSnapshot(nested.id, 'v1');

		await deleteDocument(part.id);

		expect(await db.documents.count()).toBe(1);
		expect(await getDocument(keeper.id)).toBeDefined();
		expect(await db.snapshots.count()).toBe(0);
	});
});
