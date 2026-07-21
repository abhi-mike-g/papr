// Pure corkboard card-model helpers (FR-070): one card list in manuscript
// (depth-first tree) order shared by all three lenses, plus freeform geometry
// (default layout, stored-position lookup, canvas extents). No storage here —
// positions persist through document-repo in the owner.
import { buildTree, type BinderNode } from '$lib/binder/tree';
import type { DocumentRecord } from '$lib/shared/types';

/** All of a book's documents in manuscript (tree) order (FR-071). */
export function manuscriptOrder(docs: DocumentRecord[]): DocumentRecord[] {
	const ordered: DocumentRecord[] = [];
	const walk = (nodes: BinderNode[]) => {
		for (const node of nodes) {
			ordered.push(node.doc);
			walk(node.children);
		}
	};
	walk(buildTree(docs));
	return ordered;
}

/** Freeform card footprint — fixed so connector geometry stays simple. */
export const CARD_W = 176;
export const CARD_H = 120;

const COLS = 4;
const GAP = 28;
const MARGIN = 24;

export interface CardPosition {
	x: number;
	y: number;
}

/**
 * Deterministic default freeform position for the nth card — a lightly
 * staggered grid, used until the user drags the card (FR-072).
 */
export function defaultPosition(index: number): CardPosition {
	const col = index % COLS;
	const row = Math.floor(index / COLS);
	return { x: MARGIN + col * (CARD_W + GAP), y: MARGIN + row * (CARD_H + GAP) + col * 6 };
}

/** The card's stored freeform position, or the default for its manuscript index. */
export function positionOf(doc: DocumentRecord, index: number): CardPosition {
	const stored = doc.metadata?.corkboard;
	if (stored && typeof stored.x === 'number' && typeof stored.y === 'number') {
		return { x: stored.x, y: stored.y };
	}
	return defaultPosition(index);
}

/** Canvas extents so the freeform surface scrolls to fit every card. */
export function canvasSize(positions: CardPosition[]): { width: number; height: number } {
	let width = 0;
	let height = 0;
	for (const p of positions) {
		width = Math.max(width, p.x + CARD_W);
		height = Math.max(height, p.y + CARD_H);
	}
	return { width: width + MARGIN, height: height + MARGIN };
}
