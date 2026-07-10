// FR-025 / INT-04: the status cycle order and wrap.
import { describe, expect, it } from 'vitest';
import { STATUS_META, STATUS_ORDER, nextStatus } from './status';
import type { DocStatus } from './types';

describe('status cycle (FR-025)', () => {
	it('cycles todo → drafting → needs-edit → complete and wraps', () => {
		expect(nextStatus('todo')).toBe('drafting');
		expect(nextStatus('drafting')).toBe('needs-edit');
		expect(nextStatus('needs-edit')).toBe('complete');
		expect(nextStatus('complete')).toBe('todo');
	});

	it('four applications return to the start for every status', () => {
		for (const start of STATUS_ORDER) {
			let s: DocStatus = start;
			for (let i = 0; i < 4; i++) s = nextStatus(s);
			expect(s).toBe(start);
		}
	});

	it('every status has a label and a canonical color token (never color alone)', () => {
		for (const status of STATUS_ORDER) {
			expect(STATUS_META[status].label.length).toBeGreaterThan(0);
			expect(STATUS_META[status].token).toMatch(/^var\(--status-/);
		}
	});
});
