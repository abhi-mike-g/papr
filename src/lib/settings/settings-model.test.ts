// FR-120: the global settings search spans every section and matches labels,
// descriptions, and keywords.
import { describe, expect, it } from 'vitest';
import { searchSettings, SETTING_ENTRIES, SETTING_SECTIONS } from './settings-model';

describe('searchSettings (FR-120 global search)', () => {
	it('returns nothing for an empty query', () => {
		expect(searchSettings('')).toEqual([]);
		expect(searchSettings('   ')).toEqual([]);
	});

	it('finds settings across different sections', () => {
		expect(
			searchSettings('theme').some((e) => e.id === 'theme' && e.section === 'appearance')
		).toBe(true);
		expect(searchSettings('vim').some((e) => e.section === 'keybindings')).toBe(true);
		expect(searchSettings('cache').some((e) => e.id === 'latex-cache')).toBe(true);
		expect(searchSettings('cloud').some((e) => e.section === 'local-first')).toBe(true);
	});

	it('matches labels, descriptions and keywords case-insensitively', () => {
		expect(searchSettings('PAGE WIDTH').some((e) => e.id === 'measure')).toBe(true);
		expect(searchSettings('leading').some((e) => e.id === 'line-height')).toBe(true); // keyword
		expect(searchSettings('xetex').some((e) => e.id === 'latex-driver')).toBe(true); // keyword
	});

	it('every searchable entry points at a real section', () => {
		const sections = new Set(SETTING_SECTIONS.map((s) => s.id));
		for (const entry of SETTING_ENTRIES) expect(sections.has(entry.section)).toBe(true);
	});
});
