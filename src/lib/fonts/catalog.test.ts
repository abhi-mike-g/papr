// FR-034/FR-121: the font catalog is the single source of truth — every entry
// must have a valid stack/license, bundled non-core fonts must have a loader
// (and core/system must NOT), and the resolvers behave.
import { describe, expect, it } from 'vitest';
import {
	CORE_FONT_IDS,
	DOC_DEFAULT_FONT_ID,
	FONT_CATALOG,
	FONT_CATEGORIES,
	UI_DEFAULT_FONT_ID,
	collectFontIds,
	fontById,
	isCoreFont,
	resolveFontStack
} from './catalog';
import { FONT_LOADERS } from './loaders';
import type { PmDocJson } from '$lib/shared/types';

describe('font catalog integrity (FR-034/FR-121)', () => {
	it('every entry has id/name/stack/weights/license and a known category', () => {
		const categories = new Set(FONT_CATEGORIES.map((c) => c.id));
		for (const f of FONT_CATALOG) {
			expect(f.id, 'id').toBeTruthy();
			expect(f.name, `${f.id} name`).toBeTruthy();
			expect(f.stack.length, `${f.id} stack`).toBeGreaterThan(3);
			expect(f.weights.length, `${f.id} weights`).toBeGreaterThan(0);
			expect(f.license, `${f.id} license`).toBeTruthy();
			expect(categories.has(f.category), `${f.id} category`).toBe(true);
		}
	});

	it('ids are unique', () => {
		const ids = FONT_CATALOG.map((f) => f.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	it('bundled fonts are OFL/Apache; system fonts are referenced only', () => {
		for (const f of FONT_CATALOG) {
			if (f.source === 'bundled') expect(['OFL-1.1', 'Apache-2.0']).toContain(f.license);
			else expect(f.license).toBe('system');
		}
	});

	it('every non-core bundled font has a lazy loader; core + system do NOT', () => {
		for (const f of FONT_CATALOG) {
			const shouldLoad = f.source === 'bundled' && !isCoreFont(f.id);
			if (shouldLoad) expect(FONT_LOADERS[f.id], `${f.id} needs a loader`).toBeTypeOf('function');
			else expect(FONT_LOADERS[f.id], `${f.id} must have no loader`).toBeUndefined();
		}
	});

	it('no orphan loaders — every loader id is a real bundled catalog font', () => {
		for (const id of Object.keys(FONT_LOADERS)) {
			expect(fontById(id), `loader ${id}`).toBeDefined();
			expect(fontById(id)!.source).toBe('bundled');
		}
	});

	it('core defaults exist in the catalog', () => {
		expect(fontById(DOC_DEFAULT_FONT_ID)).toBeDefined();
		expect(fontById(UI_DEFAULT_FONT_ID)).toBeDefined();
		for (const id of CORE_FONT_IDS) expect(fontById(id), id).toBeDefined();
	});

	it('resolveFontStack resolves ids to their exact registered family, null otherwise', () => {
		expect(resolveFontStack('inter')).toContain("'Inter Variable'");
		expect(resolveFontStack('lato')).toContain("'Lato'");
		expect(resolveFontStack('georgia')).toContain('Georgia');
		// Helvetica is proprietary → a system reference (never bundled), falling
		// back to the metric-compatible Arial where it isn't installed.
		expect(fontById('helvetica')).toMatchObject({ name: 'Helvetica', source: 'system' });
		expect(resolveFontStack('helvetica')).toMatch(/^Helvetica, .*Arial, sans-serif$/);
		expect(resolveFontStack('does-not-exist')).toBeNull();
		expect(resolveFontStack(null)).toBeNull();
	});

	it('collectFontIds gathers only textStyle fontFamily ids', () => {
		const doc: PmDocJson = {
			type: 'doc',
			content: [
				{
					type: 'paragraph',
					content: [
						{
							type: 'text',
							text: 'a',
							marks: [{ type: 'textStyle', attrs: { fontFamily: 'roboto' } }]
						},
						{ type: 'text', text: 'b', marks: [{ type: 'textStyle', attrs: { color: '#000' } }] },
						{
							type: 'text',
							text: 'c',
							marks: [{ type: 'textStyle', attrs: { fontFamily: 'lora' } }]
						}
					]
				}
			]
		};
		expect([...collectFontIds(doc)].sort()).toEqual(['lora', 'roboto']);
		expect(collectFontIds({ type: 'doc', content: [] }).size).toBe(0);
	});
});
