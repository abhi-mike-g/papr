// FR-061 code block node. Replaces StarterKit's codeBlock under the SAME name
// so existing documents keep parsing; raw text lives in `attrs.code` (with
// `attrs.language`), the content model is atom. Old-format nodes (text
// content) are converted on load by `content-migrations.ts`. This file must
// stay light — CodeMirror only ever loads from the view, lazily (NFR-01).
import { Node, mergeAttributes, nodeInputRule } from '@tiptap/core';
import { svelteNodeView } from '../svelte-node-view.svelte';
import CodeBlockView from './CodeBlockView.svelte';
import { DEFAULT_LANGUAGE, languageForAlias } from './languages';

declare module '@tiptap/core' {
	interface Commands<ReturnType> {
		paprCodeBlock: {
			/** Insert a code block at the cursor (FR-032). */
			insertCodeBlock: (attrs?: { language?: string; code?: string }) => ReturnType;
		};
	}
}

export const PaprCodeBlock = Node.create({
	name: 'codeBlock',
	group: 'block',
	atom: true,
	draggable: true,

	addAttributes() {
		return {
			language: { default: DEFAULT_LANGUAGE },
			code: { default: '' }
		};
	},

	parseHTML() {
		return [
			{
				tag: 'pre',
				preserveWhitespace: 'full',
				getAttrs: (element) => ({
					language: languageForAlias(element.getAttribute('data-language') ?? ''),
					code: element.textContent ?? ''
				})
			}
		];
	},

	renderHTML({ node }) {
		// Text goes into the DOM (copy/export fidelity); `code` is not emitted
		// as an attribute — it can be arbitrarily large.
		return [
			'pre',
			mergeAttributes({ 'data-language': node.attrs.language as string }),
			['code', {}, node.attrs.code as string]
		];
	},

	addCommands() {
		return {
			insertCodeBlock:
				(attrs = {}) =>
				({ commands }) =>
					commands.insertContent({
						type: this.name,
						attrs: { language: attrs.language ?? DEFAULT_LANGUAGE, code: attrs.code ?? '' }
					})
		};
	},

	addInputRules() {
		// ```lang + space inserts a block, like the old fenced shorthand.
		return [
			nodeInputRule({
				find: /^```([a-zA-Z0-9+#]*)\s$/,
				type: this.type,
				getAttributes: (match) => ({ language: languageForAlias(match[1] ?? '') })
			})
		];
	},

	addNodeView() {
		return svelteNodeView(CodeBlockView);
	}
});
