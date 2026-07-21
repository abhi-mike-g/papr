// First-load label migration (ARCHITECTURE.md §5): legacy free-text
// `documents.label` values become project labels (default color), persisted
// through the repositories. Idempotent — a migrated project returns as-is.
import { updateDocument } from '$lib/persistence/document-repo';
import { updateProject } from '$lib/persistence/project-repo';
import { labelsOf, migrateFreeTextLabels } from '$lib/shared/labels';
import type { DocumentRecord, ProjectLabel, ProjectRecord } from '$lib/shared/types';

export async function ensureProjectLabels(
	project: ProjectRecord,
	docs: DocumentRecord[]
): Promise<ProjectLabel[]> {
	const labels = labelsOf(project.metadata);
	const migration = migrateFreeTextLabels(labels, docs);
	if (!migration) return labels;
	for (const patch of migration.patches) {
		await updateDocument(patch.id, { label: patch.label });
	}
	await updateProject(project.id, { metadata: { ...project.metadata, labels: migration.labels } });
	return migration.labels;
}
