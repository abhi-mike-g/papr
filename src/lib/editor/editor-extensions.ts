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

export function createEditorExtensions(): Extensions {
	return [
		// StarterKit provides headings, bold/italic/underline/strikethrough,
		// bullet/ordered lists, blockquote, horizontal rule, code, link, and
		// undo/redo. UndoRedo is the standard history command set only — no
		// ProseMirror history-plugin internals (DR-008 guardrail).
		StarterKit.configure({
			link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: 'noopener noreferrer' } }
		}),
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
