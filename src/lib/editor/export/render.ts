// DOM-less document renderers (FR-100, DR-007): TipTap v3's native machinery
// only — MarkdownManager (serialize + parse round-trip) and the static
// renderer for HTML. No hand-rolled serializers; custom nodes carry their own
// markdown specs (math-block/code-block/diagram-embed). Runs in the export
// worker and the print route — never import this from the main bundle.
import { MarkdownManager } from '@tiptap/markdown';
import { escapeHTML, renderToHTMLString } from '@tiptap/static-renderer';
import katex from 'katex';
import { createSharedExtensions } from '../shared-extensions';
import { contentToLines } from '$lib/snapshots/diff';
import type { PmDocJson } from '$lib/shared/types';
import type { JSONContent } from '@tiptap/core';

// The VIEW-FREE extension set (schema + serialization, no NodeViews/Dexie) —
// this module runs in the export worker and the print route (NFR-01).
function extensions() {
	return createSharedExtensions();
}

function manager(): MarkdownManager {
	return new MarkdownManager({ extensions: extensions() });
}

/** ProseMirror JSON → Markdown via the native serializer (FR-100). */
export function renderMarkdownDoc(content: PmDocJson): string {
	return manager().serialize(content as JSONContent);
}

/** Markdown → ProseMirror JSON — the FR-100 round-trip counterpart. */
export function parseMarkdownDoc(markdown: string): PmDocJson {
	return manager().parse(markdown) as PmDocJson;
}

/** Plain text: the same projection snapshots diff over (one line per block). */
export function renderTextDoc(content: PmDocJson): string {
	return contentToLines(content).join('\n');
}

export interface HtmlRenderContext {
	title: string;
	/** embedId → SVG thumbnail markup, embedded as data URIs (self-contained). */
	diagrams?: Record<string, string>;
	/**
	 * Override the math-block markup. Default: a `<figure>` around KaTeX MathML.
	 * EPUB (FR-102) emits the bare `<math>` element instead.
	 */
	renderMath?: (latex: string) => string;
	/**
	 * Override the diagram-embed markup. Default: the SVG inlined as a data URI.
	 * EPUB (FR-102) references a file packaged alongside the chapter.
	 */
	renderDiagram?: (embedId: string, svg: string | undefined) => string;
}

function svgDataUri(svg: string): string {
	// btoa is Latin-1 only; round-trip through UTF-8 escapes first.
	return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
}

/**
 * LaTeX → MathML via KaTeX (no stylesheet dependency). Shared by the HTML
 * export and EPUB 3, which renders MathML natively (FR-102).
 */
export function mathToMathML(latex: string): string {
	return katex.renderToString(latex, { displayMode: true, output: 'mathml', throwOnError: false });
}

/** The bare `<math>…</math>` element from KaTeX's wrapper, for XHTML output. */
export function bareMathML(latex: string): string {
	const markup = mathToMathML(latex);
	const start = markup.indexOf('<math');
	const end = markup.lastIndexOf('</math>');
	// A KaTeX parse error yields an error span, not MathML — keep it either way.
	return start === -1 || end === -1 ? markup : markup.slice(start, end + '</math>'.length);
}

/**
 * ProseMirror JSON → body HTML. Custom atoms map to real output: math renders
 * to MathML via KaTeX (no stylesheet dependency), diagrams embed their SVG
 * thumbnail as a data URI. Used by the HTML export and the paged print route.
 */
export function renderHtmlBody(content: PmDocJson, context: HtmlRenderContext): string {
	return renderToHTMLString({
		content: content as JSONContent,
		extensions: extensions(),
		options: {
			nodeMapping: {
				mathBlock: ({ node }) => {
					const latex = String((node as unknown as JSONContent).attrs?.latex ?? '');
					if (context.renderMath) return context.renderMath(latex);
					return `<figure class="math">${mathToMathML(latex)}</figure>`;
				},
				excalidrawEmbed: ({ node }) => {
					const embedId = String((node as unknown as JSONContent).attrs?.embedId ?? '');
					const svg = context.diagrams?.[embedId];
					if (context.renderDiagram) return context.renderDiagram(embedId, svg);
					if (!svg) return `<figure class="diagram diagram-missing">[Diagram]</figure>`;
					return `<figure class="diagram"><img src="${svgDataUri(svg)}" alt="Diagram"></figure>`;
				}
			}
		}
	});
}

/** ProseMirror JSON → a standalone, self-contained HTML document (FR-100). */
export function renderHtmlDoc(content: PmDocJson, context: HtmlRenderContext): string {
	return htmlShell(context.title, renderHtmlBody(content, context));
}

/** Shared page shell for HTML export and the paged print pipeline. */
export function htmlShell(title: string, body: string): string {
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHTML(title)}</title>
<style>${DOC_CSS}</style>
</head>
<body>
<main>${body}</main>
</body>
</html>`;
}

/**
 * Neutral, self-contained document styling (an exported artifact, not app
 * chrome — deliberately theme-independent, no color beyond structure).
 */
export const DOC_CSS = `
main { max-width: 44rem; margin: 2rem auto; padding: 0 1.25rem;
	font-family: Georgia, 'Times New Roman', serif; line-height: 1.6; }
h1, h2, h3, h4 { line-height: 1.25; font-family: system-ui, sans-serif; }
pre { padding: 0.75em 1em; border: 1px solid currentColor; border-radius: 4px;
	overflow-x: auto; }
pre, code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 0.9em; }
blockquote { border-left: 3px solid currentColor; margin-left: 0; padding-left: 1em; }
table { border-collapse: collapse; width: 100%; }
th, td { border: 1px solid currentColor; padding: 0.35em 0.6em; vertical-align: top; }
img { max-width: 100%; height: auto; }
figure { margin: 1em 0; text-align: center; }
figure.diagram-missing { font-family: ui-monospace, monospace; opacity: 0.6; }
ul[data-type='taskList'] { list-style: none; padding-left: 0.2em; }
hr { border: none; border-top: 1px solid currentColor; margin: 1.5em 0; }
@page { margin: 20mm; }
`;
