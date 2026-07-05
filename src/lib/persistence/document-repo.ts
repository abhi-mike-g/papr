import { db } from './db';
import {
	newDocumentId,
	type DocumentContent,
	type DocumentId,
	type DocumentRecord,
	type DocumentType,
	type ProjectId,
	type TypesetEngine
} from '$lib/shared/types';

export interface CreateDocumentInput {
	projectId: ProjectId;
	parentId?: DocumentId | null;
	title: string;
	type: DocumentType;
	engine?: TypesetEngine;
	content?: DocumentContent;
	order?: number;
}

export async function createDocument(input: CreateDocumentInput): Promise<DocumentRecord> {
	const parentId = input.parentId ?? null;
	const record: DocumentRecord = {
		id: newDocumentId(),
		projectId: input.projectId,
		parentId,
		order: input.order ?? (await nextSiblingOrder(input.projectId, parentId)),
		title: input.title,
		type: input.type,
		...(input.engine ? { engine: input.engine } : {}),
		content: input.content ?? '',
		synopsis: '',
		label: null,
		status: 'todo'
	};
	await db.documents.add(record);
	return record;
}

async function nextSiblingOrder(
	projectId: ProjectId,
	parentId: DocumentId | null
): Promise<number> {
	// parentId can be null (root), which IndexedDB cannot index — filter instead.
	return db.documents
		.where('projectId')
		.equals(projectId)
		.filter((d) => d.parentId === parentId)
		.count();
}

export function getDocument(id: DocumentId): Promise<DocumentRecord | undefined> {
	return db.documents.get(id);
}

/** All documents of a project, sorted parent-first is the caller's concern; siblings by order. */
export async function listDocumentsByProject(projectId: ProjectId): Promise<DocumentRecord[]> {
	const docs = await db.documents.where('projectId').equals(projectId).toArray();
	return docs.sort((a, b) => a.order - b.order);
}

export async function listChildren(
	projectId: ProjectId,
	parentId: DocumentId | null
): Promise<DocumentRecord[]> {
	const children = await db.documents
		.where('projectId')
		.equals(projectId)
		.filter((d) => d.parentId === parentId)
		.toArray();
	return children.sort((a, b) => a.order - b.order);
}

export async function updateDocument(
	id: DocumentId,
	patch: Partial<Omit<DocumentRecord, 'id' | 'projectId'>>
): Promise<void> {
	await db.documents.update(id, patch);
}

/**
 * Persist editor content (FR-031). Debouncing lives with the editor; this is
 * the only write path for content.
 */
export async function saveContent(id: DocumentId, content: DocumentContent): Promise<void> {
	await db.documents.update(id, { content });
}

/** Delete a document, its snapshots, and (recursively) its descendants. */
export async function deleteDocument(id: DocumentId): Promise<void> {
	await db.transaction('rw', [db.documents, db.snapshots], async () => {
		const toDelete: DocumentId[] = [];
		const queue: DocumentId[] = [id];
		while (queue.length > 0) {
			const current = queue.shift()!;
			toDelete.push(current);
			const children = await db.documents.where('parentId').equals(current).primaryKeys();
			queue.push(...children);
		}
		await db.snapshots.where('documentId').anyOf(toDelete).delete();
		await db.documents.bulkDelete(toDelete);
	});
}
