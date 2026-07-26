// CMP-20 / FR-102: the per-mode format lists. ODT, RTF and EPUB are offered in
// note + book only — diagram scenes and typeset sources are not ProseMirror
// documents, so a document format has nothing to render there.
import { describe, expect, it } from 'vitest';
import {
	DIAGRAM_EXPORT_ITEMS,
	DOC_EXPORT_ITEMS,
	PROJECT_WIDE_EXPORTS,
	TYPESET_EXPORT_ITEMS
} from './actions';

const INTERCHANGE = ['odt', 'rtf', 'epub'];

describe('export menu items (CMP-20)', () => {
	it('offers the interchange formats in note + book, with readable labels', () => {
		const byId = new Map(DOC_EXPORT_ITEMS.map((item) => [item.id, item.label]));
		expect(byId.get('odt')).toBe('OpenDocument (.odt)');
		expect(byId.get('rtf')).toBe('Rich Text (.rtf)');
		expect(byId.get('epub')).toBe('EPUB (.epub)');
	});

	it('keeps the Phase 8 formats intact (no regression in the shared menu)', () => {
		expect(DOC_EXPORT_ITEMS.map((item) => item.id)).toEqual([
			'markdown',
			'html',
			'pdf',
			'docx',
			'odt',
			'rtf',
			'epub',
			'json',
			'txt',
			'zip'
		]);
	});

	it('offers none of them in diagram or typeset mode', () => {
		for (const format of INTERCHANGE) {
			expect(DIAGRAM_EXPORT_ITEMS.map((item) => item.id)).not.toContain(format);
			expect(TYPESET_EXPORT_ITEMS.map((item) => item.id)).not.toContain(format);
		}
		expect(DIAGRAM_EXPORT_ITEMS.map((item) => item.id)).toEqual(['svg', 'png', 'zip']);
		expect(TYPESET_EXPORT_ITEMS.map((item) => item.id)).toEqual(['zip']);
	});

	it('treats EPUB as project-wide (the book, not the open chapter)', () => {
		expect(PROJECT_WIDE_EXPORTS).toContain('epub');
		expect(PROJECT_WIDE_EXPORTS).toContain('zip');
		expect(PROJECT_WIDE_EXPORTS).not.toContain('odt');
		expect(PROJECT_WIDE_EXPORTS).not.toContain('rtf');
	});
});
