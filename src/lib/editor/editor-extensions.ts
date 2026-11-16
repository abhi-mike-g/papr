// The TipTap v3 extension set for papr's live rich-text editor (FR-030): the
// shared view-free core (`shared-extensions.ts`) with the papr custom nodes
// upgraded to their NodeView-backed variants, plus the editor-only slash menu
// and placeholder. TipTap core is the base editor and ships in the main bundle
// (NOT one of the lazy heavy deps — NFR-01); the custom blocks' heavy payloads
// (CodeMirror/MathLive/Excalidraw) lazy-load from within their views. The
// export worker imports the SHARED set instead, never this one, so views and
// persistence stay out of the worker bundle.
import { Placeholder } from '@tiptap/extensions';
import type { Extensions } from '@tiptap/core';
import { createBaseExtensions } from './shared-extensions';
import { PaprCodeBlockView } from './extensions/code-block/code-block-view';
import { PaprMathBlockView } from './extensions/math-block/math-block-view';
import { ExcalidrawEmbedView } from './extensions/diagram/diagram-embed-view';
import { SlashMenu } from './extensions/slash-menu';
import type { SlashController } from './slash-controller.svelte';
import { TablePicker } from './table/table-picker-extension';
import type { TablePickerController } from './table/picker-controller.svelte';

export interface EditorExtensionOptions {
	/** Wire the slash menu (FR-032); omit in headless/unit contexts. */
	slashController?: SlashController;
	/** Wire the table size picker (FR-036); omit in headless/unit contexts. */
	tablePickerController?: TablePickerController;
}

export function createEditorExtensions(options: EditorExtensionOptions = {}): Extensions {
	return [
		...createBaseExtensions(),
		// Custom blocks (FR-060/061, FR-044) as their view-attached variants —
		// same schema/serialization as the shared bases, with NodeViews added.
		PaprCodeBlockView,
		PaprMathBlockView,
		ExcalidrawEmbedView,
		SlashMenu.configure({ controller: options.slashController ?? null }),
		TablePicker.configure({ controller: options.tablePickerController ?? null }),
		Placeholder.configure({ placeholder: 'Start writing…' })
	];
}
