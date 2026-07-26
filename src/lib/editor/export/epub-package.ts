// EPUB 3 packaging (FR-102): the fixed parts around the rendered chapters —
// `mimetype` (FIRST and STORED, or the file is invalid), `META-INF/container.xml`,
// `OEBPS/content.opf` (metadata · manifest · spine), `OEBPS/nav.xhtml` and a
// neutral stylesheet. Spine order and TOC nesting follow the binder tree.
// View-free; returns zip entries for the shared packager.
import { renderChapters, type EpubChapter, type EpubChapterInput } from './epub-render';
import { XML_DECL, xmlEscape } from './xml';
import type { ZipEntry } from './zip';

export const EPUB_MIMETYPE = 'application/epub+zip';
const OPF_DIR = 'OEBPS';

export interface EpubMeta {
	title: string;
	/** From the `author` setting; omitted from the package when blank. */
	author: string;
	language: string;
	/** `urn:uuid:…` — generated per export, passed in so tests are deterministic. */
	identifier: string;
	/** `dcterms:modified`, ISO-8601 with a `Z` and no milliseconds (EPUB 3 §5). */
	modified: string;
}

const CONTAINER_XML =
	XML_DECL +
	'<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">' +
	`<rootfiles><rootfile full-path="${OPF_DIR}/content.opf" media-type="application/oebps-package+xml"/></rootfiles>` +
	'</container>';

/** A reading system supplies its own typography; this only sets structure. */
const STYLE_CSS = `body { margin: 0 5%; line-height: 1.5; }
h1, h2, h3, h4, h5, h6 { line-height: 1.25; }
h1.chapter-title { margin: 2em 0 1em; }
pre { white-space: pre-wrap; overflow-wrap: break-word; padding: 0.75em 1em;
	border: 1px solid currentColor; border-radius: 4px; }
pre, code { font-family: monospace; font-size: 0.9em; }
blockquote { border-left: 3px solid currentColor; margin-left: 0; padding-left: 1em; }
table { border-collapse: collapse; width: 100%; }
th, td { border: 1px solid currentColor; padding: 0.35em 0.6em; vertical-align: top; }
img { max-width: 100%; height: auto; }
figure { margin: 1em 0; text-align: center; }
figure.diagram-missing { font-family: monospace; }
ul[data-type='taskList'] { list-style: none; padding-left: 0.2em; }
hr { border: none; border-top: 1px solid currentColor; margin: 1.5em 0; }
`;

function opf(
	meta: EpubMeta,
	chapters: EpubChapter[],
	images: { href: string; itemId: string; mediaType: string }[]
): string {
	const manifest = [
		'<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
		'<item id="style" href="style.css" media-type="text/css"/>',
		...chapters.map(
			(chapter) =>
				`<item id="${chapter.itemId}" href="${xmlEscape(chapter.href)}" media-type="application/xhtml+xml"${chapter.mathml ? ' properties="mathml"' : ''}/>`
		),
		...images.map(
			(image) =>
				`<item id="${xmlEscape(image.itemId)}" href="${xmlEscape(image.href)}" media-type="${xmlEscape(image.mediaType)}"/>`
		)
	].join('');
	const spine = chapters.map((chapter) => `<itemref idref="${chapter.itemId}"/>`).join('');

	return (
		XML_DECL +
		`<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id" xml:lang="${xmlEscape(meta.language)}">` +
		'<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">' +
		`<dc:identifier id="pub-id">${xmlEscape(meta.identifier)}</dc:identifier>` +
		`<dc:title>${xmlEscape(meta.title)}</dc:title>` +
		`<dc:language>${xmlEscape(meta.language)}</dc:language>` +
		(meta.author ? `<dc:creator>${xmlEscape(meta.author)}</dc:creator>` : '') +
		`<meta property="dcterms:modified">${xmlEscape(meta.modified)}</meta>` +
		'</metadata>' +
		`<manifest>${manifest}</manifest>` +
		`<spine>${spine}</spine>` +
		'</package>'
	);
}

/** Nested `<ol>` mirroring the binder hierarchy — every chapter is listed. */
function navList(chapters: EpubChapter[]): string {
	if (chapters.length === 0) return '';
	const items = chapters
		.map(
			(chapter) =>
				`<li><a href="${xmlEscape(chapter.href)}">${xmlEscape(chapter.title)}</a>${navList(chapter.children)}</li>`
		)
		.join('');
	return `<ol>${items}</ol>`;
}

function nav(meta: EpubMeta, chapters: EpubChapter[]): string {
	return (
		XML_DECL +
		'<!DOCTYPE html>\n' +
		`<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${xmlEscape(meta.language)}" lang="${xmlEscape(meta.language)}">\n` +
		'<head><meta charset="utf-8"/><title>Contents</title><link rel="stylesheet" type="text/css" href="style.css"/></head>\n' +
		'<body><nav epub:type="toc" id="toc"><h1>Contents</h1>' +
		(navList(chapters) || '<ol></ol>') +
		'</nav></body>\n</html>\n'
	);
}

/** Binder documents + metadata → the EPUB package as ordered zip entries. */
export function buildEpubEntries(meta: EpubMeta, inputs: EpubChapterInput[]): ZipEntry[] {
	const { chapters, flat, images } = renderChapters(inputs);
	return [
		// FIRST and STORED — the OCF package rule.
		{ path: 'mimetype', data: EPUB_MIMETYPE, store: true },
		{ path: 'META-INF/container.xml', data: CONTAINER_XML },
		{ path: `${OPF_DIR}/content.opf`, data: opf(meta, flat, images) },
		{ path: `${OPF_DIR}/nav.xhtml`, data: nav(meta, chapters) },
		{ path: `${OPF_DIR}/style.css`, data: STYLE_CSS },
		...flat.map((chapter) => ({ path: `${OPF_DIR}/${chapter.href}`, data: chapter.xhtml })),
		...images.map((image) => ({ path: `${OPF_DIR}/${image.href}`, data: image.data }))
	];
}
