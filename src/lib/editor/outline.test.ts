// FR-012: the outline is extracted from ProseMirror JSON — headings in
// document order, with level and concatenated text.
import { describe, expect, it } from 'vitest';
import { extractOutline } from './outline';
import type { PmDocJson } from '$lib/shared/types';

const heading = (level: number, ...text: string[]) => ({
	type: 'heading',
	attrs: { level },
	content: text.map((t) => ({ type: 'text', text: t }))
});
const para = (text: string) => ({
	type: 'paragraph',
	content: [{ type: 'text', text }]
});
const doc = (...content: unknown[]): PmDocJson => ({ type: 'doc', content });

describe('extractOutline (FR-012)', () => {
	it('returns headings in order with level, text and a stable index', () => {
		const outline = extractOutline(
			doc(heading(1, 'Title'), para('body'), heading(2, 'Section'), heading(3, 'Sub'))
		);
		expect(outline).toEqual([
			{ index: 0, level: 1, text: 'Title' },
			{ index: 1, level: 2, text: 'Section' },
			{ index: 2, level: 3, text: 'Sub' }
		]);
	});

	it('is empty for an empty or heading-less document', () => {
		expect(extractOutline(null)).toEqual([]);
		expect(extractOutline(doc())).toEqual([]);
		expect(extractOutline(doc(para('just prose')))).toEqual([]);
	});

	it('concatenates split text nodes (marks) and defaults level to 1', () => {
		const bolded = {
			type: 'heading',
			attrs: {},
			content: [
				{ type: 'text', text: 'Hello ' },
				{ type: 'text', marks: [{ type: 'bold' }], text: 'World' }
			]
		};
		expect(extractOutline(doc(bolded))).toEqual([{ index: 0, level: 1, text: 'Hello World' }]);
	});

	it('finds headings nested inside container blocks (e.g. blockquote)', () => {
		const quoted = { type: 'blockquote', content: [heading(2, 'Quoted')] };
		expect(extractOutline(doc(para('a'), quoted))).toEqual([
			{ index: 0, level: 2, text: 'Quoted' }
		]);
	});

	it('live-update contract: removing a heading re-indexes the rest', () => {
		const before = extractOutline(doc(heading(1, 'A'), heading(1, 'B'), heading(1, 'C')));
		const after = extractOutline(doc(heading(1, 'A'), heading(1, 'C')));
		expect(before.map((e) => e.text)).toEqual(['A', 'B', 'C']);
		expect(after).toEqual([
			{ index: 0, level: 1, text: 'A' },
			{ index: 1, level: 1, text: 'C' }
		]);
	});
});
