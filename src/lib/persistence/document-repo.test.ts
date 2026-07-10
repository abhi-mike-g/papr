import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import {
	createDocument,
	deleteDocument,
	getDocument,
	listChildren,
	listDocumentsByProject,
	moveDocument,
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

	describe('moveDocument (FR-024)', () => {
		async function makeTree() {
			const p = await makeProject();
			const a = await createDocument({ projectId: p.id, title: 'A', type: 'chapter' });
			const b = await createDocument({ projectId: p.id, title: 'B', type: 'chapter' });
			const c = await createDocument({ projectId: p.id, title: 'C', type: 'chapter' });
			return { p, a, b, c };
		}

		it('reorders siblings and renumbers order contiguously', async () => {
			const { p, c } = await makeTree();
			await moveDocument(p.id, c.id, null, 0);
			const roots = await listChildren(p.id, null);
			expect(roots.map((d) => d.title)).toEqual(['C', 'A', 'B']);
			expect(roots.map((d) => d.order)).toEqual([0, 1, 2]);
		});

		it('nests: updates parentId and compacts the old sibling list', async () => {
			const { p, a, b } = await makeTree();
			await moveDocument(p.id, b.id, a.id, 0);
			const roots = await listChildren(p.id, null);
			expect(roots.map((d) => d.title)).toEqual(['A', 'C']);
			expect(roots.map((d) => d.order)).toEqual([0, 1]);
			const children = await listChildren(p.id, a.id);
			expect(children.map((d) => d.title)).toEqual(['B']);
			expect(children[0].parentId).toBe(a.id);
		});

		it('unnests back to the root at a given position', async () => {
			const { p, a, b } = await makeTree();
			await moveDocument(p.id, b.id, a.id, 0);
			await moveDocument(p.id, b.id, null, 1);
			const roots = await listChildren(p.id, null);
			expect(roots.map((d) => d.title)).toEqual(['A', 'B', 'C']);
			expect(await listChildren(p.id, a.id)).toHaveLength(0);
		});

		it('clamps an out-of-range index to the end', async () => {
			const { p, a } = await makeTree();
			await moveDocument(p.id, a.id, null, 99);
			const roots = await listChildren(p.id, null);
			expect(roots.map((d) => d.title)).toEqual(['B', 'C', 'A']);
		});

		it('rejects moving a document into itself or its own descendant', async () => {
			const { p, a, b } = await makeTree();
			await moveDocument(p.id, b.id, a.id, 0);
			await expect(moveDocument(p.id, a.id, a.id, 0)).rejects.toThrow();
			await expect(moveDocument(p.id, a.id, b.id, 0)).rejects.toThrow();
			// Tree unchanged after the rejected moves.
			expect((await listChildren(p.id, a.id)).map((d) => d.title)).toEqual(['B']);
			expect((await listChildren(p.id, null)).map((d) => d.title)).toEqual(['A', 'C']);
		});

		it('a reorder survives reload (order is persisted, not in-memory)', async () => {
			const { p, c } = await makeTree();
			await moveDocument(p.id, c.id, null, 0);
			// Fresh read from the database, as after a page reload.
			const fresh = await listDocumentsByProject(p.id);
			expect(fresh.filter((d) => d.parentId === null).map((d) => d.title)).toEqual(['C', 'A', 'B']);
		});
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
