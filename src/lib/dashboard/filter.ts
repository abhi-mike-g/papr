// Dashboard filtering (FR-002 / INT-08). Pure so it is unit-testable: folder,
// tags, and title search AND together; clearing any axis widens the result.
import type { FolderId, ProjectRecord } from '$lib/shared/types';

export interface ProjectFilter {
	/** Restrict to one folder; null = any folder. */
	folderId: FolderId | null;
	/** Every listed tag must be present (AND). */
	tags: string[];
	/** Case-insensitive substring match on the project title. */
	query: string;
}

export function filterProjects(projects: ProjectRecord[], filter: ProjectFilter): ProjectRecord[] {
	const query = filter.query.trim().toLowerCase();
	return projects.filter((project) => {
		if (filter.folderId !== null && project.folderId !== filter.folderId) return false;
		if (filter.tags.length > 0 && !filter.tags.every((tag) => project.tags.includes(tag))) {
			return false;
		}
		if (query !== '' && !project.name.toLowerCase().includes(query)) return false;
		return true;
	});
}
