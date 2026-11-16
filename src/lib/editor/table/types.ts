// Local types for the table feature (FR-036–038).

/** A table's shape. `rows` includes the header row when there is one. */
export interface TableSize {
	cols: number;
	rows: number;
}

/** A viewport position (CSS px) — a popover anchor or a pointer location. */
export interface Point {
	x: number;
	y: number;
}

/** What the size picker (CMP-24) hands back when the writer confirms. */
export interface TableInsertRequest extends TableSize {
	headerRow: boolean;
}
