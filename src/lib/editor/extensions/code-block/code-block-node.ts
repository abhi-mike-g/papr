// FR-061 code block node — the VIEW-FREE definition: schema + markdown/HTML
// serialization only, so the export worker can bundle it without CodeMirror or
// the Svelte runtime (NFR-01). Replaces StarterKit's codeBlock under the SAME
// name so existing documents keep parsing; raw text lives in `attrs.code`
// (with `attrs.language`), the content model is atom. Old-format nodes (text
// content) are converted on load by `content-migrations.ts`. The live editor
// attaches the CodeMirror view via `code-block-view.ts`.
import { Node, mergeAttributes, nodeInputRule } from '@tiptap/core';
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

	// FR-100 native markdown: fenced code with the language tag; marked's
	// standard 'code' token parses back (StarterKit's codeBlock is disabled,
	// so this node owns the token).
	markdownTokenName: 'code',
	parseMarkdown: (token) => ({
		type: 'codeBlock',
		attrs: {
			language: languageForAlias(String(token.lang ?? '')),
			code: String(token.text ?? '')
		}
	}),
	renderMarkdown: (node) => {
		const code = String(node.attrs?.code ?? '');
		const fence = code.includes('```') ? '````' : '```';
		return `${fence}${String(node.attrs?.language ?? '')}\n${code}\n${fence}`;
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
	}
});
