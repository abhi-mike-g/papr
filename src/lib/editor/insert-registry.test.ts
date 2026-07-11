// FR-032 insert plumbing: one registry feeds the ribbon and the slash menu,
// and slash filtering matches on id/label/keywords, case-insensitively.
import { describe, expect, it } from 'vitest';
import { INSERT_BLOCKS, filterInserts } from './insert-registry';

describe('insert registry (FR-032)', () => {
	it('ships code, math and diagram entries, each with a working insert shape', () => {
		const ids = INSERT_BLOCKS.map((def) => def.id);
		expect(ids).toContain('code');
		expect(ids).toContain('math');
		expect(ids).toContain('diagram');
		for (const def of INSERT_BLOCKS) {
			expect(def.label.length).toBeGreaterThan(0);
			expect(def.description.length).toBeGreaterThan(0);
			expect(typeof def.insert).toBe('function');
		}
	});

	it('an empty query returns every registered block', () => {
		expect(filterInserts('')).toEqual(INSERT_BLOCKS);
		expect(filterInserts('   ')).toEqual(INSERT_BLOCKS);
	});

	it('filters by id and label, case-insensitively', () => {
		expect(filterInserts('code').map((d) => d.id)).toEqual(['code']);
		expect(filterInserts('MATH').map((d) => d.id)).toEqual(['math']);
		expect(filterInserts('Math bl').map((d) => d.id)).toEqual(['math']);
	});

	it('filters by keywords (equation → math, snippet → code, sketch → diagram)', () => {
		expect(filterInserts('equation').map((d) => d.id)).toEqual(['math']);
		expect(filterInserts('snippet').map((d) => d.id)).toEqual(['code']);
		expect(filterInserts('sketch').map((d) => d.id)).toEqual(['diagram']);
		expect(filterInserts('excalidraw').map((d) => d.id)).toEqual(['diagram']);
		// 'latex' is a math keyword — LaTeX math lives in rich text (DR-006).
		expect(filterInserts('latex').map((d) => d.id)).toContain('math');
	});

	it('returns nothing for a query no entry matches', () => {
		expect(filterInserts('zzz-no-such-block')).toEqual([]);
	});
});
