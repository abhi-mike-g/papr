// FR-036 / CMP-24: the sizing rules behind the table size picker — the range,
// how the grid grows, what the arrow keys do, and how a size is worded.
import { describe, expect, it } from 'vitest';
import {
	DEFAULT_CHOICE,
	INITIAL_GRID,
	clampSize,
	gridFor,
	sizeAnnouncement,
	sizeLabel,
	stepSize
} from './size-picker';

describe('table size picker logic (FR-036, CMP-24)', () => {
	it('opens on an 8 × 6 grid with 3 × 3 chosen', () => {
		expect(INITIAL_GRID).toEqual({ cols: 8, rows: 6 });
		expect(DEFAULT_CHOICE).toEqual({ cols: 3, rows: 3 });
	});

	it('clamps a size into 1–20 columns × 1–20 rows', () => {
		expect(clampSize({ cols: 0, rows: -4 })).toEqual({ cols: 1, rows: 1 });
		expect(clampSize({ cols: 21, rows: 99 })).toEqual({ cols: 20, rows: 20 });
		expect(clampSize({ cols: 5, rows: 2 })).toEqual({ cols: 5, rows: 2 });
	});

	it('keeps the starting grid while the choice sits inside it', () => {
		expect(gridFor({ cols: 3, rows: 3 })).toEqual({ cols: 8, rows: 6 });
		expect(gridFor({ cols: 7, rows: 5 })).toEqual({ cols: 8, rows: 6 });
	});

	it('grows the grid one past the choice once the choice reaches its edge', () => {
		expect(gridFor({ cols: 8, rows: 3 })).toEqual({ cols: 9, rows: 6 });
		expect(gridFor({ cols: 3, rows: 6 })).toEqual({ cols: 8, rows: 7 });
		expect(gridFor({ cols: 12, rows: 10 })).toEqual({ cols: 13, rows: 11 });
	});

	it('never grows the grid past 20 × 20', () => {
		expect(gridFor({ cols: 20, rows: 20 })).toEqual({ cols: 20, rows: 20 });
		expect(gridFor({ cols: 19, rows: 20 })).toEqual({ cols: 20, rows: 20 });
	});

	it('steps columns with left/right and rows with up/down', () => {
		const from = { cols: 3, rows: 3 };
		expect(stepSize(from, 'ArrowRight')).toEqual({ cols: 4, rows: 3 });
		expect(stepSize(from, 'ArrowLeft')).toEqual({ cols: 2, rows: 3 });
		expect(stepSize(from, 'ArrowDown')).toEqual({ cols: 3, rows: 4 });
		expect(stepSize(from, 'ArrowUp')).toEqual({ cols: 3, rows: 2 });
	});

	it('stops stepping at 1 × 1 and at 20 × 20', () => {
		expect(stepSize({ cols: 1, rows: 1 }, 'ArrowLeft')).toEqual({ cols: 1, rows: 1 });
		expect(stepSize({ cols: 1, rows: 1 }, 'ArrowUp')).toEqual({ cols: 1, rows: 1 });
		expect(stepSize({ cols: 20, rows: 20 }, 'ArrowRight')).toEqual({ cols: 20, rows: 20 });
		expect(stepSize({ cols: 20, rows: 20 }, 'ArrowDown')).toEqual({ cols: 20, rows: 20 });
	});

	it('ignores keys that do not size the table', () => {
		expect(stepSize({ cols: 3, rows: 3 }, 'Enter')).toBeNull();
		expect(stepSize({ cols: 3, rows: 3 }, 'a')).toBeNull();
	});

	it('labels a size as columns × rows', () => {
		expect(sizeLabel({ cols: 4, rows: 3 })).toBe('4 × 3');
	});

	it('words a size for assistive tech, singular for one', () => {
		expect(sizeAnnouncement({ cols: 4, rows: 3 })).toBe('4 columns by 3 rows');
		expect(sizeAnnouncement({ cols: 1, rows: 1 })).toBe('1 column by 1 row');
	});
});
