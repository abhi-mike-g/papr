import { db } from './db';
import { deleteBlob, deleteTree, readBlob, writeBlob } from './opfs';
import { newDiagramId, type DiagramId, type DiagramRecord } from '$lib/shared/types';

type Element = Record<string, unknown> & { id: string };
type Scene = Record<string, unknown> & { elements: Element[] };

async function parseScene(blob: Blob | null): Promise<Scene | null> {
	if (!blob) return null;
	let parsed: unknown;
	try {
		parsed = JSON.parse(await blob.text());
	} catch {
		return null;
	}
	if (typeof parsed !== 'object' || parsed === null || !('elements' in parsed)) return null;
	const { elements } = parsed;
	if (!Array.isArray(elements)) return null;
	const valid = elements.every(
		(e: unknown) => typeof e === 'object' && e !== null && 'id' in e && typeof e.id === 'string'
	);
	return valid ? (parsed as Scene) : null;
}

/** A tombstone holds only what the scene merge needs (R21a): never the deleted content. */
const TOMBSTONE_KEYS = new Set(['id', 'type', 'isDeleted', 'version', 'versionNonce', 'updated']);

/**
 * `prev` as a minimal deletion tombstone. An already-minimal tombstone is kept
 * as-is; anything else (a live element, or a deleted one still carrying
 * content, e.g. merged in) gets a new version so the content-free form wins
 * every merge. `type` stays so Excalidraw can still classify the element.
 */
function tombstone(prev: Element): Element {
	if (prev.isDeleted === true && Object.keys(prev).every((k) => TOMBSTONE_KEYS.has(k))) return prev;
	const version = typeof prev.version === 'number' ? prev.version : 0;
	return {
		id: prev.id,
		...(typeof prev.type === 'string' ? { type: prev.type } : {}),
		isDeleted: true,
		version: version + 1,
		versionNonce: Math.floor(Math.random() * 2 ** 31),
		updated: Date.now()
	};
}

/**
 * The scene to store: `scene`, plus every element of the previous stored scene
 * it lacks, kept as a deletion tombstone (FR-141, R21). The canvas serializes
 * non-deleted elements only, so without this a deleted stroke would leave no
 * marker and the sync's element-wise merge would bring it back. Byte-faithful
 * (the input blob itself) when nothing is carried over or either side is not a
 * scene. Reads OPFS: never call inside a transaction.
 */
async function withTombstones(previousRef: string | undefined, scene: Blob): Promise<Blob> {
	const prev = previousRef ? await parseScene(await readBlob(previousRef)) : null;
	if (!prev) return scene;
	const next = await parseScene(scene);
	if (!next) return scene;
	const ids = new Set(next.elements.map((e) => e.id));
	const carried = prev.elements.filter((e) => !ids.has(e.id)).map(tombstone);
	if (carried.length === 0) return scene;
	return new Blob([JSON.stringify({ ...next, elements: [...next.elements, ...carried] })], {
		type: scene.type || 'application/json'
	});
}

/**
 * Persist an Excalidraw scene (and optional SVG thumbnail) to OPFS, keeping
 * only refs in the record (FR-045). Upserts by diagram id; without an id it
 * reuses the owner's existing record (one record per ownerRef — a project id
 * or an excalidrawEmbed node id) so concurrent first saves can't duplicate.
 * Elements the previous stored scene had and `scene` lacks are kept as
 * `isDeleted` tombstones (sync, FR-141): every reader of the stored scene must
 * skip `isDeleted` elements (Excalidraw's own restore/initialData does).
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
	await writeBlob(sceneRef, await withTombstones(previous?.sceneRef, input.scene));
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
