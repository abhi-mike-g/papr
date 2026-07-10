// On-load content migrations: pre-Phase-4 codeBlock nodes (text content) are
// converted to the FR-061 atom shape (attrs.code) without touching anything
// else; the migration is idempotent.
import { describe, expect, it } from 'vitest';
import { migrateContent } from './content-migrations';
import type { PmDocJson } from '$lib/shared/types';

const legacyDoc: PmDocJson = {
	type: 'doc',
	content: [
		{ type: 'paragraph', content: [{ type: 'text', text: 'before' }] },
		{
			type: 'codeBlock',
			attrs: { language: 'python' },
			content: [{ type: 'text', text: 'print("hi")\nprint("there")' }]
		},
		{ type: 'paragraph', content: [{ type: 'text', text: 'after' }] }
	]
};

describe('content migrations (FR-061 codeBlock text → attrs.code)', () => {
	it('moves legacy text content into attrs.code and keeps the language', () => {
		const migrated = migrateContent(legacyDoc);
		const block = migrated?.content?.[1] as Record<string, unknown>;
		expect(block.attrs).toEqual({ language: 'python', code: 'print("hi")\nprint("there")' });
		expect(block.content).toBeUndefined();
	});

	it('defaults a missing legacy language to plaintext', () => {
		const migrated = migrateContent({
			type: 'doc',
			content: [{ type: 'codeBlock', content: [{ type: 'text', text: 'raw' }] }]
		});
		const block = migrated?.content?.[0] as Record<string, unknown>;
		expect(block.attrs).toEqual({ language: 'plaintext', code: 'raw' });
	});

	it('leaves non-code nodes untouched and does not mutate the input', () => {
		const before = JSON.parse(JSON.stringify(legacyDoc)) as PmDocJson;
		const migrated = migrateContent(legacyDoc);
		expect(legacyDoc).toEqual(before);
		expect(migrated?.content?.[0]).toEqual(before.content?.[0]);
		expect(migrated?.content?.[2]).toEqual(before.content?.[2]);
	});

	it('is idempotent: new-format blocks pass through unchanged', () => {
		const modern: PmDocJson = {
			type: 'doc',
			content: [{ type: 'codeBlock', attrs: { language: 'rust', code: 'fn main() {}' } }]
		};
		expect(migrateContent(modern)).toEqual(modern);
		expect(migrateContent(migrateContent(legacyDoc))).toEqual(migrateContent(legacyDoc));
	});

	it('passes null / content-less docs through', () => {
		expect(migrateContent(null)).toBeNull();
		expect(migrateContent({ type: 'doc' })).toEqual({ type: 'doc' });
	});
});
