import { db } from './db';
import { deleteTree } from './opfs';
import {
	newProjectId,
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
	await db.projects.add(record);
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
	await db.projects.update(id, { ...patch, updatedAt: Date.now() });
}

/** Mark a project as recently used (bumps updatedAt). */
export async function touchProject(id: ProjectId): Promise<void> {
	await db.projects.update(id, { updatedAt: Date.now() });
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
