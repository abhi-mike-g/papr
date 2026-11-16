// Sizing rules for the table size picker (FR-036, CMP-24). Pure and view-free
// so the range, the grid growth and the keyboard steps are unit-testable
// without mounting the popover.
import type { TableSize } from './types';

export const MAX_COLS = 20;
export const MAX_ROWS = 20;

/** The grid the picker opens on; it grows from here toward the maximum. */
export const INITIAL_GRID: TableSize = { cols: 8, rows: 6 };

/** Chosen on open, so `⊞` then Enter still gives the old fixed 3 × 3. */
export const DEFAULT_CHOICE: TableSize = { cols: 3, rows: 3 };

/** Settings key: whether a new table starts with a header row (default on). */
export const SETTING_TABLE_HEADER_ROW = 'editor.tableHeaderRow';

const clamp = (value: number, max: number) => Math.min(max, Math.max(1, value));

export function clampSize(size: TableSize): TableSize {
	return { cols: clamp(size.cols, MAX_COLS), rows: clamp(size.rows, MAX_ROWS) };
}

/**
 * The grid to draw for a choice: the starting grid, or one row/column past the
 * choice once it reaches the edge — so there is always somewhere to grow into
 * until the maximum.
 */
export function gridFor(choice: TableSize): TableSize {
	return {
		cols: Math.min(MAX_COLS, Math.max(INITIAL_GRID.cols, choice.cols + 1)),
		rows: Math.min(MAX_ROWS, Math.max(INITIAL_GRID.rows, choice.rows + 1))
	};
}

const STEPS: Record<string, TableSize> = {
	ArrowRight: { cols: 1, rows: 0 },
	ArrowLeft: { cols: -1, rows: 0 },
	ArrowDown: { cols: 0, rows: 1 },
	ArrowUp: { cols: 0, rows: -1 }
};

/** The choice after an arrow key, or null for a key that does not size it. */
export function stepSize(choice: TableSize, key: string): TableSize | null {
	const step = STEPS[key];
	if (!step) return null;
	return clampSize({ cols: choice.cols + step.cols, rows: choice.rows + step.rows });
}

/** The visible mono label — columns × rows. */
export function sizeLabel(size: TableSize): string {
	return `${size.cols} × ${size.rows}`;
}

/** The same size in words, for a control's accessible name. */
export function sizeAnnouncement(size: TableSize): string {
	const cols = `${size.cols} ${size.cols === 1 ? 'column' : 'columns'}`;
	const rows = `${size.rows} ${size.rows === 1 ? 'row' : 'rows'}`;
	return `${cols} by ${rows}`;
}
