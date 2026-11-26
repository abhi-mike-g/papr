import { db } from './db';
import { deleteBlob, deleteTree, readBlob, writeBlob } from './opfs';
import { newDiagramId, type DiagramId, type DiagramRecord } from '$lib/shared/types';

/**
 * Persist an Excalidraw scene (and optional SVG thumbnail) to OPFS, keeping
 * only refs in the record (FR-045). Upserts by diagram id; without an id it
 * reuses the owner's existing record (one record per ownerRef — a project id
 * or an excalidrawEmbed node id) so concurrent first saves can't duplicate.
 */
export async function saveScene(input: {
	id?: DiagramId;
	ownerRef: string;
	scene: Blob;
	thumbnail?: Blob;
}): Promise<DiagramRecord> {
	const id =
		input.id ??
		(await db.diagrams.where('ownerRef').equals(input.ownerRef).first())?.id ??
		newDiagramId();
	const sceneRef = `diagrams/${id}/scene`;
	const thumbnailRef = `diagrams/${id}/thumbnail`;

	const previous = await db.diagrams.get(id);
	await writeBlob(sceneRef, input.scene);
	if (input.thumbnail) await writeBlob(thumbnailRef, input.thumbnail);

	const record: DiagramRecord = {
		id,
		ownerRef: input.ownerRef,
		sceneRef,
		thumbnail: input.thumbnail ? thumbnailRef : (previous?.thumbnail ?? ''),
		// Stamps every save so the orphan-GC can spare freshly-orphaned scenes
		// (undo-safe grace window; FR-044 debt).
		updatedAt: Date.now()
	};
	await db.diagrams.put(record);
	// Drop superseded versioned blobs (e.g. from a synced-in scene) now the fixed paths are current.
	if (previous?.sceneRef && previous.sceneRef !== sceneRef) await deleteBlob(previous.sceneRef);
	if (input.thumbnail && previous?.thumbnail && previous.thumbnail !== thumbnailRef)
		await deleteBlob(previous.thumbnail);
	return record;
}

export function getDiagram(id: DiagramId): Promise<DiagramRecord | undefined> {
	return db.diagrams.get(id);
}

export function getDiagramByOwner(ownerRef: string): Promise<DiagramRecord | undefined> {
	return db.diagrams.where('ownerRef').equals(ownerRef).first();
}

export async function getSceneBlob(id: DiagramId): Promise<Blob | null> {
	const record = await db.diagrams.get(id);
	if (!record) return null;
	return readBlob(record.sceneRef);
}

export async function getThumbnailBlob(id: DiagramId): Promise<Blob | null> {
	const record = await db.diagrams.get(id);
	if (!record?.thumbnail) return null;
	return readBlob(record.thumbnail);
}

/** Embed views look up by node id (FR-044) — resolve owner → thumbnail. */
export async function getThumbnailBlobByOwner(ownerRef: string): Promise<Blob | null> {
	const record = await getDiagramByOwner(ownerRef);
	if (!record?.thumbnail) return null;
	return readBlob(record.thumbnail);
}

export async function getSceneBlobByOwner(ownerRef: string): Promise<Blob | null> {
	const record = await getDiagramByOwner(ownerRef);
	if (!record) return null;
	return readBlob(record.sceneRef);
}

/** Deleting an embed node cleans its record and OPFS blobs (FR-044). */
export async function deleteDiagramByOwner(ownerRef: string): Promise<void> {
	const record = await getDiagramByOwner(ownerRef);
	if (record) await deleteDiagram(record.id);
}

export async function deleteDiagram(id: DiagramId): Promise<void> {
	await db.diagrams.delete(id);
	await deleteTree(`diagrams/${id}`);
}
