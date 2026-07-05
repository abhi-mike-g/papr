import { db } from './db';
import { newFolderId, type FolderId, type FolderRecord } from '$lib/shared/types';

export async function createFolder(name: string): Promise<FolderRecord> {
	const order = await db.folders.count();
	const record: FolderRecord = { id: newFolderId(), name, order };
	await db.folders.add(record);
	return record;
}

export function listFolders(): Promise<FolderRecord[]> {
	return db.folders.orderBy('order').toArray();
}

export async function renameFolder(id: FolderId, name: string): Promise<void> {
	await db.folders.update(id, { name });
}

/** Delete a folder; projects assigned to it fall back to no folder. */
export async function deleteFolder(id: FolderId): Promise<void> {
	await db.transaction('rw', [db.folders, db.projects], async () => {
		await db.projects.where('folderId').equals(id).modify({ folderId: null });
		await db.folders.delete(id);
	});
}
