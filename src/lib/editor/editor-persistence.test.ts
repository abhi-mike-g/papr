// Integration: the debounced saver persists ProseMirror JSON through
// document-repo (FR-031) — no save path bypasses the repository (FR-110), and
// content round-trips intact through a save → reload.
import { beforeEach, describe, expect, it } from 'vitest';
import { createDebouncedSaver } from './debounced-saver';
import { db } from '$lib/persistence/db';
import { createDocument, getDocument, saveContent } from '$lib/persistence/document-repo';
import { createProject } from '$lib/persistence/project-repo';
import type { PmDocJson } from '$lib/shared/types';

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
});

async function makeNoteDoc() {
	const project = await createProject({ name: 'Note', type: 'note' });
	return createDocument({ projectId: project.id, title: 'Note', type: 'note' });
}

const doc = (text: string): PmDocJson => ({
	type: 'doc',
	content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
});

describe('editor persistence through the repository (FR-031)', () => {
	it('flush writes the pending ProseMirror JSON and it round-trips', async () => {
		const record = await makeNoteDoc();
		const saver = createDebouncedSaver<PmDocJson>((content) => saveContent(record.id, content));

		saver.schedule(doc('hello papr'));
		expect(saver.dirty).toBe(true);
		await saver.flush();

		const reloaded = await getDocument(record.id);
		expect(reloaded?.content).toEqual(doc('hello papr'));
		expect(saver.dirty).toBe(false);
	});

	it('a document switch flushes the latest edit (last value wins)', async () => {
		const record = await makeNoteDoc();
		const saver = createDebouncedSaver<PmDocJson>((content) => saveContent(record.id, content));

		saver.schedule(doc('first'));
		saver.schedule(doc('second'));
		// Simulate switching away: flush before tearing down.
		await saver.flush();

		expect((await getDocument(record.id))?.content).toEqual(doc('second'));
	});

	it('saveContent is the content write path and never stores HTML', async () => {
		const record = await makeNoteDoc();
		await saveContent(record.id, doc('<b>not html</b> as text'));
		const reloaded = await getDocument(record.id);
		// Stored as PM JSON, not an HTML string.
		expect(typeof reloaded?.content).toBe('object');
		expect(reloaded?.content).toEqual(doc('<b>not html</b> as text'));
	});
});
