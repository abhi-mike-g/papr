// @vitest-environment jsdom
// FR-044 debt: the orphan-GC spares live scenes and freshly-orphaned ones
// (undo-safe grace) and collects aged orphans. OPFS mocked in-memory.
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
	deleteTree: vi.fn(async (prefix: string) => {
		for (const key of [...memory.keys()]) if (key.startsWith(prefix)) memory.delete(key);
	})
}));

import { db } from './db';
import { createProject } from './project-repo';
import { createDocument } from './document-repo';
import { collectDiagramOrphans, ORPHAN_GRACE_MS } from './diagram-gc';
import type { DiagramId, PmDocJson } from '$lib/shared/types';

beforeEach(async () => {
	memory.clear();
	await Promise.all(db.tables.map((t) => t.clear()));
});

async function putDiagram(ownerRef: string, updatedAt: number | undefined): Promise<DiagramId> {
	const id = crypto.randomUUID() as DiagramId;
	const sceneRef = `diagrams/${id}/scene`;
	memory.set(sceneRef, new Blob(['{"elements":[]}']));
	await db.diagrams.put({ id, ownerRef, sceneRef, thumbnail: '', updatedAt });
	return id;
}

describe('collectDiagramOrphans (FR-044 debt)', () => {
	it('keeps referenced + standalone, spares fresh orphans, collects aged ones', async () => {
		const now = 10_000_000;
		const project = await createProject({ name: 'B', type: 'book' });
		const embedContent: PmDocJson = {
			type: 'doc',
			content: [{ type: 'excalidrawEmbed', attrs: { embedId: 'live-embed' } }]
		};
		await createDocument({
			projectId: project.id,
			title: 'Ch',
			type: 'chapter',
			content: embedContent
		});

		const referenced = await putDiagram('live-embed', now); // embed still in a doc
		const standalone = await putDiagram(project.id as string, now); // project scene
		const fresh = await putDiagram('gone-embed-1', now - 1000); // orphaned <grace ago
		const aged = await putDiagram('gone-embed-2', now - ORPHAN_GRACE_MS - 1); // orphaned >grace
		const legacy = await putDiagram('gone-embed-3', undefined); // pre-GC record → aged

		const collected = await collectDiagramOrphans(now);
		expect(collected).toBe(2); // aged + legacy

		expect(await db.diagrams.get(referenced)).toBeDefined();
		expect(await db.diagrams.get(standalone)).toBeDefined();
		expect(await db.diagrams.get(fresh)).toBeDefined(); // undo-safe grace
		expect(await db.diagrams.get(aged)).toBeUndefined();
		expect(await db.diagrams.get(legacy)).toBeUndefined();
		// The aged orphan's OPFS scene is gone too — no orphaned binary.
		expect(memory.has(`diagrams/${aged}/scene`)).toBe(false);
		expect(memory.has(`diagrams/${referenced}/scene`)).toBe(true);
	});

	it('a just-orphaned scene survives until the grace window elapses', async () => {
		const now = 5_000_000;
		const orphan = await putDiagram('lonely', now - 60_000); // 1 min ago
		expect(await collectDiagramOrphans(now)).toBe(0); // within 5-min grace
		expect(await db.diagrams.get(orphan)).toBeDefined();
		// …later, past the window, it is collected.
		expect(await collectDiagramOrphans(now + ORPHAN_GRACE_MS)).toBe(1);
		expect(await db.diagrams.get(orphan)).toBeUndefined();
	});
});
