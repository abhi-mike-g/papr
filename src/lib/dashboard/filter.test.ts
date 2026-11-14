import { describe, expect, it } from 'vitest';
import { filterProjects, pruneActiveTags } from './filter';
import type { FolderId, ProjectId, ProjectRecord } from '$lib/shared/types';

function project(partial: Partial<ProjectRecord> & { name: string }): ProjectRecord {
	return {
		id: crypto.randomUUID() as ProjectId,
		type: 'note',
		folderId: null,
		tags: [],
		createdAt: 0,
		updatedAt: 0,
		metadata: {},
		...partial
	};
}

const fA = 'folder-a' as FolderId;
const fB = 'folder-b' as FolderId;

const thesis = project({ name: 'Thesis', folderId: fA, tags: ['phd', 'writing'] });
const journal = project({ name: 'Journal', folderId: fA, tags: ['writing'] });
const recipes = project({ name: 'Recipes', folderId: fB, tags: ['home'] });
const all = [thesis, journal, recipes];

describe('filterProjects (FR-002)', () => {
	it('returns everything with an empty filter', () => {
		expect(filterProjects(all, { folderId: null, tags: [], query: '' })).toHaveLength(3);
	});

	it('restricts to a folder', () => {
		const out = filterProjects(all, { folderId: fA, tags: [], query: '' });
		expect(out.map((p) => p.name)).toEqual(['Thesis', 'Journal']);
	});

	it('AND-filters tags (every tag must be present)', () => {
		expect(
			filterProjects(all, { folderId: null, tags: ['writing'], query: '' }).map((p) => p.name)
		).toEqual(['Thesis', 'Journal']);
		expect(
			filterProjects(all, { folderId: null, tags: ['phd', 'writing'], query: '' }).map(
				(p) => p.name
			)
		).toEqual(['Thesis']);
	});

	it('matches title by case-insensitive substring', () => {
		expect(filterProjects(all, { folderId: null, tags: [], query: 'jour' })).toHaveLength(1);
		expect(filterProjects(all, { folderId: null, tags: [], query: 'THESIS' })).toHaveLength(1);
		expect(filterProjects(all, { folderId: null, tags: [], query: 'zzz' })).toHaveLength(0);
	});

	it('ANDs folder, tags and search together', () => {
		const out = filterProjects(all, { folderId: fA, tags: ['writing'], query: 'th' });
		expect(out.map((p) => p.name)).toEqual(['Thesis']);
	});
});

describe('pruneActiveTags (FR-002)', () => {
	it('drops a tag filter no project carries any more', () => {
		// "phd" lived only on Thesis; once Thesis is gone its chip is gone too,
		// and a filter left on it would hide everything with no way to clear it.
		expect(pruneActiveTags(['writing', 'phd'], [journal, recipes])).toEqual(['writing']);
		expect(pruneActiveTags(['phd'], [])).toEqual([]);
	});

	it('returns the same array when every tag is still live', () => {
		const active = ['writing', 'home'];
		expect(pruneActiveTags(active, all)).toBe(active);
	});
});
