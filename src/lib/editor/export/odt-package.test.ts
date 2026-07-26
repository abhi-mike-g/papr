// @vitest-environment jsdom
// FR-102 ODT: the package rules (mimetype first + stored, required parts) and
// XML well-formedness of every part — structure, not rendering. Plus the
// per-format custom-node choices the FR commits to.
import { describe, expect, it } from 'vitest';
import { buildOdtEntries, ODT_MIMETYPE } from './odt-package';
import { writeZip } from './zip';
import {
	expectMimetypeFirst,
	expectXmlPartsWellFormed,
	parseXml,
	readZip
} from '../../../tests/zip-xml';
import type { PmDocJson } from '$lib/shared/types';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="384" height="192"></svg>';

const fixture: PmDocJson = {
	type: 'doc',
	content: [
		{
			type: 'heading',
			attrs: { level: 1 },
			content: [{ type: 'text', text: 'Ampersands & <angles>' }]
		},
		{
			type: 'paragraph',
			content: [
				{ type: 'text', marks: [{ type: 'bold' }], text: 'bold' },
				{ type: 'text', marks: [{ type: 'italic' }], text: 'italic' },
				{ type: 'text', marks: [{ type: 'underline' }], text: 'under' },
				{ type: 'text', marks: [{ type: 'strike' }], text: 'struck' },
				{
					type: 'text',
					marks: [{ type: 'link', attrs: { href: 'https://example.com/?a=1&b=2' } }],
					text: 'link'
				},
				{
					type: 'text',
					marks: [{ type: 'textStyle', attrs: { color: '#2f6db0', fontFamily: 'roboto' } }],
					text: 'styled'
				}
			]
		},
		{
			type: 'bulletList',
			content: [
				{
					type: 'listItem',
					content: [{ type: 'paragraph', content: [{ type: 'text', text: 'bullet' }] }]
				}
			]
		},
		{
			type: 'taskList',
			content: [
				{
					type: 'taskItem',
					attrs: { checked: true },
					content: [{ type: 'paragraph', content: [{ type: 'text', text: 'done' }] }]
				},
				{
					type: 'taskItem',
					attrs: { checked: false },
					content: [{ type: 'paragraph', content: [{ type: 'text', text: 'todo' }] }]
				}
			]
		},
		{ type: 'codeBlock', attrs: { language: 'python', code: 'if x:\n    print(1)' } },
		{ type: 'mathBlock', attrs: { latex: 'e = mc^2' } },
		{ type: 'excalidrawEmbed', attrs: { embedId: 'embed-1' } },
		{ type: 'horizontalRule' },
		{
			type: 'blockquote',
			content: [{ type: 'paragraph', content: [{ type: 'text', text: 'quoted' }] }]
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
						},
						{
							type: 'tableCell',
							content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cell' }] }]
						}
					]
				}
			]
		}
	]
};

const options = {
	title: 'My & Doc',
	author: 'Ada Lovelace',
	modified: '2026-07-27T10:00:00.000Z',
	diagrams: { 'embed-1': SVG }
};

const entries = buildOdtEntries(fixture, options);
const part = (path: string) => String(entries.find((entry) => entry.path === path)?.data ?? '');

describe('ODT package structure (FR-102)', () => {
	it('puts mimetype first and stores it uncompressed', async () => {
		expect(entries[0]).toMatchObject({ path: 'mimetype', data: ODT_MIMETYPE, store: true });
		expectMimetypeFirst(await writeZip(entries), ODT_MIMETYPE);
	});

	it('contains every required ODF part plus the referenced picture', async () => {
		const files = await readZip(await writeZip(entries));
		for (const path of [
			'mimetype',
			'META-INF/manifest.xml',
			'content.xml',
			'styles.xml',
			'meta.xml'
		]) {
			expect([...files.keys()]).toContain(path);
		}
		expect([...files.keys()]).toContain('Pictures/diagram-embed-1.svg');
	});

	it('emits well-formed XML for every part', async () => {
		const checked = expectXmlPartsWellFormed(await readZip(await writeZip(entries)));
		expect(checked).toEqual(
			expect.arrayContaining([
				'META-INF/manifest.xml',
				'content.xml',
				'styles.xml',
				'meta.xml',
				'Pictures/diagram-embed-1.svg'
			])
		);
	});

	it('lists every packaged file in the manifest', async () => {
		const files = await readZip(await writeZip(entries));
		const manifest = parseXml(files.get('META-INF/manifest.xml')!, 'manifest');
		const paths = [...manifest.getElementsByTagName('manifest:file-entry')].map((entry) =>
			entry.getAttribute('manifest:full-path')
		);
		expect(paths).toContain('/');
		expect(paths).toContain('content.xml');
		expect(paths).toContain('styles.xml');
		expect(paths).toContain('meta.xml');
		expect(paths).toContain('Pictures/diagram-embed-1.svg');
	});

	it('writes the title, the author setting and the timestamp into meta.xml', () => {
		const meta = part('meta.xml');
		expect(meta).toContain('<dc:title>My &amp; Doc</dc:title>');
		expect(meta).toContain('<dc:creator>Ada Lovelace</dc:creator>');
		expect(meta).toContain('<dc:date>2026-07-27T10:00:00.000Z</dc:date>');
	});

	it('omits dc:creator when no author is set', () => {
		const meta = String(
			buildOdtEntries(fixture, { ...options, author: '' }).find((e) => e.path === 'meta.xml')?.data
		);
		expect(meta).not.toContain('dc:creator');
	});
});

describe('ODT body mapping (FR-102)', () => {
	const content = part('content.xml');

	it('maps headings with an outline level and escapes their text', () => {
		expect(content).toContain(
			'<text:h text:style-name="Heading_20_1" text:outline-level="1">Ampersands &amp; &lt;angles&gt;</text:h>'
		);
	});

	it('maps every inline mark to a text style, and links to text:a', () => {
		expect(content).toContain('fo:font-weight="bold"');
		expect(content).toContain('fo:font-style="italic"');
		expect(content).toContain('style:text-underline-style="solid"');
		expect(content).toContain('style:text-line-through-style="solid"');
		expect(content).toContain('fo:color="#2f6db0"');
		expect(content).toContain('xlink:href="https://example.com/?a=1&amp;b=2"');
	});

	it('maps the FR-034 font mark to an ODF font face by catalog NAME', () => {
		expect(content).toContain('<style:font-face style:name="Roboto" svg:font-family="Roboto"');
		expect(content).toContain('style:font-name="Roboto"');
		// Never the raw catalog id, and never an embedded font file.
		expect(content).not.toContain('"roboto"');
		expect(entries.every((entry) => !/\.(woff2?|ttf|otf)$/.test(entry.path))).toBe(true);
	});

	it('renders bullet and task lists, carrying checkbox state into the text', () => {
		expect(content).toContain('<text:list text:style-name="L1">');
		// The trailing space is encoded explicitly — ODF collapses a literal one.
		expect(content).toContain('☑<text:s text:c="1"/>done');
		expect(content).toContain('☐<text:s text:c="1"/>todo');
	});

	it('keeps code monospace with whitespace encoded explicitly', () => {
		expect(content).toContain('<text:p text:style-name="Preformatted_20_Text">if x:</text:p>');
		expect(content).toContain('<text:s text:c="4"/>print(1)');
	});

	it('carries math as its readable LaTeX source (not an ODF formula object)', () => {
		expect(content).toContain('$$ e = mc^2 $$');
		expect(content).not.toContain('draw:object');
	});

	it('places the diagram as a framed Pictures/ image sized from the SVG', () => {
		expect(content).toContain('xlink:href="Pictures/diagram-embed-1.svg"');
		// 384x192 px at 96dpi → 10.16cm x 5.08cm.
		expect(content).toContain('svg:width="10.16cm"');
		expect(content).toContain('svg:height="5.08cm"');
	});

	it('degrades a missing diagram thumbnail to a readable placeholder', () => {
		const plain = String(
			buildOdtEntries(fixture, { ...options, diagrams: {} }).find((e) => e.path === 'content.xml')
				?.data
		);
		expect(plain).toContain('[Diagram]');
		expect(plain).not.toContain('draw:frame');
	});

	it('renders the rule, the quote and the table', () => {
		expect(content).toContain('<text:p text:style-name="Horizontal_20_Line"/>');
		expect(content).toContain('<text:p text:style-name="Quotation">quoted</text:p>');
		expect(content).toContain('<table:table table:name="Table1"');
		expect(content).toContain('<table:table-cell table:style-name="Ta1.cell"');
		expect(content).toContain('<text:p text:style-name="Table_20_Heading">Head</text:p>');
	});
});
