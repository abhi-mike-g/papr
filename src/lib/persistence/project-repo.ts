import { db } from './db';
import { plain } from './snapshot.svelte';
import { deleteTree } from './opfs';
import { createDocument, listDocumentsByProject, updateDocument } from './document-repo';
import {
	newProjectId,
	type DocumentContent,
	type DocumentId,
	type DocumentRecord,
	type FolderId,
	type ProjectId,
	type ProjectRecord,
	type ProjectType
} from '$lib/shared/types';

export interface CreateProjectInput {
	name: string;
	type: ProjectType;
	folderId?: FolderId | null;
	tags?: string[];
	metadata?: Record<string, unknown>;
}

export async function createProject(input: CreateProjectInput): Promise<ProjectRecord> {
	const now = Date.now();
	const record: ProjectRecord = {
		id: newProjectId(),
		name: input.name,
		type: input.type,
		folderId: input.folderId ?? null,
		tags: input.tags ?? [],
		createdAt: now,
		updatedAt: now,
		metadata: input.metadata ?? {}
	};
	// plain(): inputs may carry $state proxies, which IndexedDB rejects.
	await db.projects.add(plain(record));
	return record;
}

export function getProject(id: ProjectId): Promise<ProjectRecord | undefined> {
	return db.projects.get(id);
}

export function listProjects(): Promise<ProjectRecord[]> {
	return db.projects.orderBy('updatedAt').reverse().toArray();
}

export async function updateProject(
	id: ProjectId,
	patch: Partial<Omit<ProjectRecord, 'id' | 'createdAt'>>
): Promise<void> {
	await db.projects.update(id, { ...plain(patch), updatedAt: Date.now() });
}

/**
 * Merge `patch` into the project's metadata AS STORED, in one transaction, and
 * return the merged result. `projects.metadata` is one open record shared by
 * independent features (labels, page setup, …), and a workspace keeps the
 * project object it was mounted with — so writing `{ ...project.metadata, x }`
 * from that stale copy silently erases whatever another feature saved since
 * (new labels lost to a page-setup change, and the reverse). Always go through
 * here to change one metadata field.
 */
export async function updateProjectMetadata(
	id: ProjectId,
	patch: Record<string, unknown>
): Promise<Record<string, unknown>> {
	return db.transaction('rw', db.projects, async () => {
		const current = await db.projects.get(id);
		if (!current) throw new Error(`updateProjectMetadata: no project ${id}`);
		// plain(): the patch may carry $state proxies, which IndexedDB rejects.
		const metadata = { ...current.metadata, ...plain(patch) };
		await db.projects.update(id, { metadata, updatedAt: Date.now() });
		return metadata;
	});
}

/** Mark a project as recently used (bumps updatedAt). */
export async function touchProject(id: ProjectId): Promise<void> {
	await db.projects.update(id, { updatedAt: Date.now() });
}

function cloneContent(content: DocumentContent): DocumentContent {
	// UTF-8 source is immutable; ProseMirror JSON is deep-cloned so the copy and
	// original never share a subtree.
	return typeof content === 'string' ? content : structuredClone(content);
}

/**
 * Duplicate a project and deep-copy its documents (FR-004). The document tree is
 * rebuilt parent-before-child through `document-repo` (remapping `parentId`), so
 * copying referenced OPFS blobs (diagrams/assets) is a natural per-record
 * extension here once those phases land — nothing writes storage directly.
 */
export async function duplicateProject(id: ProjectId): Promise<ProjectRecord> {
	const original = await db.projects.get(id);
	if (!original) throw new Error(`duplicateProject: no project ${id}`);

	const copy = await createProject({
		name: `${original.name} (copy)`,
		type: original.type,
		folderId: original.folderId,
		tags: [...original.tags],
		metadata: structuredClone(original.metadata)
	});

	const docs = await listDocumentsByProject(original.id);
	const childrenOf = new Map<DocumentId | null, DocumentRecord[]>();
	for (const doc of docs) {
		const siblings = childrenOf.get(doc.parentId) ?? [];
		siblings.push(doc);
		childrenOf.set(doc.parentId, siblings);
	}

	async function copyLevel(originalParent: DocumentId | null, newParent: DocumentId | null) {
		const siblings = (childrenOf.get(originalParent) ?? []).sort((a, b) => a.order - b.order);
		for (const source of siblings) {
			const created = await createDocument({
				projectId: copy.id,
				parentId: newParent,
				title: source.title,
				type: source.type,
				engine: source.engine,
				content: cloneContent(source.content),
				order: source.order
			});
			// createDocument seeds fresh metadata; carry the source's over. Label ids
			// stay valid because the project's metadata (labels) is cloned wholesale.
			await updateDocument(created.id, {
				synopsis: source.synopsis,
				label: source.label,
				status: source.status,
				...(source.metadata ? { metadata: structuredClone(source.metadata) } : {})
			});
			await copyLevel(source.id, created.id);
		}
	}
	await copyLevel(null, null);

	return copy;
}

/**
 * Delete a project and everything it owns: documents, their snapshots, assets
 * and diagrams — including their OPFS blobs (no orphans, FR-004 groundwork).
 */
export async function deleteProject(id: ProjectId): Promise<void> {
	const opfsTrees: string[] = [];

	await db.transaction(
		'rw',
		[db.projects, db.documents, db.snapshots, db.assets, db.diagrams],
		async () => {
			const documentIds = await db.documents.where('projectId').equals(id).primaryKeys();
			await db.snapshots.where('documentId').anyOf(documentIds).delete();
			await db.documents.where('projectId').equals(id).delete();

			const assetCount = await db.assets.where('projectId').equals(id).count();
			if (assetCount > 0) opfsTrees.push(`assets/${id}`);
			await db.assets.where('projectId').equals(id).delete();

			const diagrams = await db.diagrams.where('ownerRef').equals(id).toArray();
			for (const diagram of diagrams) opfsTrees.push(`diagrams/${diagram.id}`);
			await db.diagrams.where('ownerRef').equals(id).delete();

			await db.projects.delete(id);
		}
	);

	// OPFS is not transactional — clean blobs after the records are gone.
	for (const tree of opfsTrees) await deleteTree(tree);
}
