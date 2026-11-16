// FR-032: '/' opens the insert menu at the caret. The suggestion utility
// handles matching + key routing; items come from the insert registry, so new
// block types (Phase 5 diagram) register there without touching this file.
import { Extension } from '@tiptap/core';
import Suggestion from '@tiptap/suggestion';
import { filterInserts, type InsertBlockDef } from '../insert-registry';
import type { SlashController } from '../slash-controller.svelte';

export interface SlashMenuOptions {
	controller: SlashController | null;
}

export const SlashMenu = Extension.create<SlashMenuOptions>({
	name: 'slashMenu',

	addOptions() {
		return { controller: null };
	},

	addProseMirrorPlugins() {
		const controller = this.options.controller;
		if (!controller) return [];
		return [
			Suggestion<InsertBlockDef, InsertBlockDef>({
				editor: this.editor,
				char: '/',
				allowSpaces: false,
				// An entry may stand down at the current selection (a table is
				// never offered inside a table — FR-036).
				items: ({ query, editor }) =>
					filterInserts(query).filter((def) => def.available?.(editor) ?? true),
				command: ({ editor, range, props }) => {
					editor.chain().focus().deleteRange(range).run();
					props.insert(editor);
				},
				render: () => controller.renderer()
			})
		];
	}
});
