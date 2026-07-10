// @vitest-environment jsdom
// FR-060: the math block node serializes to PM JSON and round-trips with its
// LaTeX source intact (backslashes, braces, unicode — nothing is normalized).
import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { createEditorExtensions } from '../../editor-extensions';
import type { PmDocJson } from '$lib/shared/types';

const schema = getSchema(createEditorExtensions());

function roundTrip(doc: PmDocJson): PmDocJson {
	return schema.nodeFromJSON(doc).toJSON() as PmDocJson;
}

describe('math block PM JSON round-trip (FR-060)', () => {
	it('preserves the latex attr exactly, escapes and all', () => {
		const doc: PmDocJson = {
			type: 'doc',
			content: [
				{
					type: 'mathBlock',
					attrs: { latex: '\\frac{a}{b} + \\sum_{i=0}^{n} x_i \\cdot \\alpha' }
				}
			]
		};
		expect(roundTrip(doc)).toEqual(doc);
	});

	it('survives inside surrounding rich text', () => {
		const doc: PmDocJson = {
			type: 'doc',
			content: [
				{ type: 'paragraph', content: [{ type: 'text', text: 'above' }] },
				{ type: 'mathBlock', attrs: { latex: 'e^{i\\pi} = -1' } },
				{ type: 'paragraph', content: [{ type: 'text', text: 'below' }] }
			]
		};
		// Other extensions may add their own attrs to paragraphs (textAlign);
		// the contract here is the math node and its neighbours' text.
		const out = roundTrip(doc);
		expect(out.content?.[1]).toEqual(doc.content?.[1]);
		expect(out.content).toHaveLength(3);
	});

	it('is an atom block with an empty-string default (placeholder state)', () => {
		expect(schema.nodes.mathBlock.spec.atom).toBe(true);
		const bare: PmDocJson = { type: 'doc', content: [{ type: 'mathBlock' }] };
		expect(roundTrip(bare)).toEqual({
			type: 'doc',
			content: [{ type: 'mathBlock', attrs: { latex: '' } }]
		});
	});
});
