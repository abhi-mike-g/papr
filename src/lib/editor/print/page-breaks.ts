// Measured page-break geometry for the editable Print Layout (FR-035, DR-012).
//
// Print Layout is one live ProseMirror editor styled as a page column, so the
// page boundaries are drawn OVER a continuous column rather than chunked into
// real page boxes. This module owns that arithmetic and nothing else: given the
// project's page setup and the measured height of the rendered content, where
// do the break rules go?
//
// APPROXIMATE BY DECISION (DR-012). A uniform usable height models neither
// widow/orphan control nor unbreakable blocks (a table, a code block, a diagram
// that cannot straddle a break), so these offsets can drift from the exported
// PDF — further with every page. That is the accepted trade for an editable
// surface, and the UI says so; `Preview export` remains the exact answer.
//
// Pure and view-free: no DOM reads happen here, they are passed in.
import { pageDimensions, type PageSetup } from './page-setup';

/** CSS resolves absolute units at a fixed 96dpi, so `mm` is exact, not a guess. */
export const CSS_DPI = 96;
export const MM_PER_INCH = 25.4;

/**
 * A pathological content height (or a page so small it rounds to nothing) must
 * not spin out millions of DOM nodes. Past this the column simply stops being
 * annotated — a document this long is served better by `Preview export` anyway.
 */
export const MAX_PAGE_BREAKS = 2000;

export function mmToPx(mm: number): number {
	return (mm * CSS_DPI) / MM_PER_INCH;
}

/** The sheet's width in px — the page column's outer width. */
export function pageWidthPx(setup: PageSetup): number {
	return mmToPx(pageDimensions(setup).width);
}

/** The sheet's height in px — the column's minimum height, so an empty document still looks like a page. */
export function pageHeightPx(setup: PageSetup): number {
	return mmToPx(pageDimensions(setup).height);
}

/**
 * The height of the text block on one page: the sheet less its top and bottom
 * margins. This is the interval breaks fall on.
 */
export function usablePageHeightPx(setup: PageSetup): number {
	const { height } = pageDimensions(setup);
	return mmToPx(height - setup.margin.top - setup.margin.bottom);
}

/**
 * Offsets, in px from the top of the text block, where a page break falls.
 * Empty when the content fits on one page — including the exactly-one-page case,
 * where a rule drawn at the very end would mark a break that does not happen.
 */
export function pageBreakOffsets(contentHeightPx: number, usableHeightPx: number): number[] {
	if (!Number.isFinite(contentHeightPx) || !Number.isFinite(usableHeightPx)) return [];
	if (contentHeightPx <= 0 || usableHeightPx <= 0) return [];
	const offsets: number[] = [];
	for (let page = 1; page * usableHeightPx < contentHeightPx; page++) {
		if (offsets.length >= MAX_PAGE_BREAKS) break;
		offsets.push(page * usableHeightPx);
	}
	return offsets;
}

/** How many pages the content spans. Always at least one — an empty document is a page. */
export function pageCountFor(contentHeightPx: number, usableHeightPx: number): number {
	return pageBreakOffsets(contentHeightPx, usableHeightPx).length + 1;
}
