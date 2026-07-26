// EPUB 3 chapter rendering (FR-102): the existing DOM-less HTML renderer,
// pointed at XHTML output. TipTap's static renderer already self-closes void
// elements and escapes attributes, so "HTML → XHTML" is a shell + two node
// overrides rather than a second serializer:
//   · math  → the bare `<math>` element (EPUB 3 supports MathML natively)
//   · scene → an `<img>` at a packaged `images/…svg` (no data URIs; a reading
//             system caches real files and EPUB has a manifest for them)
// The binder tree → spine/TOC ordering lives here too, because it is pure.
// View-free: the export worker owns this end to end.
import { bareMathML, renderHtmlBody } from './render';
import { safeName, XML_DECL, xmlEscape } from './xml';
import type { PmDocJson } from '$lib/shared/types';

/** One binder document, as the worker receives it. */
export interface EpubChapterInput {
	id: string;
	title: string;
	parentId: string | null;
	order: number;
	content: PmDocJson;
	/** embedId → SVG scene markup referenced by this chapter. */
	diagrams: Record<string, string>;
}

export interface EpubChapter {
	id: string;
	/** Manifest/spine id, e.g. `ch001`. */
	itemId: string;
	/** Package-relative href, e.g. `text/ch001.xhtml`. */
	href: string;
	title: string;
	xhtml: string;
	/** Whether the body contains MathML (drives the OPF `properties`). */
	mathml: boolean;
	children: EpubChapter[];
}

export interface EpubImage {
	/** Package-relative href, e.g. `images/<embedId>.svg`. */
	href: string;
	itemId: string;
	mediaType: string;
	data: string;
}

const IMAGE_DIR = 'images';
const TEXT_DIR = 'text';

/**
 * Depth-first binder order (FR-102): siblings by `order`, children after their
 * parent — the same rule `binder/tree.ts` uses, kept local so the worker needs
 * no view-layer import. Orphans surface at the root rather than vanishing.
 */
export function orderChapters(
	inputs: EpubChapterInput[]
): { input: EpubChapterInput; depth: number; parentId: string | null }[] {
	const byParent = new Map<string | null, EpubChapterInput[]>();
	const ids = new Set(inputs.map((input) => input.id));
	for (const input of inputs) {
		const parent = input.parentId !== null && ids.has(input.parentId) ? input.parentId : null;
		const siblings = byParent.get(parent) ?? [];
		siblings.push(input);
		byParent.set(parent, siblings);
	}
	const out: { input: EpubChapterInput; depth: number; parentId: string | null }[] = [];
	const walk = (parent: string | null, depth: number) => {
		const siblings = [...(byParent.get(parent) ?? [])].sort((a, b) => a.order - b.order);
		for (const input of siblings) {
			out.push({ input, depth, parentId: parent });
			walk(input.id, depth + 1);
		}
	};
	walk(null, 0);
	return out;
}

function xhtmlShell(title: string, body: string): string {
	return (
		XML_DECL +
		'<!DOCTYPE html>\n' +
		'<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en" lang="en">\n' +
		`<head><meta charset="utf-8"/><title>${xmlEscape(title)}</title>` +
		'<link rel="stylesheet" type="text/css" href="../style.css"/></head>\n' +
		`<body>${body}</body>\n</html>\n`
	);
}

/**
 * Render every chapter and collect the images they reference. The binder title
 * leads each chapter as an `<h1>` — it is the TOC target, and a reading system
 * needs a heading to land on.
 */
export function renderChapters(inputs: EpubChapterInput[]): {
	chapters: EpubChapter[];
	flat: EpubChapter[];
	images: EpubImage[];
} {
	const images = new Map<string, EpubImage>();
	const flat: EpubChapter[] = [];
	const byId = new Map<string, EpubChapter>();
	const roots: EpubChapter[] = [];

	for (const [position, entry] of orderChapters(inputs).entries()) {
		const { input, parentId } = entry;
		const itemId = `ch${String(position + 1).padStart(3, '0')}`;
		const body = renderHtmlBody(input.content, {
			title: input.title,
			diagrams: input.diagrams,
			renderMath: (latex) => `<figure class="math">${bareMathML(latex)}</figure>`,
			renderDiagram: (embedId, svg) => {
				if (!svg) return '<figure class="diagram diagram-missing">[Diagram]</figure>';
				const href = `${IMAGE_DIR}/${safeName(embedId, 'scene')}.svg`;
				if (!images.has(href)) {
					images.set(href, {
						href,
						itemId: `img-${safeName(embedId, 'scene')}`,
						mediaType: 'image/svg+xml',
						data: svg
					});
				}
				return `<figure class="diagram"><img src="../${href}" alt="Diagram"/></figure>`;
			}
		});
		const section =
			`<section epub:type="chapter" id="${itemId}">` +
			`<h1 class="chapter-title">${xmlEscape(input.title)}</h1>${body}</section>`;

		const chapter: EpubChapter = {
			id: input.id,
			itemId,
			href: `${TEXT_DIR}/${itemId}.xhtml`,
			title: input.title,
			xhtml: xhtmlShell(input.title, section),
			mathml: body.includes('<math'),
			children: []
		};
		byId.set(input.id, chapter);
		flat.push(chapter);
		const parent = parentId === null ? null : byId.get(parentId);
		if (parent) parent.children.push(chapter);
		else roots.push(chapter);
	}

	return { chapters: roots, flat, images: [...images.values()] };
}
