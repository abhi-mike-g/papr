// Local interfaces for the binder tree (CMP-10, FR-024).
import type { DocStatus, DocumentId, DocumentType, ProjectLabel } from '$lib/shared/types';

/** Actions offered by the tree context menu. */
export type TreeMenuAction = 'new-sibling' | 'new-child' | 'rename' | 'delete';

/**
 * Shared tree state + callbacks, provided by BinderTree via Svelte context so
 * the recursive level/row components stay thin.
 */
export interface BinderContext {
	isExpanded(id: DocumentId): boolean;
	toggleExpanded(id: DocumentId): void;
	isActive(id: DocumentId): boolean;
	isFocused(id: DocumentId): boolean;
	isRenaming(id: DocumentId): boolean;
	/** True while any inline rename is open — disables dnd so typing can't start a drag. */
	renameActive(): boolean;
	select(id: DocumentId): void;
	setFocused(id: DocumentId): void;
	commitRename(id: DocumentId, title: string): void;
	cancelRename(): void;
	openMenu(id: DocumentId, x: number, y: number): void;
	move(id: DocumentId, parentId: DocumentId | null, index: number): void;
	cycleStatus(id: DocumentId, next: DocStatus): void;
	/** Resolve a document's label id against the project label model (§5). */
	labelFor(id: string): ProjectLabel | undefined;
}

export const BINDER_CONTEXT_KEY = Symbol('binder-context');

/** Type glyphs for CMP-10 rows (mono = machine/data). */
export const DOC_TYPE_GLYPH: Record<DocumentType, string> = {
	chapter: '▤',
	scene: '¶',
	note: '✎',
	research: '⌕',
	folder: '▣',
	'typeset-file': '⌨'
};
