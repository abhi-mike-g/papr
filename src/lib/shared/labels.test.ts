// Label model + free-text migration (ARCHITECTURE.md §5, SCR-10 prereq).
import { describe, expect, it } from 'vitest';
import { DEFAULT_LABEL_COLOR, labelById, labelsOf, migrateFreeTextLabels } from './labels';
import type { DocumentRecord, ProjectLabel } from './types';

function doc(id: string, label: string | null): DocumentRecord {
	return {
		id: id as DocumentRecord['id'],
		projectId: 'p1' as DocumentRecord['projectId'],
		parentId: null,
		order: 0,
		title: id,
		type: 'chapter',
		content: '',
		synopsis: '',
		label,
		status: 'todo'
	};
}

describe('labelsOf (projects.metadata.labels parsing)', () => {
	it('returns [] for missing or malformed metadata', () => {
		expect(labelsOf({})).toEqual([]);
		expect(labelsOf({ labels: 'nope' })).toEqual([]);
		expect(labelsOf({ labels: [null, 42, { id: 7, name: 'x' }] })).toEqual([]);
	});

	it('keeps order and falls back to the default color for unknown colors', () => {
		const labels = labelsOf({
			labels: [
				{ id: 'a', name: 'POV', color: 'accent' },
				{ id: 'b', name: 'Subplot', color: '#ff0000' }
			]
		});
		expect(labels).toEqual([
			{ id: 'a', name: 'POV', color: 'accent' },
			{ id: 'b', name: 'Subplot', color: DEFAULT_LABEL_COLOR }
		]);
	});
});

describe('migrateFreeTextLabels (free text → label ids, first load)', () => {
	it('returns null when every document label is null or a known id', () => {
		const labels: ProjectLabel[] = [{ id: 'a', name: 'POV', color: 'accent' }];
		expect(migrateFreeTextLabels(labels, [doc('d1', null), doc('d2', 'a')])).toBeNull();
	});

	it('turns unknown strings into labels with the default color, deduplicated', () => {
		const migration = migrateFreeTextLabels(
			[],
			[doc('d1', 'subplot'), doc('d2', 'subplot'), doc('d3', 'POV')]
		);
		expect(migration).not.toBeNull();
		expect(migration!.labels.map((l) => l.name)).toEqual(['subplot', 'POV']);
		for (const label of migration!.labels) expect(label.color).toBe(DEFAULT_LABEL_COLOR);
		// Both "subplot" docs point at the SAME new label — user data preserved.
		const byDoc = new Map(migration!.patches.map((p) => [p.id, p.label]));
		expect(byDoc.get(doc('d1', '').id)).toBe(byDoc.get(doc('d2', '').id));
		expect(labelById(migration!.labels, byDoc.get(doc('d3', '').id)!)?.name).toBe('POV');
	});

	it('reuses an existing label when the free text matches its name exactly', () => {
		const labels: ProjectLabel[] = [{ id: 'a', name: 'subplot', color: 'accent' }];
		const migration = migrateFreeTextLabels(labels, [doc('d1', 'subplot')]);
		expect(migration!.labels).toHaveLength(1);
		expect(migration!.patches).toEqual([{ id: doc('d1', '').id, label: 'a' }]);
	});

	it('keeps existing labels (and their colors) ahead of new ones, in order', () => {
		const labels: ProjectLabel[] = [{ id: 'a', name: 'POV', color: 'status-complete' }];
		const migration = migrateFreeTextLabels(labels, [doc('d1', 'twist')]);
		expect(migration!.labels[0]).toEqual({ id: 'a', name: 'POV', color: 'status-complete' });
		expect(migration!.labels[1].name).toBe('twist');
	});
});
