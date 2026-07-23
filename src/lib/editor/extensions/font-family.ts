// FR-034 document font family — a per-selection formatting attribute on the
// existing TextStyle mark (present since Phase 2), like Word/Docs. Content
// stores a font CATALOG ID (never a raw name); the id resolves to a CSS stack
// at render time. View-free (imports only the catalog), so the export worker
// serializes it identically (Phase 8 headless rule). Registered in note + book
// only — never in typeset modes (engine-controlled, DR-005).
import { Extension } from '@tiptap/core';
import { resolveFontStack } from '$lib/fonts/catalog';

declare module '@tiptap/core' {
	interface Commands<ReturnType> {
		paprFontFamily: {
			/** Apply a catalog font id to the selection (FR-034). */
			setDocumentFont: (id: string) => ReturnType;
			/** Clear the font mark → the document falls back to --font-doc-default. */
			unsetDocumentFont: () => ReturnType;
		};
	}
}

export const PaprFontFamily = Extension.create({
	name: 'paprFontFamily',

	addGlobalAttributes() {
		return [
			{
				types: ['textStyle'],
				attributes: {
					fontFamily: {
						default: null,
						// The catalog id rides in data-font (round-trips the id); the
						// resolved stack rides in the style so exported HTML is
						// self-contained (matches the KaTeX-MathML export decision).
						parseHTML: (element) => element.getAttribute('data-font') || null,
						renderHTML: (attributes) => {
							const id = attributes.fontFamily as string | null;
							const stack = resolveFontStack(id);
							if (!id || !stack) return {};
							return { 'data-font': id, style: `font-family: ${stack}` };
						}
					}
				}
			}
		];
	},

	addCommands() {
		return {
			setDocumentFont:
				(id) =>
				({ chain }) =>
					chain().setMark('textStyle', { fontFamily: id }).run(),
			unsetDocumentFont:
				() =>
				({ chain }) =>
					chain().setMark('textStyle', { fontFamily: null }).removeEmptyTextStyle().run()
		};
	}
});
