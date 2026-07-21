// Snapshot diffing (FR-081): a small pure line diff over the documents' plain
// text, extracted from ProseMirror JSON (or the raw source for typeset files).
// LCS over lines with prefix/suffix trimming — no diff library; document-sized
// inputs keep the DP table tiny, and a guard degrades huge inputs gracefully.
import type { DocumentContent } from '$lib/shared/types';

interface PmNode {
	type?: string;
	text?: string;
	attrs?: { code?: unknown; latex?: unknown };
	content?: PmNode[];
}

function isInline(node: PmNode): boolean {
	return typeof node.text === 'string' || node.type === 'hardBreak';
}

function inlineText(node: PmNode): string {
	if (typeof node.text === 'string') return node.text;
	if (node.type === 'hardBreak') return '\n';
	return (node.content ?? []).map(inlineText).join('');
}

function collect(node: PmNode, lines: string[]): void {
	const children = node.content ?? [];
	if (children.some(isInline)) {
		// A textblock (paragraph, heading, …) — one line per hard/real newline.
		lines.push(...children.map(inlineText).join('').split('\n'));
	} else if (children.length > 0) {
		for (const child of children) collect(child, lines);
	} else if (node.type === 'paragraph' || node.type === 'heading') {
		lines.push('');
	} else if (typeof node.attrs?.code === 'string') {
		// papr's code block is an atom carrying its source in attrs — real
		// lines, so code diffs (and TXT export) stay line-by-line.
		lines.push(...node.attrs.code.split('\n'));
	} else if (typeof node.attrs?.latex === 'string') {
		lines.push(node.attrs.latex);
	} else {
		// Content-less atoms (horizontal rule, image, embeds…) — a stable
		// placeholder so adding/removing them shows up in the diff.
		lines.push(`[${node.type ?? 'node'}]`);
	}
}

/** Plain-text projection of document content, one entry per line/block. */
export function contentToLines(content: DocumentContent): string[] {
	if (typeof content === 'string') return content.split('\n');
	const lines: string[] = [];
	for (const child of (content.content as PmNode[] | undefined) ?? []) collect(child, lines);
	return lines;
}

/** First non-empty line, shortened — the version card's textual thumbnail (CMP-15). */
export function snapshotExcerpt(content: DocumentContent, max = 80): string {
	const line = contentToLines(content).find((l) => l.trim() !== '') ?? '';
	if (line === '') return '(empty)';
	return line.length > max ? `${line.slice(0, max)}…` : line;
}

export interface DiffRow {
	/** Snapshot side; null = the line exists only in the current document. */
	left: string | null;
	/** Current side; null = the line was removed since the snapshot. */
	right: string | null;
	kind: 'same' | 'changed';
}

const same = (line: string): DiffRow => ({ left: line, right: line, kind: 'same' });

/** Pair a run of removed lines with a run of added lines into side-by-side rows. */
function pairRuns(removed: string[], added: string[], rows: DiffRow[]): void {
	for (let i = 0; i < Math.max(removed.length, added.length); i++) {
		rows.push({ left: removed[i] ?? null, right: added[i] ?? null, kind: 'changed' });
	}
	removed.length = 0;
	added.length = 0;
}

/** Beyond this DP size the middle is treated as one changed block (guard, not the norm). */
const LCS_CELL_LIMIT = 250_000;

function diffCore(a: string[], b: string[]): DiffRow[] {
	const rows: DiffRow[] = [];
	if (a.length === 0 && b.length === 0) return rows;
	if ((a.length + 1) * (b.length + 1) > LCS_CELL_LIMIT) {
		pairRuns([...a], [...b], rows);
		return rows;
	}
	// LCS lengths table, then backtrack into removed/added/same ops.
	const width = b.length + 1;
	const table = new Uint32Array((a.length + 1) * width);
	for (let i = a.length - 1; i >= 0; i--) {
		for (let j = b.length - 1; j >= 0; j--) {
			table[i * width + j] =
				a[i] === b[j]
					? table[(i + 1) * width + j + 1] + 1
					: Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
		}
	}
	const removed: string[] = [];
	const added: string[] = [];
	let i = 0;
	let j = 0;
	while (i < a.length && j < b.length) {
		if (a[i] === b[j]) {
			pairRuns(removed, added, rows);
			rows.push(same(a[i]));
			i++;
			j++;
		} else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
			removed.push(a[i++]);
		} else {
			added.push(b[j++]);
		}
	}
	removed.push(...a.slice(i));
	added.push(...b.slice(j));
	pairRuns(removed, added, rows);
	return rows;
}

/** Side-by-side line diff: `a` = snapshot lines, `b` = current lines. */
export function diffLines(a: string[], b: string[]): DiffRow[] {
	let start = 0;
	while (start < a.length && start < b.length && a[start] === b[start]) start++;
	let endA = a.length;
	let endB = b.length;
	while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
		endA--;
		endB--;
	}
	return [
		...a.slice(0, start).map(same),
		...diffCore(a.slice(start, endA), b.slice(start, endB)),
		...a.slice(endA).map(same)
	];
}
