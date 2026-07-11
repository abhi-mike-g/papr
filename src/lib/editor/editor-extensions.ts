// The TipTap v3 extension set for papr's rich-text editor (FR-030). Kept as a
// pure factory so the config lives in one place and the editor component stays
// thin. TipTap core is the base editor and ships in the main bundle (it is NOT
// one of the lazy heavy deps — NFR-01); custom blocks (math/code/diagram) will
// lazy-load their own payloads when they land (Phase 4/5).
import { StarterKit } from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import { Image } from '@tiptap/extension-image';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TextAlign } from '@tiptap/extension-text-align';
import { Color, TextStyle } from '@tiptap/extension-text-style';
import type { Extensions } from '@tiptap/core';
import { PaprCodeBlock } from './extensions/code-block/code-block-node';
import { PaprMathBlock } from './extensions/math-block/math-block-node';
import { ExcalidrawEmbed } from './extensions/diagram/diagram-embed-node';
import { SlashMenu } from './extensions/slash-menu';
import type { SlashController } from './slash-controller.svelte';

export interface EditorExtensionOptions {
	/** Wire the slash menu (FR-032); omit in headless/unit contexts. */
	slashController?: SlashController;
}

export function createEditorExtensions(options: EditorExtensionOptions = {}): Extensions {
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
		// Custom blocks (FR-060/061, FR-044) — nodes are light; payloads
		// lazy-load in their views (NFR-01).
		PaprCodeBlock,
		PaprMathBlock,
		ExcalidrawEmbed,
		SlashMenu.configure({ controller: options.slashController ?? null }),
		Placeholder.configure({ placeholder: 'Start writing…' }),
		// Text colour needs TextStyle as its carrier mark.
		TextStyle,
		Color,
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
