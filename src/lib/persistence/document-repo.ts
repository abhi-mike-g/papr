import { db } from './db';
import { plain } from './snapshot.svelte';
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
	// plain(): inputs may carry $state proxies, which IndexedDB rejects.
	await db.documents.add(plain(record));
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
	await db.documents.update(id, plain(patch));
}

/**
 * Persist editor content (FR-031). Debouncing lives with the editor; this is
 * the only write path for content.
 */
export async function saveContent(id: DocumentId, content: DocumentContent): Promise<void> {
	await db.documents.update(id, { content: plain(content) });
}

/**
 * Move a document to a new parent and/or sibling position (FR-024): sets
 * `parentId`, renumbers `order` in both the old and new sibling lists, all in
 * one transaction. Rejects moves into the document's own subtree.
 */
export async function moveDocument(
	projectId: ProjectId,
	id: DocumentId,
	newParentId: DocumentId | null,
	newIndex: number
): Promise<void> {
	if (newParentId === id) throw new Error('cannot move a document into itself');
	await db.transaction('rw', db.documents, async () => {
		const docs = await db.documents.where('projectId').equals(projectId).toArray();
		const byId = new Map(docs.map((d) => [d.id, d]));
		const moving = byId.get(id);
		if (!moving) throw new Error('document not found');
		let ancestor = newParentId ? byId.get(newParentId) : undefined;
		while (ancestor) {
			if (ancestor.id === id) throw new Error('cannot move a document into its own descendant');
			ancestor = ancestor.parentId ? byId.get(ancestor.parentId) : undefined;
		}

		const siblingsOf = (parentId: DocumentId | null) =>
			docs.filter((d) => d.parentId === parentId && d.id !== id).sort((a, b) => a.order - b.order);

		const updates: { id: DocumentId; patch: Partial<DocumentRecord> }[] = [];
		const target = siblingsOf(newParentId);
		target.splice(Math.max(0, Math.min(newIndex, target.length)), 0, moving);
		target.forEach((doc, order) => {
			if (doc.id === id) {
				if (moving.parentId !== newParentId || moving.order !== order)
					updates.push({ id, patch: { parentId: newParentId, order } });
			} else if (doc.order !== order) {
				updates.push({ id: doc.id, patch: { order } });
			}
		});
		if (moving.parentId !== newParentId) {
			// Compact the hole left in the old sibling list.
			siblingsOf(moving.parentId).forEach((doc, order) => {
				if (doc.order !== order) updates.push({ id: doc.id, patch: { order } });
			});
		}
		await Promise.all(updates.map((u) => db.documents.update(u.id, u.patch)));
	});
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
