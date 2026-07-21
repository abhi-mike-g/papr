// @vitest-environment jsdom
// Research import lifecycle (FR-090/092): folder ensure, doc↔asset link,
// delete cleans the OPFS blob. OPFS mocked in-memory (browser-only API).
import { beforeEach, describe, expect, it, vi } from 'vitest';

const memory = new Map<string, Blob>();
vi.mock('$lib/persistence/opfs', () => ({
	writeBlob: vi.fn(async (path: string, blob: Blob) => {
		memory.set(path, blob);
	}),
	readBlob: vi.fn(async (path: string) => memory.get(path) ?? null),
	deleteBlob: vi.fn(async (path: string) => {
		memory.delete(path);
	}),
	blobExists: vi.fn(async (path: string) => memory.has(path)),
	deleteTree: vi.fn(async () => {})
}));

import { db } from '$lib/persistence/db';
import { getAssetBlob, listAssetsByProject } from '$lib/persistence/asset-repo';
import { listDocumentsByProject } from '$lib/persistence/document-repo';
import { createProject } from '$lib/persistence/project-repo';
import {
	assetForDocument,
	deleteResearchAssets,
	ensureResearchFolder,
	importFileSource,
	importWebSource,
	RESEARCH_FOLDER_TITLE
} from './import-source';

beforeEach(async () => {
	memory.clear();
	await Promise.all(db.tables.map((t) => t.clear()));
});

describe('research import (FR-090/092)', () => {
	it('creates the Research folder once and nests sources inside it', async () => {
		const project = await createProject({ name: 'B', type: 'book' });
		const folder = await ensureResearchFolder(project.id);
		expect(folder.title).toBe(RESEARCH_FOLDER_TITLE);
		expect((await ensureResearchFolder(project.id)).id).toBe(folder.id); // idempotent

		const file = new File(['%PDF-fake'], 'paper.pdf', { type: 'application/pdf' });
		const doc = await importFileSource(project.id, 'pdf', file);
		expect(doc.type).toBe('research');
		expect(doc.parentId).toBe(folder.id);
		expect(doc.title).toBe('paper.pdf');
	});

	it('links doc↔asset via meta.documentId and round-trips the blob (FR-092)', async () => {
		const project = await createProject({ name: 'B', type: 'book' });
		const doc = await importFileSource(
			project.id,
			'image',
			new File(['png-bytes'], 'map.png', { type: 'image/png' })
		);
		const asset = await assetForDocument(project.id, doc.id);
		expect(asset?.kind).toBe('image');
		const blob = await getAssetBlob(asset!.id);
		expect(await blob!.text()).toBe('png-bytes');
	});

	it('stores web sources as sanitized reader HTML, never the raw page', async () => {
		const project = await createProject({ name: 'B', type: 'book' });
		const doc = await importWebSource(
			project.id,
			'https://a.example/deep',
			'<title>Deep</title><body><script>x()</script><p>Reader text</p></body>'
		);
		expect(doc.title).toBe('Deep');
		const asset = await assetForDocument(project.id, doc.id);
		expect(asset?.meta['url']).toBe('https://a.example/deep');
		const html = await (await getAssetBlob(asset!.id))!.text();
		expect(html).toContain('<p>Reader text</p>');
		expect(html).not.toContain('script');
	});

	it('deleteResearchAssets removes the record AND the OPFS blob', async () => {
		const project = await createProject({ name: 'B', type: 'book' });
		const doc = await importFileSource(
			project.id,
			'pdf',
			new File(['x'], 'a.pdf', { type: 'application/pdf' })
		);
		const asset = await assetForDocument(project.id, doc.id);
		expect(memory.has(asset!.blobRef)).toBe(true);

		await deleteResearchAssets(project.id, [doc.id]);
		expect(await listAssetsByProject(project.id)).toEqual([]);
		expect(memory.has(asset!.blobRef)).toBe(false);

		// Binder docs are untouched by the asset sweep (the caller deletes them).
		expect((await listDocumentsByProject(project.id)).some((d) => d.id === doc.id)).toBe(true);
	});
});
