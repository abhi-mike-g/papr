// @vitest-environment jsdom
// FR-034: the document font mark round-trips through PM JSON with its catalog
// id intact, and a pre-mark document is unchanged by the migration load.
import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { createEditorExtensions } from '../editor-extensions';
import { migrateContent } from '../content-migrations';
import type { PmDocJson } from '$lib/shared/types';

const schema = getSchema(createEditorExtensions());

function roundTrip(doc: PmDocJson): PmDocJson {
	return schema.nodeFromJSON(doc).toJSON() as PmDocJson;
}
type Marked = {
	content?: { content?: { marks?: { type: string; attrs?: Record<string, unknown> }[] }[] }[];
};

describe('document font mark (FR-034)', () => {
	it('preserves the fontFamily catalog id through a PM JSON round-trip', () => {
		const doc: PmDocJson = {
			type: 'doc',
			content: [
				{
					type: 'paragraph',
					content: [
						{
							type: 'text',
							text: 'hello',
							marks: [{ type: 'textStyle', attrs: { fontFamily: 'roboto' } }]
						}
					]
				}
			]
		};
		const mark = (roundTrip(doc) as Marked).content?.[0]?.content?.[0]?.marks?.[0];
		expect(mark?.type).toBe('textStyle');
		expect(mark?.attrs?.fontFamily).toBe('roboto');
	});

	it('coexists with the colour attribute on the same textStyle mark', () => {
		const doc: PmDocJson = {
			type: 'doc',
			content: [
				{
					type: 'paragraph',
					content: [
						{
							type: 'text',
							text: 'x',
							marks: [{ type: 'textStyle', attrs: { fontFamily: 'lora', color: '#ff0000' } }]
						}
					]
				}
			]
		};
		const attrs = (roundTrip(doc) as Marked).content?.[0]?.content?.[0]?.marks?.[0]?.attrs;
		expect(attrs?.fontFamily).toBe('lora');
		expect(attrs?.color).toBe('#ff0000');
	});

	it('a pre-mark document is unchanged by the migration load', () => {
		const preMark: PmDocJson = {
			type: 'doc',
			content: [
				{ type: 'paragraph', content: [{ type: 'text', text: 'plain' }] },
				{
					type: 'paragraph',
					content: [
						{
							type: 'text',
							text: 'red',
							marks: [{ type: 'textStyle', attrs: { color: '#ff0000' } }]
						}
					]
				}
			]
		};
		// The migration must be a no-op (the font attribute is additive/optional).
		expect(migrateContent(preMark)).toEqual(preMark);
		// Unmarked text gains NO font mark through the schema round-trip — the
		// font attribute never spuriously appears (TipTap normalises other
		// defaults like textAlign, unrelated to FR-034).
		const plain: PmDocJson = {
			type: 'doc',
			content: [{ type: 'paragraph', content: [{ type: 'text', text: 'plain' }] }]
		};
		const node = (roundTrip(plain) as Marked).content?.[0]?.content?.[0];
		expect((node as { marks?: unknown }).marks).toBeUndefined();
	});
});
