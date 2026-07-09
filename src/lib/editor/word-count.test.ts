import { describe, expect, it } from 'vitest';
import { countWords, formatCursor } from './word-count';

describe('word-count (FR-033)', () => {
	it('counts whitespace-delimited words', () => {
		expect(countWords('hello papr')).toBe(2);
		expect(countWords('one')).toBe(1);
		expect(countWords('a  b\nc\td')).toBe(4);
	});

	it('treats empty / whitespace-only text as zero', () => {
		expect(countWords('')).toBe(0);
		expect(countWords('   \n\t ')).toBe(0);
	});

	it('ignores leading/trailing whitespace', () => {
		expect(countWords('  hello papr  ')).toBe(2);
	});

	it('formats a 1-based cursor label in mono style', () => {
		expect(formatCursor(1, 1)).toBe('ln 1, col 1');
		expect(formatCursor(12, 4)).toBe('ln 12, col 4');
	});
});
