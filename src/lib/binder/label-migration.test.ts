// First-load label migration through the repositories (§5).
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '$lib/persistence/db';
import {
	createDocument,
	listDocumentsByProject,
	updateDocument
} from '$lib/persistence/document-repo';
import { createProject, getProject } from '$lib/persistence/project-repo';
import { DEFAULT_LABEL_COLOR, labelsOf } from '$lib/shared/labels';
import { ensureProjectLabels } from './label-migration';

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
});

describe('ensureProjectLabels (free text → label ids, persisted)', () => {
	it('rewrites free-text labels to ids and stores the labels on the project', async () => {
		const project = await createProject({ name: 'Book', type: 'book' });
		const a = await createDocument({ projectId: project.id, title: 'a', type: 'chapter' });
		const b = await createDocument({ projectId: project.id, title: 'b', type: 'chapter' });
		await updateDocument(a.id, { label: 'subplot' });
		await updateDocument(b.id, { label: 'subplot' });

		const docs = await listDocumentsByProject(project.id);
		const labels = await ensureProjectLabels(project, docs);

		expect(labels).toHaveLength(1);
		expect(labels[0]).toMatchObject({ name: 'subplot', color: DEFAULT_LABEL_COLOR });

		const reloadedDocs = await listDocumentsByProject(project.id);
		for (const doc of reloadedDocs) expect(doc.label).toBe(labels[0].id);

		const reloadedProject = await getProject(project.id);
		expect(labelsOf(reloadedProject!.metadata)).toEqual(labels);
	});

	it('is idempotent: a second run changes nothing', async () => {
		const project = await createProject({ name: 'Book', type: 'book' });
		const a = await createDocument({ projectId: project.id, title: 'a', type: 'chapter' });
		await updateDocument(a.id, { label: 'POV' });

		const first = await ensureProjectLabels(project, await listDocumentsByProject(project.id));
		const migratedProject = (await getProject(project.id))!;
		const second = await ensureProjectLabels(
			migratedProject,
			await listDocumentsByProject(project.id)
		);
		expect(second).toEqual(first);
	});

	it('leaves null labels and projects without free text untouched', async () => {
		const project = await createProject({ name: 'Book', type: 'book' });
		await createDocument({ projectId: project.id, title: 'a', type: 'chapter' });
		const labels = await ensureProjectLabels(project, await listDocumentsByProject(project.id));
		expect(labels).toEqual([]);
		expect((await getProject(project.id))!.metadata['labels']).toBeUndefined();
	});
});
