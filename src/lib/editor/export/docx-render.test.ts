// DOCX render smoke (FR-101): the docx library packs a real OOXML zip from
// the ProseMirror tree — PK magic + non-trivial size is the contract here;
// visual fidelity is by construction of the mapping.
import { describe, expect, it } from 'vitest';
import { renderDocxDoc } from './docx-render';
import { readZip } from '../../../tests/zip-xml';
import type { PmDocJson } from '$lib/shared/types';

const doc: PmDocJson = {
	type: 'doc',
	content: [
		{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Title' }] },
		{
			type: 'paragraph',
			content: [{ type: 'text', marks: [{ type: 'bold' }], text: 'bold text' }]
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
		{ type: 'codeBlock', attrs: { language: 'js', code: 'let x;' } },
		{ type: 'mathBlock', attrs: { latex: 'a^2' } },
		{ type: 'excalidrawEmbed', attrs: { embedId: 'e1' } },
		{
			type: 'table',
			content: [
				{
					type: 'tableRow',
					content: [
						{
							type: 'tableCell',
							content: [{ type: 'paragraph', content: [{ type: 'text', text: 'cell' }] }]
						}
					]
				}
			]
		}
	]
};

describe('renderDocxDoc', () => {
	it('produces a valid OOXML container (PK zip magic)', async () => {
		const buffer = await renderDocxDoc(doc, 'Test');
		const bytes = new Uint8Array(buffer);
		expect(bytes.length).toBeGreaterThan(1000);
		expect(String.fromCharCode(bytes[0], bytes[1])).toBe('PK');
	});

	const item = (text: string, ...nested: unknown[]) => ({
		type: 'listItem',
		content: [{ type: 'paragraph', content: [{ type: 'text', text }] }, ...nested]
	});
	const ordered = (...items: unknown[]) => ({ type: 'orderedList', content: items });

	/** `w:numId` / `w:ilvl` of every numbered paragraph, in document order. */
	async function numbering(content: unknown[]): Promise<{ numId: string; level: number }[]> {
		const files = await readZip(await renderDocxDoc({ type: 'doc', content }, 'Lists'));
		const xml = files.get('word/document.xml') ?? '';
		return [...xml.matchAll(/<w:numPr>(.*?)<\/w:numPr>/g)].map(([, inner]) => ({
			numId: /<w:numId w:val="(\d+)"/.exec(inner!)?.[1] ?? '',
			level: Number(/<w:ilvl w:val="(\d+)"/.exec(inner!)?.[1] ?? -1)
		}));
	}

	it('gives each separate ordered list its own numbering, so the second restarts at 1', async () => {
		const [a1, a2, b1] = await numbering([
			ordered(item('one'), item('two')),
			{ type: 'paragraph', content: [{ type: 'text', text: 'between' }] },
			ordered(item('again one'))
		]);
		expect(a1!.numId).toBe(a2!.numId);
		// The same numId would make Word continue the first list: "3." not "1.".
		expect(b1!.numId).not.toBe(a1!.numId);
	});

	it('keeps a nested ordered list on its parent numbering, one level deeper', async () => {
		const [outer, inner] = await numbering([ordered(item('outer', ordered(item('inner'))))]);
		expect(inner!.numId).toBe(outer!.numId);
		expect([outer!.level, inner!.level]).toEqual([0, 1]);
	});

	it('clamps list nesting to the nine levels Word defines', async () => {
		let list: unknown = ordered(item('deepest'));
		for (let depth = 0; depth < 11; depth++) list = ordered(item(`level ${depth}`, list));
		const levels = (await numbering([list])).map((entry) => entry.level);
		expect(levels).toHaveLength(12);
		expect(Math.max(...levels)).toBe(8);
	});
});
