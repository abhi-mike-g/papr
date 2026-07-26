// FR-102 RTF: escaping is the whole format, so it is tested character by
// character; the rest asserts that each construct reaches the output and that
// the deliberate drops degrade readably rather than vanishing.
import { describe, expect, it } from 'vitest';
import { parseColor, renderRtfDoc, rtfEscape } from './rtf-render';
import type { PmDocJson } from '$lib/shared/types';

describe('rtfEscape', () => {
	it('backslashes the three structural characters', () => {
		expect(rtfEscape('a\\b')).toBe('a\\\\b');
		expect(rtfEscape('{x}')).toBe('\\{x\\}');
	});

	it('emits non-ASCII as \\uNNNN? with a signed 16-bit code unit', () => {
		// é = U+00E9 (233, positive); ☐ = U+2610 (9744, positive).
		expect(rtfEscape('é')).toBe('\\u233?');
		expect(rtfEscape('☐')).toBe('\\u9744?');
		// U+F8FF (63743) is above 32767 — the spec's signed representation wraps.
		expect(rtfEscape('\uf8ff')).toBe('\\u-1793?');
	});

	it('splits astral characters into their two surrogate halves', () => {
		// U+1F600 → D83D DE00, both above 32767 so both wrap negative.
		expect(rtfEscape('😀')).toBe('\\u-10179?\\u-8704?');
	});

	it('handles a string containing all three plus non-ASCII', () => {
		expect(rtfEscape('a\\{b}“é”')).toBe('a\\\\\\{b\\}\\u8220?\\u233?\\u8221?');
	});

	it('keeps plain ASCII untouched and turns newlines into \\line', () => {
		expect(rtfEscape('Hello, world! 42')).toBe('Hello, world! 42');
		expect(rtfEscape('a\nb')).toBe('a\\line b');
	});
});

describe('parseColor', () => {
	it('reads hex (short + long) and rgb()', () => {
		expect(parseColor('#2f6db0')).toEqual([47, 109, 176]);
		expect(parseColor('#abc')).toEqual([170, 187, 204]);
		expect(parseColor('rgb(1, 2, 3)')).toEqual([1, 2, 3]);
	});

	it('rejects anything it cannot read rather than guessing', () => {
		expect(parseColor('currentColor')).toBeNull();
		expect(parseColor('#ggg')).toBeNull();
	});
});

const fixture: PmDocJson = {
	type: 'doc',
	content: [
		{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Chapter {one}' }] },
		{
			type: 'paragraph',
			content: [
				{ type: 'text', text: 'plain ' },
				{ type: 'text', marks: [{ type: 'bold' }], text: 'bold' },
				{ type: 'text', marks: [{ type: 'italic' }], text: 'italic' },
				{ type: 'text', marks: [{ type: 'underline' }], text: 'under' },
				{ type: 'text', marks: [{ type: 'strike' }], text: 'struck' },
				{
					type: 'text',
					marks: [{ type: 'link', attrs: { href: 'https://example.com/a?b=1' } }],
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
			type: 'orderedList',
			content: [
				{
					type: 'listItem',
					content: [{ type: 'paragraph', content: [{ type: 'text', text: 'first' }] }]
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
				}
			]
		},
		{ type: 'codeBlock', attrs: { language: 'python', code: 'if x:\n    print("hi")' } },
		{ type: 'mathBlock', attrs: { latex: 'e = mc^2' } },
		{ type: 'excalidrawEmbed', attrs: { embedId: 'embed-1' } },
		{ type: 'image', attrs: { src: 'photo.png', alt: 'A photo' } },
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

describe('renderRtfDoc', () => {
	const rtf = renderRtfDoc(fixture, 'My {Doc}');

	it('opens with a valid RTF header and balances its braces', () => {
		expect(rtf.startsWith('{\\rtf1\\ansi\\ansicpg1252\\uc1')).toBe(true);
		const open = (rtf.match(/(?<!\\)\{/g) ?? []).length;
		const close = (rtf.match(/(?<!\\)\}/g) ?? []).length;
		expect(open).toBe(close);
		expect(rtf.trimEnd().endsWith('}')).toBe(true);
	});

	it('declares a font table (incl. the FR-034 document font) and a color table', () => {
		expect(rtf).toContain('{\\f0\\froman\\fcharset0 Georgia;}');
		expect(rtf).toContain('{\\f1\\fmodern\\fcharset0 Consolas;}');
		// The catalog NAME, not the id — that is what a word processor matches.
		expect(rtf).toContain('Roboto;}');
		expect(rtf).not.toContain('roboto;}');
		expect(rtf).toContain('{\\colortbl;\\red47\\green109\\blue176;}');
	});

	it('escapes the document title in \\info', () => {
		expect(rtf).toContain('{\\title My \\{Doc\\}}');
	});

	it('renders headings as sized, bold paragraphs', () => {
		expect(rtf).toContain('\\fs32\\b Chapter \\{one\\}');
	});

	it('maps every inline mark', () => {
		expect(rtf).toContain('{\\b bold}');
		expect(rtf).toContain('{\\i italic}');
		expect(rtf).toContain('{\\ul under}');
		expect(rtf).toContain('{\\strike struck}');
		expect(rtf).toContain('{\\field{\\*\\fldinst{HYPERLINK "https://example.com/a?b=1"}}');
		expect(rtf).toContain('\\cf1\\f2 styled}');
	});

	it('prefixes list markers (bullet, number, checkbox) with a hanging indent', () => {
		expect(rtf).toContain('\\fi-360\\li720');
		expect(rtf).toContain('\\u8226?\\tab bullet');
		expect(rtf).toContain('1.\\tab first');
		expect(rtf).toContain('\\u9745?\\tab done');
	});

	it('keeps code monospace, one paragraph per line, whitespace intact', () => {
		expect(rtf).toContain('\\f1\\fs20 if x:\\par');
		expect(rtf).toContain('\\f1\\fs20     print("hi")\\par');
	});

	it('carries math as its LaTeX source and diagrams/images as placeholders', () => {
		expect(rtf).toContain('$$ e = mc^2 $$');
		expect(rtf).toContain('[Diagram]');
		expect(rtf).toContain('[Image: A photo]');
	});

	it('renders a horizontal rule, an indented quote and a bordered table', () => {
		expect(rtf).toContain('\\brdrb\\brdrs\\brdrw10');
		expect(rtf).toContain('\\li720');
		expect(rtf).toContain('\\trowd');
		expect(rtf).toContain('\\cellx');
		expect(rtf).toContain('\\row');
		expect(rtf).toContain('{\\b Head}');
	});
});
