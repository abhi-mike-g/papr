// FR-044 excalidrawEmbed node — the VIEW-FREE definition: schema + markdown/
// HTML serialization only, so the export worker can bundle it without the dock,
// diagram-repo (Dexie), or the Svelte runtime (NFR-01). `embedId` is the
// identity the diagrams record points at (ownerRef = embedId; scene + thumbnail
// in OPFS). The live editor attaches the thumbnail view, the open-on-Enter
// shortcut, and the record-creating insert command via `diagram-embed-view.ts`.
import { Node, mergeAttributes } from '@tiptap/core';

export const ExcalidrawEmbed = Node.create({
	name: 'excalidrawEmbed',
	group: 'block',
	atom: true,
	draggable: true,

	addAttributes() {
		return { embedId: { default: '' } };
	},

	parseHTML() {
		return [
			{
				tag: 'div[data-type="excalidraw-embed"]',
				getAttrs: (element) => ({ embedId: element.getAttribute('data-embed-id') ?? '' })
			}
		];
	},

	renderHTML({ node }) {
		return [
			'div',
			mergeAttributes({
				'data-type': 'excalidraw-embed',
				'data-embed-id': node.attrs.embedId as string
			})
		];
	},

	// FR-100 native markdown: a placeholder ref (the scene itself lives in
	// OPFS). The custom tokenizer keeps the papr:diagram scheme out of the
	// standard image token, so round-trip restores the embed node.
	markdownTokenName: 'excalidrawEmbed',
	markdownTokenizer: {
		name: 'excalidrawEmbed',
		level: 'block',
		start: (src: string) => src.indexOf('![Diagram](papr:diagram/'),
		tokenize: (src: string) => {
			const match = /^!\[Diagram\]\(papr:diagram\/([A-Za-z0-9-]+)\)(?:\n+|$)/.exec(src);
			if (!match) return undefined;
			return { type: 'excalidrawEmbed', raw: match[0], embedId: match[1] };
		}
	},
	parseMarkdown: (token) => ({
		type: 'excalidrawEmbed',
		attrs: { embedId: String(token.embedId ?? '') }
	}),
	renderMarkdown: (node) => `![Diagram](papr:diagram/${String(node.attrs?.embedId ?? '')})`
});
