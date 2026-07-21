import { db } from './db';
import { plain } from './snapshot.svelte';
import {
	newSnapshotId,
	type DocumentContent,
	type DocumentId,
	type SnapshotId,
	type SnapshotRecord
} from '$lib/shared/types';

/** Save a full content copy of a document (FR-080). */
export async function takeSnapshot(
	documentId: DocumentId,
	content: DocumentContent,
	label: string | null = null
): Promise<SnapshotRecord> {
	const record: SnapshotRecord = {
		id: newSnapshotId(),
		documentId,
		content,
		createdAt: Date.now(),
		label
	};
	// plain(): content may be a $state proxy, which IndexedDB rejects.
	await db.snapshots.add(plain(record));
	return record;
}

export function getSnapshot(id: SnapshotId): Promise<SnapshotRecord | undefined> {
	return db.snapshots.get(id);
}

/** Newest first. */
export async function listSnapshots(documentId: DocumentId): Promise<SnapshotRecord[]> {
	const snapshots = await db.snapshots.where('documentId').equals(documentId).toArray();
	return snapshots.sort((a, b) => b.createdAt - a.createdAt);
}

export async function deleteSnapshot(id: SnapshotId): Promise<void> {
	await db.snapshots.delete(id);
}
