// Insert plumbing (FR-032): one registry drives BOTH the ribbon insert
// buttons and the slash menu. Adding a block type (Phase 5 diagram) is a new
// entry here — not a rework of either surface. Definitions must stay light:
// no heavy imports (NFR-01); the nodes lazy-load their payloads themselves.
import type { Editor } from '@tiptap/core';

export interface InsertBlockDef {
	id: string;
	label: string;
	/** One-line hint shown in the slash menu. */
	description: string;
	/** Mono glyph for ribbon/menu (machine/data → mono). */
	glyph: string;
	/** Extra match terms for slash-menu filtering. */
	keywords: string[];
	/** Slash menu only — the ribbon already has its own control for this. */
	slashOnly?: boolean;
	/** Whether the entry can be offered at the current selection (default yes). */
	available?(editor: Editor): boolean;
	insert(editor: Editor): void;
}

export const INSERT_BLOCKS: InsertBlockDef[] = [
	{
		id: 'code',
		label: 'Code block',
		description: 'Syntax-highlighted code (CodeMirror)',
		glyph: '</>',
		keywords: ['code', 'snippet', 'codemirror', 'pre'],
		insert: (editor) => editor.chain().focus().insertCodeBlock().run()
	},
	{
		id: 'math',
		label: 'Math block',
		description: 'Display math — LaTeX in, KaTeX out',
		glyph: '∑',
		keywords: ['math', 'latex', 'equation', 'formula', 'katex'],
		insert: (editor) => editor.chain().focus().insertMathBlock().run()
	},
	{
		id: 'diagram',
		label: 'Diagram',
		description: 'Excalidraw sketch, embedded inline',
		glyph: '◇',
		keywords: ['diagram', 'excalidraw', 'sketch', 'draw', 'canvas', 'figure'],
		insert: (editor) => editor.chain().focus().insertDiagram().run()
	},
	{
		// FR-036: a table has a size to choose first, so this entry opens the
		// size picker (CMP-24) at the caret instead of inserting directly. The
		// ribbon keeps its single ⊞ control, hence slash-only. Keywords avoid
		// "columns" on purpose — `/co` must keep narrowing to the code block.
		id: 'table',
		label: 'Table',
		description: 'Pick a size, then insert',
		glyph: '⊞',
		keywords: ['table', 'grid', 'rows', 'cells', 'tabular'],
		slashOnly: true,
		// The UI never creates a table inside a table.
		available: (editor) => !editor.isActive('table'),
		insert: (editor) => editor.commands.openTablePicker()
	}
];

/** The registry entries the ribbon renders as insert buttons. */
export const RIBBON_INSERTS: InsertBlockDef[] = INSERT_BLOCKS.filter((def) => !def.slashOnly);

/** Case-insensitive filter over id, label, and keywords (FR-032 slash menu). */
export function filterInserts(query: string): InsertBlockDef[] {
	const q = query.trim().toLowerCase();
	if (q === '') return INSERT_BLOCKS;
	return INSERT_BLOCKS.filter(
		(def) =>
			def.id.includes(q) ||
			def.label.toLowerCase().includes(q) ||
			def.keywords.some((k) => k.includes(q))
	);
}
