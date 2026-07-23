// The view-free TipTap extension core shared by the live editor AND the
// DOM-less export renderers (§7 export-worker). This module — and everything
// it imports — must never pull in Svelte components, NodeViews, or persistence:
// the export worker bundles it, so views/Dexie staying out of the graph is what
// keeps the worker lean (NFR-01). The live editor layers views on top of these
// same nodes in `editor-extensions.ts`; the worker uses this set verbatim.
import { StarterKit } from '@tiptap/starter-kit';
import { Image } from '@tiptap/extension-image';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TextAlign } from '@tiptap/extension-text-align';
import { Color, TextStyle } from '@tiptap/extension-text-style';
import type { Extensions } from '@tiptap/core';
import { PaprCodeBlock } from './extensions/code-block/code-block-node';
import { PaprMathBlock } from './extensions/math-block/math-block-node';
import { ExcalidrawEmbed } from './extensions/diagram/diagram-embed-node';
import { PaprFontFamily } from './extensions/font-family';

/** Marks, lists, and tables — the view-free built-ins shared by every context. */
export function createBaseExtensions(): Extensions {
	return [
		// StarterKit provides headings, bold/italic/underline/strikethrough,
		// bullet/ordered lists, blockquote, horizontal rule, code, link, and
		// undo/redo. UndoRedo is the standard history command set only — no
		// ProseMirror history-plugin internals (DR-008 guardrail).
		// Its codeBlock is replaced by the CodeMirror-backed node (FR-061).
		StarterKit.configure({
			codeBlock: false,
			link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: 'noopener noreferrer' } }
		}),
		// Text colour + document font family both ride the TextStyle mark.
		TextStyle,
		Color,
		// FR-034: per-selection document font (catalog id → stack at render).
		PaprFontFamily,
		TextAlign.configure({ types: ['heading', 'paragraph'] }),
		// Task (check) lists — StarterKit ships bullet/ordered but not these.
		TaskList,
		TaskItem.configure({ nested: true }),
		Image.configure({ inline: false }),
		Table.configure({ resizable: true }),
		TableRow,
		TableHeader,
		TableCell
	];
}

/**
 * Base + the papr custom nodes as their VIEW-FREE definitions (schema +
 * parse/render + markdown token specs, no NodeViews). This is the schema the
 * export renderers serialize a document against; the live editor extends these
 * same nodes with their Svelte views (`editor-extensions.ts`).
 */
export function createSharedExtensions(): Extensions {
	return [...createBaseExtensions(), PaprCodeBlock, PaprMathBlock, ExcalidrawEmbed];
}
