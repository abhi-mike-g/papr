// FR-060 math block node: display math for RICH-TEXT documents only. The
// LaTeX source lives in `attrs.latex`; MathLive edits it, KaTeX renders it.
// No LaTeX↔Typst transpilation anywhere (DR-006). Stays light: MathLive and
// KaTeX load lazily from the view (NFR-01).
import { Node, mergeAttributes, nodeInputRule } from '@tiptap/core';
import { svelteNodeView } from '../svelte-node-view.svelte';
import MathBlockView from './MathBlockView.svelte';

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
	},

	addNodeView() {
		return svelteNodeView(MathBlockView);
	}
});
