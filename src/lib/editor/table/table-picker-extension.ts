// FR-036: the editor-side door to the table size picker (CMP-24). The slash
// menu's `/table` entry has only the editor to talk to, so the picker is
// reachable as a command; the host wires the controller in. Editor-only — the
// export worker's shared extension set never includes this.
import { Extension } from '@tiptap/core';
import type { TablePickerController } from './picker-controller.svelte';

declare module '@tiptap/core' {
	interface Commands<ReturnType> {
		tablePicker: {
			/** Open the table size picker at the caret (FR-036, INT-12). */
			openTablePicker: () => ReturnType;
		};
	}
}

export interface TablePickerOptions {
	controller: TablePickerController | null;
}

/** Gap between the caret line and the popover, matching the slash menu. */
const CARET_GAP_PX = 4;

export const TablePicker = Extension.create<TablePickerOptions>({
	name: 'tablePicker',

	addOptions() {
		return { controller: null };
	},

	addCommands() {
		return {
			openTablePicker:
				() =>
				({ editor, dispatch }) => {
					const controller = this.options.controller;
					// The UI never creates a table inside a table (FR-036).
					if (!controller || editor.isActive('table')) return false;
					// `dispatch` is absent under `can()` — report, don't open.
					if (!dispatch) return true;
					const caret = editor.view.coordsAtPos(editor.state.selection.from);
					controller.open(
						{ x: caret.left, y: caret.bottom + CARET_GAP_PX },
						// Synchronous (not the frame-delayed `focus()` command), so
						// typing straight after Esc is not lost.
						{ restoreFocus: () => editor.view.focus() }
					);
					return true;
				}
		};
	}
});
