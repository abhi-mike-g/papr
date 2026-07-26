// @vitest-environment jsdom
// FR-102 EPUB 3: the OCF package rules, XHTML well-formedness of every chapter,
// and the two orderings that make a book a book — spine order equals binder
// order, and nav.xhtml lists every chapter in the binder's hierarchy.
import { describe, expect, it } from 'vitest';
import { buildEpubEntries, EPUB_MIMETYPE, type EpubMeta } from './epub-package';
import { orderChapters, type EpubChapterInput } from './epub-render';
import { writeZip } from './zip';
import {
	expectMimetypeFirst,
	expectXmlPartsWellFormed,
	parseXml,
	readZip
} from '../../../tests/zip-xml';
import type { PmDocJson } from '$lib/shared/types';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="384" height="192"></svg>';

const meta: EpubMeta = {
	title: 'Deep & Wide',
	author: 'Ada Lovelace',
	language: 'en',
	identifier: 'urn:uuid:11111111-2222-3333-4444-555555555555',
	modified: '2026-07-27T10:00:00Z'
};

function prose(text: string): PmDocJson {
	return { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] };
}

function chapter(
	id: string,
	title: string,
	parentId: string | null,
	order: number,
	content = prose(`${title} body`)
): EpubChapterInput {
	return { id, title, parentId, order, content, diagrams: {} };
}

// Deliberately out of order in the array — only `order`/`parentId` may decide.
const book: EpubChapterInput[] = [
	chapter('c', 'Part Two', null, 2),
	chapter('a2', 'Scene B', 'a', 2),
	chapter('a', 'Part One', null, 1),
	chapter('a1', 'Scene A', 'a', 1),
	chapter('b', 'Interlude', null, 1.5, {
		type: 'doc',
		content: [
			{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'A & B' }] },
			{ type: 'codeBlock', attrs: { language: 'python', code: 'if x:\n    print(1)' } },
			{ type: 'mathBlock', attrs: { latex: 'e = mc^2' } },
			{ type: 'excalidrawEmbed', attrs: { embedId: 'embed-1' } },
			{ type: 'horizontalRule' },
			{
				type: 'paragraph',
				content: [
					{
						type: 'text',
						marks: [{ type: 'textStyle', attrs: { fontFamily: 'roboto' } }],
						text: 'styled'
					},
					{ type: 'hardBreak' },
					{ type: 'text', marks: [{ type: 'code' }], text: 'x < y & z' }
				]
			},
			{
				type: 'taskList',
				content: [
					{
						type: 'taskItem',
						attrs: { checked: true },
						content: [{ type: 'paragraph', content: [{ type: 'text', text: 'done' }] }]
					}
				]
			},
			{
				type: 'table',
				content: [
					{
						type: 'tableRow',
						content: [
							{
								type: 'tableHeader',
								content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Head' }] }]
							}
						]
					}
				]
			}
		]
	})
];
book[4]!.diagrams = { 'embed-1': SVG };

const entries = buildEpubEntries(meta, book);
const part = (path: string) => String(entries.find((entry) => entry.path === path)?.data ?? '');

describe('orderChapters (binder tree → reading order)', () => {
	it('walks depth-first, siblings by order, children after their parent', () => {
		expect(orderChapters(book).map((entry) => entry.input.title)).toEqual([
			'Part One',
			'Scene A',
			'Scene B',
			'Interlude',
			'Part Two'
		]);
	});

	it('surfaces an orphan at the root rather than dropping it', () => {
		const orphan = [chapter('x', 'Kept', 'missing-parent', 1)];
		expect(orderChapters(orphan).map((entry) => entry.input.title)).toEqual(['Kept']);
	});
});

describe('EPUB package structure (FR-102)', () => {
	it('puts mimetype first and stores it uncompressed', async () => {
		expect(entries[0]).toMatchObject({ path: 'mimetype', data: EPUB_MIMETYPE, store: true });
		expectMimetypeFirst(await writeZip(entries), EPUB_MIMETYPE);
	});

	it('contains container.xml, the OPF, the nav, a chapter per document, and images', async () => {
		const paths = [...(await readZip(await writeZip(entries))).keys()];
		expect(paths).toContain('META-INF/container.xml');
		expect(paths).toContain('OEBPS/content.opf');
		expect(paths).toContain('OEBPS/nav.xhtml');
		expect(paths).toContain('OEBPS/style.css');
		expect(paths).toContain('OEBPS/images/embed-1.svg');
		expect(paths.filter((path) => /^OEBPS\/text\/ch\d+\.xhtml$/.test(path))).toHaveLength(
			book.length
		);
	});

	it('emits well-formed XML for every XML/XHTML part', async () => {
		const checked = expectXmlPartsWellFormed(await readZip(await writeZip(entries)));
		expect(checked).toEqual(
			expect.arrayContaining([
				'META-INF/container.xml',
				'OEBPS/content.opf',
				'OEBPS/nav.xhtml',
				'OEBPS/text/ch001.xhtml',
				'OEBPS/text/ch005.xhtml'
			])
		);
	});

	it('points container.xml at the OPF', () => {
		expect(part('META-INF/container.xml')).toContain(
			'<rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>'
		);
	});
});

describe('content.opf (FR-102)', () => {
	const opf = parseXml(part('OEBPS/content.opf'), 'content.opf');

	it('carries the required EPUB 3 metadata', () => {
		const text = (tag: string) => opf.getElementsByTagName(tag)[0]?.textContent;
		expect(text('dc:identifier')).toBe(meta.identifier);
		expect(text('dc:title')).toBe('Deep & Wide');
		expect(text('dc:language')).toBe('en');
		expect(text('dc:creator')).toBe('Ada Lovelace');
		expect(opf.querySelector('meta[property="dcterms:modified"]')?.textContent).toBe(meta.modified);
	});

	it('omits dc:creator when no author is set', () => {
		const anonymous = String(
			buildEpubEntries({ ...meta, author: '' }, book).find((e) => e.path === 'OEBPS/content.opf')
				?.data
		);
		expect(anonymous).not.toContain('dc:creator');
	});

	it('spine order equals binder tree order', () => {
		const hrefById = new Map(
			[...opf.getElementsByTagName('item')].map((item) => [
				item.getAttribute('id'),
				item.getAttribute('href')
			])
		);
		const spine = [...opf.getElementsByTagName('itemref')].map((ref) =>
			hrefById.get(ref.getAttribute('idref'))
		);
		expect(spine).toEqual([
			'text/ch001.xhtml',
			'text/ch002.xhtml',
			'text/ch003.xhtml',
			'text/ch004.xhtml',
			'text/ch005.xhtml'
		]);
		// …and ch001 really is the first binder document.
		expect(part('OEBPS/text/ch001.xhtml')).toContain('Part One');
	});

	it('declares the nav, the stylesheet, the images, and mathml where used', () => {
		const items = [...opf.getElementsByTagName('item')];
		expect(
			items.find((item) => item.getAttribute('id') === 'nav')?.getAttribute('properties')
		).toBe('nav');
		expect(items.some((item) => item.getAttribute('media-type') === 'image/svg+xml')).toBe(true);
		// Only the chapter that contains math declares it (EPUB 3 requires this).
		const mathml = items.filter((item) => item.getAttribute('properties') === 'mathml');
		expect(mathml).toHaveLength(1);
		expect(mathml[0]?.getAttribute('href')).toBe('text/ch004.xhtml');
	});
});

describe('nav.xhtml (FR-102)', () => {
	const nav = parseXml(part('OEBPS/nav.xhtml'), 'nav.xhtml');

	it('lists every chapter, in reading order', () => {
		const links = [...nav.getElementsByTagName('a')];
		expect(links.map((link) => link.textContent)).toEqual([
			'Part One',
			'Scene A',
			'Scene B',
			'Interlude',
			'Part Two'
		]);
		expect(links).toHaveLength(book.length);
	});

	it('nests the binder hierarchy — scenes sit inside their part', () => {
		const top = nav.querySelector('nav > ol');
		expect(top?.children).toHaveLength(3); // Part One, Interlude, Part Two
		const nested = [...(top?.children[0]?.getElementsByTagName('a') ?? [])].map(
			(a) => a.textContent
		);
		expect(nested).toEqual(['Part One', 'Scene A', 'Scene B']);
	});
});

describe('chapter XHTML (FR-102)', () => {
	const xhtml = part('OEBPS/text/ch004.xhtml');

	it('is a namespaced XHTML document titled by the binder document', () => {
		expect(xhtml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
		expect(xhtml).toContain('xmlns="http://www.w3.org/1999/xhtml"');
		expect(xhtml).toContain('<title>Interlude</title>');
		expect(xhtml).toContain('<h1 class="chapter-title">Interlude</h1>');
		expect(xhtml).toContain('<link rel="stylesheet" type="text/css" href="../style.css"/>');
	});

	it('escapes text and self-closes void elements (XHTML, not loose HTML)', () => {
		expect(xhtml).toContain('A &amp; B');
		expect(xhtml).toContain('x &lt; y &amp; z');
		expect(xhtml).toContain('<br/>');
		expect(xhtml).toContain('<hr/>');
	});

	it('renders math as bare MathML (EPUB 3 supports it natively)', () => {
		expect(xhtml).toContain('<math');
		expect(xhtml).toContain('</math>');
		// The KaTeX wrapper span never reaches the chapter.
		expect(xhtml).not.toContain('class="katex"');
	});

	it('references the diagram as a packaged file, never a data URI', () => {
		expect(xhtml).toContain('<img src="../images/embed-1.svg" alt="Diagram"/>');
		expect(xhtml).not.toContain('data:image/svg+xml');
	});

	it('keeps code in a <pre> and carries the FR-034 font as a family, not a file', () => {
		expect(xhtml).toContain('<pre');
		expect(xhtml).toContain('print(1)');
		expect(xhtml).toContain("font-family: 'Roboto Variable'");
		expect(entries.every((entry) => !/\.(woff2?|ttf|otf)$/.test(entry.path))).toBe(true);
	});

	it('degrades a missing diagram thumbnail to a readable placeholder', () => {
		const bare = buildEpubEntries(meta, [{ ...book[4]!, diagrams: {} }]).find(
			(entry) => entry.path === 'OEBPS/text/ch001.xhtml'
		);
		expect(String(bare?.data)).toContain('[Diagram]');
	});
});
