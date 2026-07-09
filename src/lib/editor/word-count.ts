// Live status-bar metrics (FR-033). Pure so it is unit-testable; the editor
// component feeds it plain text and cursor coordinates.

/** Whitespace-delimited word count of the editor's plain text. */
export function countWords(text: string): number {
	const trimmed = text.trim();
	if (trimmed === '') return 0;
	return trimmed.split(/\s+/).length;
}

/** Mono status-bar label for a 1-based line/column cursor position. */
export function formatCursor(line: number, column: number): string {
	return `ln ${line}, col ${column}`;
}
