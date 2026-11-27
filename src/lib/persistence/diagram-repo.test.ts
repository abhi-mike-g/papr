import { beforeEach, describe, expect, it, vi } from 'vitest';

// Phase 5 diagram-repo behaviour (FR-044/045): owner-keyed upsert, thumbnail
// update round-trip, and owner-scoped lookups/cleanup. OPFS is browser-only,
// so an in-memory stand-in verifies the record↔blob contract (as in
// blob-repos.test.ts, which covers the Phase 1 basics).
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
	deleteTree: vi.fn(async (path: string) => {
		for (const key of [...memory.keys()]) {
			if (key.startsWith(`${path}/`)) memory.delete(key);
		}
	})
}));

import { db } from './db';
import {
	deleteDiagramByOwner,
	getDiagram,
	getDiagramByOwner,
	getSceneBlobByOwner,
	getThumbnailBlobByOwner,
	saveScene
} from './diagram-repo';

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
	memory.clear();
});

const blob = (text: string, type = 'application/json') => new Blob([text], { type });

describe('diagram-repo owner-keyed persistence (FR-044/045)', () => {
	it('saves without an id reuse the owner’s existing record — no duplicates', async () => {
		const first = await saveScene({ ownerRef: 'embed-1', scene: blob('{"v":1}') });
		const second = await saveScene({ ownerRef: 'embed-1', scene: blob('{"v":2}') });

		expect(second.id).toBe(first.id);
		expect(await db.diagrams.where('ownerRef').equals('embed-1').count()).toBe(1);
		// The scene blob is the latest write (FR-045 reload source).
		expect(await (await getSceneBlobByOwner('embed-1'))?.text()).toBe('{"v":2}');
	});

	it('scene round-trips byte-faithfully through OPFS', async () => {
		const payload = JSON.stringify({
			type: 'excalidraw',
			elements: [{ type: 'rectangle', x: 1.5, y: 2.25, width: 160, height: 90 }],
			appState: { viewBackgroundColor: '#ffffff' }
		});
		await saveScene({ ownerRef: 'proj-1', scene: blob(payload) });
		expect(await (await getSceneBlobByOwner('proj-1'))?.text()).toBe(payload);
	});

	it('a save with a thumbnail updates it; a save without one keeps the old ref', async () => {
		const record = await saveScene({
			ownerRef: 'embed-2',
			scene: blob('{}'),
			thumbnail: blob('<svg>1</svg>', 'image/svg+xml')
		});
		expect(record.thumbnail).not.toBe('');
		expect(await (await getThumbnailBlobByOwner('embed-2'))?.text()).toBe('<svg>1</svg>');

		// Scene-only save (e.g. flush with an empty canvas) keeps the thumbnail.
		await saveScene({ id: record.id, ownerRef: 'embed-2', scene: blob('{"v":3}') });
		expect((await getDiagram(record.id))?.thumbnail).toBe(record.thumbnail);

		// A newer thumbnail replaces the blob at the same ref (FR-044 AC).
		await saveScene({
			id: record.id,
			ownerRef: 'embed-2',
			scene: blob('{"v":4}'),
			thumbnail: blob('<svg>2</svg>', 'image/svg+xml')
		});
		expect(await (await getThumbnailBlobByOwner('embed-2'))?.text()).toBe('<svg>2</svg>');
	});

	it('owner lookups return null-ish for unknown owners', async () => {
		expect(await getDiagramByOwner('nope')).toBeUndefined();
		expect(await getSceneBlobByOwner('nope')).toBeNull();
		expect(await getThumbnailBlobByOwner('nope')).toBeNull();
	});

	it('an element the new scene lacks is kept as a deletion tombstone (FR-141)', async () => {
		// papr's stored form: the canvas serializes non-deleted elements only.
		const scene = (elements: object[]) =>
			blob(JSON.stringify({ type: 'excalidraw', elements, appState: { gridSize: null } }));
		const x = { id: 'x', type: 'rectangle', version: 3, versionNonce: 11 };
		const y = { id: 'y', type: 'ellipse', version: 1, versionNonce: 22 };
		const stored = async () => JSON.parse(await (await getSceneBlobByOwner('board'))!.text());

		const record = await saveScene({ ownerRef: 'board', scene: scene([x, y]) });
		await saveScene({ id: record.id, ownerRef: 'board', scene: scene([y]) });

		const first = await stored();
		expect(first.appState).toEqual({ gridSize: null });
		expect(first.elements).toEqual([
			y,
			{ ...x, isDeleted: true, version: 4, versionNonce: expect.any(Number) }
		]);
		expect(Number.isInteger(first.elements[1].versionNonce)).toBe(true);

		// A later save still lacking x keeps the tombstone exactly as it was.
		const y2 = { ...y, version: 2, versionNonce: 33 };
		await saveScene({ id: record.id, ownerRef: 'board', scene: scene([y2]) });
		expect((await stored()).elements).toEqual([y2, first.elements[1]]);

		// An element the new scene has is written as given, even over a tombstone.
		const xBack = { ...x, version: 9, versionNonce: 44 };
		await saveScene({ id: record.id, ownerRef: 'board', scene: scene([y2, xBack]) });
		expect((await stored()).elements).toEqual([y2, xBack]);
	});

	it('carries deletions forward from a synced-in (versioned) scene ref', async () => {
		const record = await saveScene({ ownerRef: 'board', scene: blob('{"elements":[]}') });
		const synced = `diagrams/${record.id}/scene-remote`;
		memory.set(
			synced,
			blob(JSON.stringify({ elements: [{ id: 'r', version: 1, versionNonce: 5 }] }))
		);
		await db.diagrams.update(record.id, { sceneRef: synced });

		await saveScene({ id: record.id, ownerRef: 'board', scene: blob('{"elements":[]}') });

		const stored = JSON.parse(await (await getSceneBlobByOwner('board'))!.text());
		expect(stored.elements).toEqual([
			{ id: 'r', isDeleted: true, version: 2, versionNonce: expect.any(Number) }
		]);
	});

	it('deleteDiagramByOwner removes the record and every OPFS blob (FR-044)', async () => {
		const record = await saveScene({
			ownerRef: 'embed-3',
			scene: blob('{}'),
			thumbnail: blob('<svg/>', 'image/svg+xml')
		});
		expect(memory.size).toBe(2);

		await deleteDiagramByOwner('embed-3');
		expect(await getDiagram(record.id)).toBeUndefined();
		expect(memory.size).toBe(0);

		// Deleting a missing owner is a no-op, not a crash.
		await deleteDiagramByOwner('embed-3');
	});
});
