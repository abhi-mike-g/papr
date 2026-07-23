// @vitest-environment jsdom
// FR-100: Markdown/HTML/TXT renders for a document containing every custom
// node, and the Markdown round-trip through the native parser.
import { describe, expect, it } from 'vitest';
import { parseMarkdownDoc, renderHtmlDoc, renderMarkdownDoc, renderTextDoc } from './render';
import type { PmDocJson } from '$lib/shared/types';

const fixture: PmDocJson = {
	type: 'doc',
	content: [
		{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Chapter' }] },
		{
			type: 'paragraph',
			content: [
				{ type: 'text', text: 'plain ' },
				{ type: 'text', marks: [{ type: 'bold' }], text: 'bold' }
			]
		},
		{
			type: 'bulletList',
			content: [
				{
					type: 'listItem',
					content: [{ type: 'paragraph', content: [{ type: 'text', text: 'item one' }] }]
				}
			]
		},
		{ type: 'codeBlock', attrs: { language: 'python', code: 'print(1)\nprint(2)' } },
		{ type: 'mathBlock', attrs: { latex: 'e = mc^2' } },
		{ type: 'excalidrawEmbed', attrs: { embedId: 'embed-123' } },
		{
			type: 'blockquote',
			content: [{ type: 'paragraph', content: [{ type: 'text', text: 'quoted' }] }]
		}
	]
};

type JsonNode = { type?: string; attrs?: Record<string, unknown>; content?: JsonNode[] };

function findNode(doc: PmDocJson, type: string): JsonNode | undefined {
	const walk = (nodes: JsonNode[]): JsonNode | undefined => {
		for (const node of nodes) {
			if (node.type === type) return node;
			const hit = walk(node.content ?? []);
			if (hit) return hit;
		}
		return undefined;
	};
	return walk((doc.content as JsonNode[]) ?? []);
}

describe('renderMarkdownDoc (native serializer)', () => {
	it('serializes built-ins and every custom node', () => {
		const md = renderMarkdownDoc(fixture);
		expect(md).toContain('## Chapter');
		expect(md).toContain('**bold**');
		expect(md).toContain('item one');
		expect(md).toContain('```python');
		expect(md).toContain('print(2)');
		expect(md).toContain('$$\ne = mc^2\n$$');
		expect(md).toContain('![Diagram](papr:diagram/embed-123)');
		expect(md).toContain('> quoted');
	});

	it('round-trips through parseMarkdown (FR-100 AC)', () => {
		const parsed = parseMarkdownDoc(renderMarkdownDoc(fixture));
		expect(findNode(parsed, 'heading')?.attrs?.level).toBe(2);
		expect(findNode(parsed, 'codeBlock')?.attrs).toMatchObject({
			language: 'python',
			code: 'print(1)\nprint(2)'
		});
		expect(findNode(parsed, 'mathBlock')?.attrs?.latex).toBe('e = mc^2');
		expect(findNode(parsed, 'excalidrawEmbed')?.attrs?.embedId).toBe('embed-123');
		expect(findNode(parsed, 'bulletList')).toBeTruthy();
		expect(findNode(parsed, 'blockquote')).toBeTruthy();
	});
});

describe('renderHtmlDoc (DOM-less static render)', () => {
	it('produces a standalone document with real output for custom atoms', () => {
		const html = renderHtmlDoc(fixture, {
			title: 'My <Chapter>',
			diagrams: { 'embed-123': '<svg xmlns="http://www.w3.org/2000/svg"></svg>' }
		});
		expect(html.startsWith('<!doctype html>')).toBe(true);
		expect(html).toContain('My &lt;Chapter&gt;</title>');
		expect(html).toContain('<h2>Chapter</h2>');
		expect(html).toContain('<strong>bold</strong>');
		// Math → MathML via KaTeX: no stylesheet dependency.
		expect(html).toContain('<math');
		expect(html).toContain('data-language="python"');
		// Diagram → embedded SVG data URI.
		expect(html).toContain('data:image/svg+xml;base64,');
	});

	it('degrades a missing diagram thumbnail to a visible placeholder', () => {
		const html = renderHtmlDoc(fixture, { title: 'x', diagrams: {} });
		expect(html).toContain('diagram-missing');
		expect(html).not.toContain('data:image/svg+xml');
	});
});

describe('renderTextDoc', () => {
	it('projects one line per block (the snapshots extraction)', () => {
		const text = renderTextDoc(fixture);
		expect(text.split('\n')).toEqual([
			'Chapter',
			'plain bold',
			'item one',
			'print(1)',
			'print(2)',
			'e = mc^2',
			'[excalidrawEmbed]',
			'quoted'
		]);
	});
});

describe('document font export (FR-034)', () => {
	const fontDoc: PmDocJson = {
		type: 'doc',
		content: [
			{
				type: 'paragraph',
				content: [
					{ type: 'text', text: 'roman ' },
					{
						type: 'text',
						text: 'sans',
						marks: [{ type: 'textStyle', attrs: { fontFamily: 'roboto' } }]
					}
				]
			}
		]
	};

	it('HTML carries the resolved font stack inline (self-contained, no CDN)', () => {
		const html = renderHtmlDoc(fontDoc, { title: 'f' });
		// The resolved stack, not the raw id, and self-contained (no @import/CDN).
		expect(html).toContain("font-family: 'Roboto Variable'");
		expect(html).not.toContain('fonts.googleapis');
		expect(html).not.toContain('http://');
		expect(html).not.toMatch(/https:\/\//);
	});

	it('Markdown drops the font mark cleanly (no corruption)', () => {
		const md = renderMarkdownDoc(fontDoc);
		expect(md).toContain('roman sans');
		expect(md).not.toContain('roboto');
		expect(md).not.toContain('font-family');
		// still a clean round-trip
		expect(() => parseMarkdownDoc(md)).not.toThrow();
	});
});
