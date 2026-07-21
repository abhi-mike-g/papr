import { db } from './db';
import { plain } from './snapshot.svelte';
import { deleteBlob, readBlob, writeBlob } from './opfs';
import {
	newAssetId,
	type AssetId,
	type AssetKind,
	type AssetRecord,
	type ProjectId
} from '$lib/shared/types';

export interface AddAssetInput {
	projectId: ProjectId;
	kind: AssetKind;
	filename: string;
	blob: Blob;
	meta?: Record<string, unknown>;
}

/** Store a source binary in OPFS and its record in Dexie (FR-092). */
export async function addAsset(input: AddAssetInput): Promise<AssetRecord> {
	const id = newAssetId();
	const blobRef = `assets/${input.projectId}/${id}`;
	await writeBlob(blobRef, input.blob);
	const record: AssetRecord = {
		id,
		projectId: input.projectId,
		kind: input.kind,
		blobRef,
		filename: input.filename,
		// plain(): meta may carry $state proxies, which IndexedDB rejects.
		meta: plain(input.meta ?? {})
	};
	await db.assets.add(record);
	return record;
}

export function getAsset(id: AssetId): Promise<AssetRecord | undefined> {
	return db.assets.get(id);
}

export async function getAssetBlob(id: AssetId): Promise<Blob | null> {
	const record = await db.assets.get(id);
	if (!record) return null;
	return readBlob(record.blobRef);
}

export function listAssetsByProject(projectId: ProjectId): Promise<AssetRecord[]> {
	return db.assets.where('projectId').equals(projectId).toArray();
}

export async function deleteAsset(id: AssetId): Promise<void> {
	const record = await db.assets.get(id);
	if (!record) return;
	await db.assets.delete(id);
	await deleteBlob(record.blobRef);
}
