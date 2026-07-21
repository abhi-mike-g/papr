// Project label model (ARCHITECTURE.md §5; Design.md §2 "Label palette").
// Labels live in projects.metadata.labels as an ordered { id, name, color }
// list; documents store the label id. Colors come from a fixed palette of
// existing tokens — never a new hex. One source of truth for the palette,
// metadata parsing, and the free-text → id migration.
import type { DocumentId, DocumentRecord, LabelColor, ProjectLabel } from './types';

export const LABEL_COLORS: readonly LabelColor[] = [
	'status-todo',
	'status-drafting',
	'status-needs-edit',
	'status-complete',
	'marker',
	'accent'
];

/** Display name + canonical CSS token per palette color. */
export const LABEL_COLOR_META: Record<LabelColor, { name: string; token: string }> = {
	'status-todo': { name: 'Clay', token: 'var(--status-todo)' },
	'status-drafting': { name: 'Blue', token: 'var(--status-drafting)' },
	'status-needs-edit': { name: 'Amber', token: 'var(--status-needs-edit)' },
	'status-complete': { name: 'Green', token: 'var(--status-complete)' },
	marker: { name: 'Marker', token: 'var(--marker)' },
	accent: { name: 'Accent', token: 'var(--accent)' }
};

/** New and migrated labels start on the marker token (§5). */
export const DEFAULT_LABEL_COLOR: LabelColor = 'marker';

function isLabelColor(value: unknown): value is LabelColor {
	return typeof value === 'string' && (LABEL_COLORS as readonly string[]).includes(value);
}

/**
 * The project's ordered labels from `projects.metadata` — tolerant of missing
 * or malformed entries (metadata is an open record).
 */
export function labelsOf(metadata: Record<string, unknown>): ProjectLabel[] {
	const raw = metadata['labels'];
	if (!Array.isArray(raw)) return [];
	const labels: ProjectLabel[] = [];
	for (const entry of raw) {
		if (typeof entry !== 'object' || entry === null) continue;
		const { id, name, color } = entry as Record<string, unknown>;
		if (typeof id !== 'string' || typeof name !== 'string') continue;
		labels.push({ id, name, color: isLabelColor(color) ? color : DEFAULT_LABEL_COLOR });
	}
	return labels;
}

export function labelById(labels: ProjectLabel[], id: string | null): ProjectLabel | undefined {
	return id === null ? undefined : labels.find((label) => label.id === id);
}

export interface LabelMigration {
	/** The project's labels after migration (existing ones kept, in order). */
	labels: ProjectLabel[];
	/** `documents.label` rewrites: free text → label id. */
	patches: { id: DocumentId; label: string }[];
}

/**
 * Migrate legacy free-text `documents.label` values into the project label
 * model (§5): any label string that matches no known id becomes (or reuses,
 * matching by exact name) a label with the default color, preserving user
 * data. Pure; returns null when nothing needs migrating.
 */
export function migrateFreeTextLabels(
	labels: ProjectLabel[],
	docs: DocumentRecord[]
): LabelMigration | null {
	const knownIds = new Set(labels.map((label) => label.id));
	const next = [...labels];
	const patches: LabelMigration['patches'] = [];
	for (const doc of docs) {
		if (doc.label === null || knownIds.has(doc.label)) continue;
		let target = next.find((label) => label.name === doc.label);
		if (!target) {
			target = { id: crypto.randomUUID(), name: doc.label, color: DEFAULT_LABEL_COLOR };
			next.push(target);
			knownIds.add(target.id);
		}
		patches.push({ id: doc.id, label: target.id });
	}
	return patches.length === 0 ? null : { labels: next, patches };
}
