// FR-060 math block node — the VIEW-FREE definition: schema + markdown/HTML
// serialization only, so the export worker can bundle it without MathLive,
// KaTeX, or the Svelte runtime (NFR-01). Display math for RICH-TEXT documents
// only; the LaTeX source lives in `attrs.latex`. No LaTeX↔Typst transpilation
// anywhere (DR-006). The live editor attaches the MathLive/KaTeX view via
// `math-block-view.ts`.
import { Node, mergeAttributes, nodeInputRule } from '@tiptap/core';

declare module '@tiptap/core' {
	interface Commands<ReturnType> {
		paprMathBlock: {
			/** Insert a display-math block at the cursor (FR-032). */
			insertMathBlock: (attrs?: { latex?: string }) => ReturnType;
		};
	}
}

export const PaprMathBlock = Node.create({
	name: 'mathBlock',
	group: 'block',
	atom: true,
	draggable: true,

	addAttributes() {
		return { latex: { default: '' } };
	},

	// FR-100 native markdown: display math travels as a $$ … $$ block. The
	// custom tokenizer round-trips it back into this node via parseMarkdown.
	markdownTokenName: 'mathBlock',
	markdownTokenizer: {
		name: 'mathBlock',
		level: 'block',
		start: (src: string) => src.indexOf('$$'),
		tokenize: (src: string) => {
			const match = /^\$\$\n?([\s\S]*?)\n?\$\$(?:\n+|$)/.exec(src);
			if (!match) return undefined;
			return { type: 'mathBlock', raw: match[0], latex: match[1] };
		}
	},
	parseMarkdown: (token) => ({ type: 'mathBlock', attrs: { latex: String(token.latex ?? '') } }),
	renderMarkdown: (node) => `$$\n${String(node.attrs?.latex ?? '')}\n$$`,

	parseHTML() {
		return [
			{
				tag: 'div[data-type="math-block"]',
				getAttrs: (element) => ({ latex: element.getAttribute('data-latex') ?? '' })
			}
		];
	},

	renderHTML({ node }) {
		return [
			'div',
			mergeAttributes({ 'data-type': 'math-block', 'data-latex': node.attrs.latex as string }),
			node.attrs.latex as string
		];
	},

	addCommands() {
		return {
			insertMathBlock:
				(attrs = {}) =>
				({ commands }) =>
					commands.insertContent({ type: this.name, attrs: { latex: attrs.latex ?? '' } })
		};
	},

	addInputRules() {
		// $$ + space opens a fresh math block.
		return [nodeInputRule({ find: /^\$\$\s$/, type: this.type })];
	}
});
