// Layout view state (FR-035, INT-10): which of the two layouts a project was
// last WRITTEN in — both are editing surfaces (DR-012) — persisted through the
// settings repository, the same shape as `workspace/pane-state.ts`, because it
// is the same kind of per-project view preference. Plus the NFR-06 size guard
// for the exact preview, kept here so it is pure and testable.
import { getSetting, setSetting } from '$lib/persistence/settings-repo';
import type { PmDocJson, ProjectId } from '$lib/shared/types';

export type LayoutView = 'continuous' | 'print';

export const DEFAULT_LAYOUT_VIEW: LayoutView = 'continuous';

export function layoutViewKey(projectId: ProjectId): string {
	return `layout:${projectId}`;
}

export async function loadLayoutView(projectId: ProjectId): Promise<LayoutView> {
	const stored = await getSetting<LayoutView>(layoutViewKey(projectId), DEFAULT_LAYOUT_VIEW);
	return stored === 'print' ? 'print' : DEFAULT_LAYOUT_VIEW;
}

export function saveLayoutView(projectId: ProjectId, view: LayoutView): Promise<void> {
	return setSetting(layoutViewKey(projectId), view);
}

// ——— NFR-06 size guard ———
//
// Pagination is synchronous layout work proportional to document length. Rather
// than let a long document look like a hang, the view says what is happening:
// past WARN it warns while paginating; past CONFIRM it does not start until the
// reader asks for it, showing the size so the choice is informed.

export const PAGINATE_WARN_WORDS = 20_000;
export const PAGINATE_CONFIRM_WORDS = 60_000;

export type PaginateGuard = 'ok' | 'slow' | 'confirm';

export function paginateGuard(words: number): PaginateGuard {
	if (words >= PAGINATE_CONFIRM_WORDS) return 'confirm';
	if (words >= PAGINATE_WARN_WORDS) return 'slow';
	return 'ok';
}

/**
 * Rough word count straight off the stored ProseMirror JSON — no editor
 * instance needed, and the guard only needs an order of magnitude. Pure.
 */
export function estimateWords(content: PmDocJson | null | undefined): number {
	let words = 0;
	const walk = (node: unknown): void => {
		if (Array.isArray(node)) {
			for (const child of node) walk(child);
			return;
		}
		if (!node || typeof node !== 'object') return;
		const record = node as { text?: unknown; attrs?: { code?: unknown }; content?: unknown };
		if (typeof record.text === 'string') {
			const trimmed = record.text.trim();
			if (trimmed !== '') words += trimmed.split(/\s+/).length;
		}
		// Code blocks are atoms whose source lives in an attribute, not in text.
		if (typeof record.attrs?.code === 'string') {
			const trimmed = record.attrs.code.trim();
			if (trimmed !== '') words += trimmed.split(/\s+/).length;
		}
		walk(record.content);
	};
	walk(content?.content);
	return words;
}
