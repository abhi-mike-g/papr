// @vitest-environment jsdom
// FR-061: the code block node serializes to PM JSON and round-trips with its
// attrs (language + raw code) intact — the shape `documents.content` stores.
import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { createEditorExtensions } from '../../editor-extensions';
import { migrateContent } from '../../content-migrations';
import type { PmDocJson } from '$lib/shared/types';

const schema = getSchema(createEditorExtensions());

function roundTrip(doc: PmDocJson): PmDocJson {
	return schema.nodeFromJSON(doc).toJSON() as PmDocJson;
}

describe('code block PM JSON round-trip (FR-061)', () => {
	it('preserves language and code attrs exactly', () => {
		const doc: PmDocJson = {
			type: 'doc',
			content: [
				{
					type: 'codeBlock',
					attrs: {
						language: 'typescript',
						code: 'const s = "quotes \\" and\ttabs";\nconst n = 1;\n'
					}
				}
			]
		};
		expect(roundTrip(doc)).toEqual(doc);
	});

	it('is an atom block: no text content inside the node itself', () => {
		const spec = schema.nodes.codeBlock.spec;
		expect(spec.atom).toBe(true);
		expect(spec.group).toBe('block');
	});

	it('keeps the StarterKit node name so existing documents still parse', () => {
		expect(schema.nodes.codeBlock).toBeDefined();
	});

	it('a migrated pre-Phase-4 block round-trips with its code preserved', () => {
		const legacy: PmDocJson = {
			type: 'doc',
			content: [
				{
					type: 'codeBlock',
					attrs: { language: 'javascript' },
					content: [{ type: 'text', text: 'console.log(42)' }]
				}
			]
		};
		const migrated = migrateContent(legacy)!;
		expect(roundTrip(migrated)).toEqual({
			type: 'doc',
			content: [{ type: 'codeBlock', attrs: { language: 'javascript', code: 'console.log(42)' } }]
		});
	});

	it('defaults attrs on a bare node (plaintext, empty code)', () => {
		const bare: PmDocJson = { type: 'doc', content: [{ type: 'codeBlock' }] };
		expect(roundTrip(bare)).toEqual({
			type: 'doc',
			content: [{ type: 'codeBlock', attrs: { language: 'plaintext', code: '' } }]
		});
	});
});
