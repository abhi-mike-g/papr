// ODT packaging (FR-102): the fixed ODF 1.3 parts around the rendered body —
// `mimetype` (FIRST and STORED, or the file is invalid), `META-INF/manifest.xml`,
// `content.xml`, `styles.xml`, `meta.xml`, plus any `Pictures/` payload the body
// referenced. View-free; returns zip entries for the shared packager.
import { renderOdtBody } from './odt-render';
import { XML_DECL, xmlEscape } from './xml';
import type { ZipEntry } from './zip';
import type { PmDocJson } from '$lib/shared/types';

export const ODT_MIMETYPE = 'application/vnd.oasis.opendocument.text';

const OFFICE_NS = [
	'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"',
	'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"',
	'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"',
	'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"',
	'xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"',
	'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"',
	'xmlns:xlink="http://www.w3.org/1999/xlink"',
	'xmlns:dc="http://purl.org/dc/elements/1.1/"',
	'xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0"',
	'xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"',
	'xmlns:number="urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0"'
].join(' ');

/** Heading sizes (pt) h1…h6 — the DOC_CSS hierarchy, in ODF terms. */
const HEADING_PT = [20, 17, 15, 13.5, 12.5, 12];

function headingStyles(): string {
	return HEADING_PT.map(
		(size, index) =>
			`<style:style style:name="Heading_20_${index + 1}" style:display-name="Heading ${index + 1}"` +
			` style:family="paragraph" style:parent-style-name="Standard" style:next-style-name="Standard"` +
			` style:default-outline-level="${index + 1}">` +
			`<style:paragraph-properties fo:margin-top="0.4cm" fo:margin-bottom="0.2cm" fo:keep-with-next="always"/>` +
			`<style:text-properties fo:font-size="${size}pt" fo:font-weight="bold" style:font-size-asian="${size}pt" style:font-weight-asian="bold"/>` +
			`</style:style>`
	).join('');
}

/** Every named style the body may reference — a reader needs all of them. */
function namedStyles(): string {
	return (
		'<style:style style:name="Standard" style:family="paragraph">' +
		'<style:paragraph-properties fo:margin-bottom="0.25cm" fo:line-height="150%"/>' +
		'<style:text-properties fo:font-size="11pt"/></style:style>' +
		headingStyles() +
		'<style:style style:name="Center" style:family="paragraph" style:parent-style-name="Standard">' +
		'<style:paragraph-properties fo:text-align="center"/></style:style>' +
		'<style:style style:name="Right" style:family="paragraph" style:parent-style-name="Standard">' +
		'<style:paragraph-properties fo:text-align="end"/></style:style>' +
		'<style:style style:name="Justify" style:family="paragraph" style:parent-style-name="Standard">' +
		'<style:paragraph-properties fo:text-align="justify"/></style:style>' +
		'<style:style style:name="Quotation" style:display-name="Quotation" style:family="paragraph" style:parent-style-name="Standard">' +
		'<style:paragraph-properties fo:margin-left="1cm" fo:margin-right="0.5cm" fo:border-left="2pt solid #808080" fo:padding-left="0.3cm"/>' +
		'</style:style>' +
		'<style:style style:name="Preformatted_20_Text" style:display-name="Preformatted Text" style:family="paragraph" style:parent-style-name="Standard">' +
		'<style:paragraph-properties fo:margin-bottom="0cm" fo:line-height="120%"/>' +
		'<style:text-properties style:font-name="Mono" style:font-name-asian="Mono" style:font-name-complex="Mono" fo:font-size="10pt"/>' +
		'</style:style>' +
		'<style:style style:name="Table_20_Heading" style:display-name="Table Heading" style:family="paragraph" style:parent-style-name="Standard">' +
		'<style:paragraph-properties fo:text-align="center"/>' +
		'<style:text-properties fo:font-weight="bold" style:font-weight-asian="bold"/></style:style>' +
		'<style:style style:name="Horizontal_20_Line" style:display-name="Horizontal Line" style:family="paragraph" style:parent-style-name="Standard">' +
		'<style:paragraph-properties fo:margin-top="0.25cm" fo:margin-bottom="0.25cm" fo:border-bottom="1pt solid #808080" fo:padding="0cm"/>' +
		'</style:style>'
	);
}

/** Bullet (L1) and numbered (L2) list styles, five levels each. */
function listStyles(): string {
	const levels = [1, 2, 3, 4, 5];
	const properties = (level: number) =>
		`<style:list-level-properties text:list-level-position-and-space-mode="label-alignment">` +
		`<style:list-level-label-alignment text:label-followed-by="listtab" fo:text-indent="-0.635cm" fo:margin-left="${(level * 0.635).toFixed(3)}cm"/>` +
		`</style:list-level-properties>`;
	const bullets = ['•', '◦', '▪', '•', '◦'];
	return (
		'<text:list-style style:name="L1">' +
		levels
			.map(
				(level) =>
					`<text:list-level-style-bullet text:level="${level}" text:bullet-char="${xmlEscape(bullets[level - 1]!)}">${properties(level)}</text:list-level-style-bullet>`
			)
			.join('') +
		'</text:list-style>' +
		'<text:list-style style:name="L2">' +
		levels
			.map(
				(level) =>
					`<text:list-level-style-number text:level="${level}" style:num-format="1" style:num-suffix=".">${properties(level)}</text:list-level-style-number>`
			)
			.join('') +
		'</text:list-style>'
	);
}

function stylesXml(fontFaces: string): string {
	return (
		XML_DECL +
		`<office:document-styles ${OFFICE_NS} office:version="1.3">` +
		`<office:font-face-decls>${fontFaces}</office:font-face-decls>` +
		`<office:styles>${namedStyles()}${listStyles()}</office:styles>` +
		'<office:automatic-styles>' +
		'<style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="21.001cm" fo:page-height="29.7cm"' +
		' style:print-orientation="portrait" fo:margin-top="2cm" fo:margin-bottom="2cm" fo:margin-left="2cm" fo:margin-right="2cm"/></style:page-layout>' +
		'</office:automatic-styles>' +
		'<office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1"/></office:master-styles>' +
		'</office:document-styles>'
	);
}

function metaXml(title: string, author: string, modified: string): string {
	return (
		XML_DECL +
		`<office:document-meta ${OFFICE_NS} office:version="1.3"><office:meta>` +
		'<meta:generator>papr</meta:generator>' +
		`<dc:title>${xmlEscape(title)}</dc:title>` +
		(author ? `<dc:creator>${xmlEscape(author)}</dc:creator>` : '') +
		`<dc:date>${xmlEscape(modified)}</dc:date>` +
		'</office:meta></office:document-meta>'
	);
}

function manifestXml(pictures: { path: string; mediaType: string }[]): string {
	const entry = (path: string, mediaType: string) =>
		`<manifest:file-entry manifest:full-path="${xmlEscape(path)}" manifest:media-type="${xmlEscape(mediaType)}"/>`;
	return (
		XML_DECL +
		'<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">' +
		entry('/', ODT_MIMETYPE) +
		entry('content.xml', 'text/xml') +
		entry('styles.xml', 'text/xml') +
		entry('meta.xml', 'text/xml') +
		pictures.map((picture) => entry(picture.path, picture.mediaType)).join('') +
		'</manifest:manifest>'
	);
}

export interface OdtOptions {
	title: string;
	author: string;
	/** ISO-8601 timestamp; passed in so the output is deterministic in tests. */
	modified: string;
	/** embedId → SVG scene markup, for diagram embeds. */
	diagrams?: Record<string, string>;
}

/** ProseMirror JSON → the ODT package as ordered zip entries (FR-102). */
export function buildOdtEntries(content: PmDocJson, options: OdtOptions): ZipEntry[] {
	const rendered = renderOdtBody(content, options.diagrams ?? {});
	const contentXml =
		XML_DECL +
		`<office:document-content ${OFFICE_NS} office:version="1.3">` +
		`<office:font-face-decls>${rendered.fontFaces}</office:font-face-decls>` +
		`<office:automatic-styles>${rendered.automaticStyles}</office:automatic-styles>` +
		`<office:body><office:text>${rendered.body}</office:text></office:body>` +
		'</office:document-content>';

	return [
		// FIRST and STORED — the ODF package rule.
		{ path: 'mimetype', data: ODT_MIMETYPE, store: true },
		{ path: 'META-INF/manifest.xml', data: manifestXml(rendered.pictures) },
		{ path: 'content.xml', data: contentXml },
		{ path: 'styles.xml', data: stylesXml(rendered.fontFaces) },
		{ path: 'meta.xml', data: metaXml(options.title, options.author, options.modified) },
		...rendered.pictures.map((picture) => ({ path: picture.path, data: picture.data }))
	];
}
