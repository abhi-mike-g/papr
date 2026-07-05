import { db } from './db';
import { deleteTree, readBlob, writeBlob } from './opfs';
import { newDiagramId, type DiagramId, type DiagramRecord } from '$lib/shared/types';

/**
 * Persist an Excalidraw scene (and optional SVG thumbnail) to OPFS, keeping
 * only refs in the record (FR-045). Upserts by diagram id.
 */
export async function saveScene(input: {
	id?: DiagramId;
	ownerRef: string;
	scene: Blob;
	thumbnail?: Blob;
}): Promise<DiagramRecord> {
	const id = input.id ?? newDiagramId();
	const sceneRef = `diagrams/${id}/scene`;
	const thumbnailRef = `diagrams/${id}/thumbnail`;

	await writeBlob(sceneRef, input.scene);
	if (input.thumbnail) await writeBlob(thumbnailRef, input.thumbnail);

	const record: DiagramRecord = {
		id,
		ownerRef: input.ownerRef,
		sceneRef,
		thumbnail: input.thumbnail ? thumbnailRef : ((await db.diagrams.get(id))?.thumbnail ?? '')
	};
	await db.diagrams.put(record);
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

export async function deleteDiagram(id: DiagramId): Promise<void> {
	await db.diagrams.delete(id);
	await deleteTree(`diagrams/${id}`);
}
