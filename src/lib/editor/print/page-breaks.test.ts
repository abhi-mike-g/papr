// Page-break geometry (FR-035, DR-012): the arithmetic behind the editable
// Print Layout's break overlay. Pure — no DOM, no editor.
import { describe, expect, it } from 'vitest';
import {
	CSS_DPI,
	MAX_PAGE_BREAKS,
	MM_PER_INCH,
	mmToPx,
	pageBreakOffsets,
	pageCountFor,
	pageHeightPx,
	pageWidthPx,
	usablePageHeightPx
} from './page-breaks';
import { DEFAULT_PAGE_SETUP, type PageSetup } from './page-setup';

const setup = (patch: Partial<PageSetup> = {}): PageSetup => ({
	...DEFAULT_PAGE_SETUP,
	...patch,
	margin: { ...DEFAULT_PAGE_SETUP.margin, ...patch.margin }
});

describe('mm → px', () => {
	it('converts at the fixed 96dpi CSS resolves absolute units at', () => {
		expect(mmToPx(MM_PER_INCH)).toBeCloseTo(CSS_DPI, 10);
		expect(mmToPx(0)).toBe(0);
	});

	// The e2e asserts sheet sizes in px through this same conversion; if it
	// drifted from CSS's, the geometry assertions would silently pass on wrong
	// numbers.
	it('agrees with CSS on A4 — 210mm is 793.7px', () => {
		expect(mmToPx(210)).toBeCloseTo(793.7, 1);
	});
});

describe('sheet dimensions from page setup', () => {
	it('reads A4 portrait from the setup', () => {
		expect(pageWidthPx(setup())).toBeCloseTo(mmToPx(210), 5);
		expect(pageHeightPx(setup())).toBeCloseTo(mmToPx(297), 5);
	});

	it('swaps the axes in landscape', () => {
		const landscape = setup({ orientation: 'landscape' });
		expect(pageWidthPx(landscape)).toBeCloseTo(mmToPx(297), 5);
		expect(pageHeightPx(landscape)).toBeCloseTo(mmToPx(210), 5);
	});

	it('tracks the page size — legal is taller than A4', () => {
		expect(pageHeightPx(setup({ size: 'legal' }))).toBeGreaterThan(pageHeightPx(setup()));
	});
});

describe('usable page height', () => {
	it('is the sheet less its top and bottom margins', () => {
		expect(usablePageHeightPx(setup())).toBeCloseTo(mmToPx(297 - 20 - 20), 5);
	});

	it('shrinks as margins grow — the same page holds less text', () => {
		const wide = usablePageHeightPx(setup({ margin: { ...DEFAULT_PAGE_SETUP.margin, top: 50 } }));
		expect(wide).toBeLessThan(usablePageHeightPx(setup()));
		expect(wide).toBeCloseTo(mmToPx(297 - 50 - 20), 5);
	});

	// The shallowest page the setup model permits (A4 landscape, 50mm top and
	// bottom) must still leave a usable block — otherwise the break loop below
	// has no terminating interval.
	it('stays positive at the extreme the margin clamp allows', () => {
		const extreme = setup({
			orientation: 'landscape',
			margin: { top: 50, right: 50, bottom: 50, left: 50 }
		});
		expect(usablePageHeightPx(extreme)).toBeGreaterThan(0);
	});
});

describe('break offsets', () => {
	it('places a rule at every multiple of the usable height', () => {
		expect(pageBreakOffsets(2500, 1000)).toEqual([1000, 2000]);
	});

	it('reports no break when the content fits on one page', () => {
		expect(pageBreakOffsets(400, 1000)).toEqual([]);
		expect(pageCountFor(400, 1000)).toBe(1);
	});

	// A rule drawn at the very bottom of a full page marks a break that does not
	// happen — there is no page two.
	it('reports no break when the content is exactly one page tall', () => {
		expect(pageBreakOffsets(1000, 1000)).toEqual([]);
		expect(pageCountFor(1000, 1000)).toBe(1);
	});

	it('breaks once the content passes the page by any amount', () => {
		expect(pageBreakOffsets(1001, 1000)).toEqual([1000]);
		expect(pageCountFor(1001, 1000)).toBe(2);
	});

	it('counts pages as breaks plus one', () => {
		expect(pageCountFor(2500, 1000)).toBe(3);
		expect(pageCountFor(9999, 1000)).toBe(10);
	});

	it('yields nothing for an empty or unmeasured column', () => {
		expect(pageBreakOffsets(0, 1000)).toEqual([]);
		expect(pageCountFor(0, 1000)).toBe(1);
	});

	// Guards, not theatre: a zero/negative interval would loop forever, and a
	// ResizeObserver can hand us a NaN mid-teardown.
	it('refuses a non-positive interval rather than looping forever', () => {
		expect(pageBreakOffsets(5000, 0)).toEqual([]);
		expect(pageBreakOffsets(5000, -10)).toEqual([]);
	});

	it('refuses non-finite measurements', () => {
		expect(pageBreakOffsets(Number.NaN, 1000)).toEqual([]);
		expect(pageBreakOffsets(5000, Number.NaN)).toEqual([]);
		expect(pageBreakOffsets(Number.POSITIVE_INFINITY, 1000)).toEqual([]);
	});

	it('caps a pathological column instead of emitting millions of nodes', () => {
		const offsets = pageBreakOffsets(1e9, 1);
		expect(offsets).toHaveLength(MAX_PAGE_BREAKS);
	});
});

describe('real page setups', () => {
	// The number that matters to a writer: an A4 page of 16px/1.75 text holds
	// roughly 36 lines, so a 100-line document should be around three pages.
	it('divides a realistic column into a plausible page count', () => {
		const lineHeight = 16 * 1.75;
		const usable = usablePageHeightPx(setup());
		expect(pageCountFor(lineHeight * 100, usable)).toBe(3);
	});

	it('fits more on a legal page than an A4 one, same content', () => {
		const content = 5000;
		const a4 = pageCountFor(content, usablePageHeightPx(setup()));
		const legal = pageCountFor(content, usablePageHeightPx(setup({ size: 'legal' })));
		expect(legal).toBeLessThan(a4);
	});
});
