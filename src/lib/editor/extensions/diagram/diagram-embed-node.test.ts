// @vitest-environment jsdom
// FR-044: the excalidrawEmbed node serializes to PM JSON and round-trips with
// its embedId (the diagrams record's ownerRef) intact.
import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { createEditorExtensions } from '../../editor-extensions';
import type { PmDocJson } from '$lib/shared/types';

const schema = getSchema(createEditorExtensions());

function roundTrip(doc: PmDocJson): PmDocJson {
	return schema.nodeFromJSON(doc).toJSON() as PmDocJson;
}

describe('excalidrawEmbed PM JSON round-trip (FR-044)', () => {
	it('preserves the embedId attr exactly', () => {
		const doc: PmDocJson = {
			type: 'doc',
			content: [
				{
					type: 'excalidrawEmbed',
					attrs: { embedId: '6f2f9a3c-1111-2222-3333-444455556666' }
				}
			]
		};
		expect(roundTrip(doc)).toEqual(doc);
	});

	it('survives between rich-text neighbours', () => {
		const doc: PmDocJson = {
			type: 'doc',
			content: [
				{ type: 'paragraph', content: [{ type: 'text', text: 'above' }] },
				{ type: 'excalidrawEmbed', attrs: { embedId: 'node-1' } },
				{ type: 'paragraph', content: [{ type: 'text', text: 'below' }] }
			]
		};
		const out = roundTrip(doc);
		expect(out.content?.[1]).toEqual(doc.content?.[1]);
		expect(out.content).toHaveLength(3);
	});

	it('is an atom block with an empty-string default embedId', () => {
		expect(schema.nodes.excalidrawEmbed.spec.atom).toBe(true);
		expect(schema.nodes.excalidrawEmbed.spec.group).toBe('block');
		const bare: PmDocJson = { type: 'doc', content: [{ type: 'excalidrawEmbed' }] };
		expect(roundTrip(bare)).toEqual({
			type: 'doc',
			content: [{ type: 'excalidrawEmbed', attrs: { embedId: '' } }]
		});
	});
});
