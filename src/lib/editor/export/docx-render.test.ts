// DOCX render smoke (FR-101): the docx library packs a real OOXML zip from
// the ProseMirror tree — PK magic + non-trivial size is the contract here;
// visual fidelity is by construction of the mapping.
import { describe, expect, it } from 'vitest';
import { renderDocxDoc } from './docx-render';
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
});
