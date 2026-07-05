import { beforeEach, describe, expect, it, vi } from 'vitest';

// asset-repo and diagram-repo pair Dexie records with OPFS blobs; OPFS is
// browser-only, so an in-memory stand-in verifies the record↔blob contract.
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
import { addAsset, deleteAsset, getAssetBlob, listAssetsByProject } from './asset-repo';
import {
	deleteDiagram,
	getDiagram,
	getDiagramByOwner,
	getSceneBlob,
	saveScene
} from './diagram-repo';
import { createProject } from './project-repo';

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
	memory.clear();
});

describe('asset-repo (FR-092 groundwork)', () => {
	it('stores the binary in OPFS and only a ref in the record', async () => {
		const p = await createProject({ name: 'R', type: 'book' });
		const asset = await addAsset({
			projectId: p.id,
			kind: 'pdf',
			filename: 'paper.pdf',
			blob: new Blob(['%PDF-1.7'])
		});
		expect(asset.blobRef).toBe(`assets/${p.id}/${asset.id}`);
		expect(memory.has(asset.blobRef)).toBe(true);

		const blob = await getAssetBlob(asset.id);
		expect(await blob!.text()).toBe('%PDF-1.7');
		expect(await listAssetsByProject(p.id)).toHaveLength(1);
	});

	it('deleteAsset removes record and blob', async () => {
		const p = await createProject({ name: 'R', type: 'book' });
		const asset = await addAsset({
			projectId: p.id,
			kind: 'image',
			filename: 'fig.png',
			blob: new Blob(['png'])
		});
		await deleteAsset(asset.id);
		expect(await listAssetsByProject(p.id)).toHaveLength(0);
		expect(memory.has(asset.blobRef)).toBe(false);
	});
});

describe('diagram-repo (FR-045 groundwork)', () => {
	it('saveScene upserts scene + thumbnail blobs and the record', async () => {
		const d = await saveScene({
			ownerRef: 'embed-node-1',
			scene: new Blob(['{"elements":[]}']),
			thumbnail: new Blob(['<svg/>'])
		});
		expect(d.sceneRef).toBe(`diagrams/${d.id}/scene`);
		expect(await (await getSceneBlob(d.id))!.text()).toBe('{"elements":[]}');
		expect(await getDiagramByOwner('embed-node-1')).toEqual(d);

		// re-save without thumbnail keeps the existing thumbnail ref
		const updated = await saveScene({ id: d.id, ownerRef: d.ownerRef, scene: new Blob(['{}']) });
		expect(updated.thumbnail).toBe(d.thumbnail);
		expect(await (await getSceneBlob(d.id))!.text()).toBe('{}');
	});

	it('deleteDiagram removes the record and the whole OPFS subtree', async () => {
		const d = await saveScene({
			ownerRef: 'proj-1',
			scene: new Blob(['s']),
			thumbnail: new Blob(['t'])
		});
		await deleteDiagram(d.id);
		expect(await getDiagram(d.id)).toBeUndefined();
		expect(memory.size).toBe(0);
	});
});
