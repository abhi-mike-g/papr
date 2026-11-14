// @vitest-environment jsdom
// ZIP backup format (FR-112): manifest build/parse round-trip, full-archive
// id remapping, and a real zip → importProjectZip restore. OPFS mocked
// in-memory (browser-only API); jszip runs natively under vitest.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const memory = new Map<string, Blob>();
vi.mock('./opfs', () => ({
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
// The export worker cannot exist under jsdom — the zip path under test here
// goes through jszip directly, so stub the ?worker module out.
vi.mock('../../workers/export-worker?worker', () => ({ default: class {} }));

import { db } from './db';
import {
	ARCHIVE_FORMAT,
	ARCHIVE_SCHEMA_VERSION,
	assetZipPath,
	buildArchiveEntries,
	collectEmbedIds,
	gatherProjectArchive,
	importProjectZip,
	parseArchive,
	remapArchive,
	sceneZipPath,
	type ProjectArchive
} from './export';
import type {
	AssetId,
	DiagramId,
	DocumentId,
	PmDocJson,
	ProjectId,
	SnapshotId
} from '$lib/shared/types';

beforeEach(async () => {
	memory.clear();
	await Promise.all(db.tables.map((t) => t.clear()));
});

/**
 * Encode via the GLOBAL ArrayBuffer constructor: under vitest's jsdom env the
 * globals come from jsdom's vm realm, and jszip's `instanceof ArrayBuffer`
 * check rejects buffers minted by node's TextEncoder (a different realm).
 * Browser runtime has one realm — this is a test-environment concern only.
 */
function buf(text: string): ArrayBuffer {
	const bytes = new TextEncoder().encode(text);
	const out = new ArrayBuffer(bytes.length);
	new Uint8Array(out).set(bytes);
	return out;
}

const embedContent: PmDocJson = {
	type: 'doc',
	content: [
		{ type: 'paragraph', content: [{ type: 'text', text: 'has a diagram' }] },
		{ type: 'excalidrawEmbed', attrs: { embedId: 'embed-old' } }
	]
};

function sampleArchive(): ProjectArchive {
	return {
		manifest: {
			format: ARCHIVE_FORMAT,
			schemaVersion: ARCHIVE_SCHEMA_VERSION,
			exportedAt: 111,
			project: {
				id: 'proj-old' as ProjectId,
				name: 'My Book',
				type: 'book',
				folderId: 'folder-1' as never,
				tags: ['fiction'],
				createdAt: 1,
				updatedAt: 2,
				metadata: { labels: [{ id: 'lbl-1', name: 'POV', color: 'accent' }] }
			}
		},
		documents: [
			{
				id: 'doc-a' as DocumentId,
				projectId: 'proj-old' as ProjectId,
				parentId: null,
				order: 0,
				title: 'Chapter 1',
				type: 'chapter',
				content: embedContent,
				synopsis: '',
				label: 'lbl-1',
				status: 'drafting'
			},
			{
				id: 'doc-b' as DocumentId,
				projectId: 'proj-old' as ProjectId,
				parentId: 'doc-a' as DocumentId,
				order: 0,
				title: 'Scene',
				type: 'scene',
				content: '',
				synopsis: '',
				label: null,
				status: 'todo'
			}
		],
		snapshots: [
			{
				id: 'snap-1' as SnapshotId,
				documentId: 'doc-a' as DocumentId,
				content: embedContent,
				createdAt: 5,
				label: null
			}
		],
		diagrams: [
			{
				id: 'dia-1' as DiagramId,
				ownerRef: 'embed-old',
				sceneRef: 'diagrams/dia-1/scene',
				thumbnail: ''
			}
		],
		assets: [
			{
				id: 'asset-1' as AssetId,
				projectId: 'proj-old' as ProjectId,
				kind: 'pdf',
				blobRef: 'assets/proj-old/asset-1',
				filename: 'paper.pdf',
				meta: { documentId: 'doc-b' }
			}
		],
		blobs: new Map([
			[sceneZipPath('dia-1'), buf('{"elements":[]}')],
			[assetZipPath('asset-1'), buf('%PDF-tiny')]
		])
	};
}

describe('archive build/parse (FR-112 manifest)', () => {
	it('round-trips entries → parseArchive', () => {
		const archive = sampleArchive();
		const files = new Map(buildArchiveEntries(archive).map((e) => [e.path, e.data]));
		const parsed = parseArchive(files);
		expect(parsed.manifest.project.name).toBe('My Book');
		expect(parsed.documents).toHaveLength(2);
		expect(parsed.snapshots).toHaveLength(1);
		expect([...parsed.blobs.keys()].sort()).toEqual(
			[sceneZipPath('dia-1'), assetZipPath('asset-1')].sort()
		);
	});

	it('rejects foreign zips and future schema versions', () => {
		const files = new Map(buildArchiveEntries(sampleArchive()).map((e) => [e.path, e.data]));
		files.set('manifest.json', JSON.stringify({ format: 'other', schemaVersion: 1 }));
		expect(() => parseArchive(files)).toThrow('not a papr project backup');
		files.set(
			'manifest.json',
			JSON.stringify({ format: ARCHIVE_FORMAT, schemaVersion: 99, project: {} })
		);
		expect(() => parseArchive(files)).toThrow('schema version');
	});
});

describe('remapArchive (fresh ids, structure intact)', () => {
	it('remaps every id family and keeps links consistent', () => {
		const archive = sampleArchive();
		const out = remapArchive(archive, 999);

		expect(out.project.id).not.toBe('proj-old');
		expect(out.project.folderId).toBeNull(); // dashboard folders are app-local
		expect(out.project.metadata).toEqual(archive.manifest.project.metadata);

		const [chapter, scene] = out.documents;
		expect(chapter.id).not.toBe('doc-a');
		expect(scene.parentId).toBe(chapter.id); // parent link follows
		expect(chapter.label).toBe('lbl-1'); // label ids live in project metadata

		expect(out.snapshots[0].documentId).toBe(chapter.id);

		// embedId rewritten in content AND snapshot content AND diagram ownerRef.
		const newEmbedIds = collectEmbedIds(chapter.content);
		expect(newEmbedIds.size).toBe(1);
		const [newEmbedId] = newEmbedIds;
		expect(newEmbedId).not.toBe('embed-old');
		expect(out.diagrams[0].ownerRef).toBe(newEmbedId);
		expect(collectEmbedIds(out.snapshots[0].content).has(newEmbedId)).toBe(true);

		// Asset follows its document and gets a fresh OPFS home.
		expect(out.assets[0].meta['documentId']).toBe(scene.id);
		expect(out.assets[0].blobRef).toBe(`assets/${out.project.id}/${out.assets[0].id}`);
		expect(out.blobWrites.map((w) => w.zipPath).sort()).toEqual(
			[sceneZipPath('dia-1'), assetZipPath('asset-1')].sort()
		);
	});

	it('maps a standalone diagram ownerRef to the new project id', () => {
		const archive = sampleArchive();
		archive.diagrams[0] = { ...archive.diagrams[0], ownerRef: 'proj-old' };
		const out = remapArchive(archive);
		expect(out.diagrams[0].ownerRef).toBe(out.project.id);
	});
});

describe('importProjectZip (real zip → restored project)', () => {
	it('restores an equivalent project with fresh ids and blobs in OPFS', async () => {
		const { default: JSZip } = await import('jszip');
		const zip = new JSZip();
		for (const entry of buildArchiveEntries(sampleArchive())) zip.file(entry.path, entry.data);
		const blob = await zip.generateAsync({ type: 'blob' });

		const newId = await importProjectZip(blob);

		const project = await db.projects.get(newId);
		expect(project?.name).toBe('My Book');
		const docs = await db.documents.where('projectId').equals(newId).toArray();
		expect(docs.map((d) => d.title).sort()).toEqual(['Chapter 1', 'Scene']);
		const diagrams = await db.diagrams.toArray();
		expect(diagrams).toHaveLength(1);
		expect(memory.has(diagrams[0].sceneRef)).toBe(true);
		const assets = await db.assets.where('projectId').equals(newId).toArray();
		expect(assets).toHaveLength(1);
		expect(await memory.get(assets[0].blobRef)?.text()).toBe('%PDF-tiny');

		// Importing the SAME zip again creates a second, independent project.
		const secondId = await importProjectZip(blob);
		expect(secondId).not.toBe(newId);
		expect(await db.projects.count()).toBe(2);
		expect(await db.documents.count()).toBe(4);
	});
});

describe('gatherProjectArchive (FR-112 — the backup is the STORED project)', () => {
	it("archives the stored record, not the caller's stale copy", async () => {
		// What a workspace holds: the project as it was when the route mounted.
		const mounted = sampleArchive().manifest.project;
		// Since then: the engine chip switched it to LaTeX and a label was added.
		await db.projects.add({
			...mounted,
			type: 'latex',
			metadata: { labels: [{ id: 'l1', name: 'POV', color: 'marker' }] }
		});

		const archive = await gatherProjectArchive(mounted);

		// A backup of the stale copy would restore the old engine and no labels.
		expect(archive.manifest.project.type).toBe('latex');
		expect(archive.manifest.project.metadata['labels']).toHaveLength(1);
	});

	it('falls back to the given record when the project is not stored', async () => {
		const project = sampleArchive().manifest.project;
		expect((await gatherProjectArchive(project)).manifest.project).toEqual(project);
	});
});
