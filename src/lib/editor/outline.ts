// Outline extraction from ProseMirror JSON (FR-012). Pure — the pane renders
// these entries and the editor resolves an entry's `index` (nth heading in
// document order) back to a position for scroll-into-view.
import type { PmDocJson } from '$lib/shared/types';

export interface OutlineEntry {
	/** nth heading in document order — stable lookup key for scrolling. */
	index: number;
	level: number;
	text: string;
}

interface PmNode {
	type?: string;
	attrs?: { level?: number };
	content?: unknown[];
	text?: string;
}

function textOf(node: PmNode): string {
	if (typeof node.text === 'string') return node.text;
	return (node.content ?? []).map((child) => textOf(child as PmNode)).join('');
}

export function extractOutline(doc: PmDocJson | null): OutlineEntry[] {
	const entries: OutlineEntry[] = [];
	const visit = (raw: unknown) => {
		if (raw === null || typeof raw !== 'object') return;
		const node = raw as PmNode;
		if (node.type === 'heading') {
			entries.push({ index: entries.length, level: node.attrs?.level ?? 1, text: textOf(node) });
			return;
		}
		node.content?.forEach(visit);
	};
	doc?.content?.forEach(visit);
	return entries;
}
