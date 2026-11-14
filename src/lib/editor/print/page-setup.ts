// Page setup (FR-035): size, orientation and margins for a project, and the
// ONE function that turns them into `@page` CSS. Both consumers — the Print
// Layout view and the `/print` PDF export route — call `pageCss()`, so what the
// writer previews and what the browser prints cannot drift apart.
//
// Stored on `projects.metadata.pageSetup` (§5): page size belongs to the
// artifact, not the app, and project metadata already travels with a .zip
// backup (FR-112) and a duplicate (FR-004) for free.
import { updateProjectMetadata } from '$lib/persistence/project-repo';
import type { ProjectRecord } from '$lib/shared/types';

export type PageSizeId = 'a4' | 'letter' | 'legal';
export type PageOrientation = 'portrait' | 'landscape';

export interface PageMargin {
	top: number;
	right: number;
	bottom: number;
	left: number;
}

export interface PageSetup {
	size: PageSizeId;
	orientation: PageOrientation;
	/** Millimetres — the unit both `@page` and the popover speak. */
	margin: PageMargin;
}

/** Portrait dimensions in mm; `pageDimensions` applies orientation. */
export const PAGE_SIZES: { id: PageSizeId; label: string; width: number; height: number }[] = [
	{ id: 'a4', label: 'A4', width: 210, height: 297 },
	{ id: 'letter', label: 'Letter', width: 215.9, height: 279.4 },
	{ id: 'legal', label: 'Legal', width: 215.9, height: 355.6 }
];

export const PAGE_ORIENTATIONS: { id: PageOrientation; label: string }[] = [
	{ id: 'portrait', label: 'Portrait' },
	{ id: 'landscape', label: 'Landscape' }
];

export const DEFAULT_PAGE_SETUP: PageSetup = {
	size: 'a4',
	orientation: 'portrait',
	margin: { top: 20, right: 20, bottom: 20, left: 20 }
};

/** A margin outside this range makes a page unprintable — clamp, never error. */
export const MARGIN_MIN_MM = 5;
export const MARGIN_MAX_MM = 50;

export const MARGIN_EDGES = ['top', 'right', 'bottom', 'left'] as const;

export function clampMargin(value: number): number {
	if (!Number.isFinite(value)) return DEFAULT_PAGE_SETUP.margin.top;
	return Math.min(Math.max(Math.round(value), MARGIN_MIN_MM), MARGIN_MAX_MM);
}

/** Sheet size in mm with orientation applied. */
export function pageDimensions(setup: PageSetup): { width: number; height: number } {
	const size = PAGE_SIZES.find((entry) => entry.id === setup.size) ?? PAGE_SIZES[0]!;
	return setup.orientation === 'landscape'
		? { width: size.height, height: size.width }
		: { width: size.width, height: size.height };
}

/**
 * The `@page` rule paged.js paginates against — the single source of geometry
 * for preview AND export. Explicit dimensions rather than the `A4` keyword, so
 * orientation is a swap rather than a second mechanism paged.js must agree with.
 */
export function pageCss(setup: PageSetup): string {
	const { width, height } = pageDimensions(setup);
	const { top, right, bottom, left } = setup.margin;
	return `@page { size: ${width}mm ${height}mm; margin: ${top}mm ${right}mm ${bottom}mm ${left}mm; }`;
}

function isSize(value: unknown): value is PageSizeId {
	return PAGE_SIZES.some((entry) => entry.id === value);
}

function isOrientation(value: unknown): value is PageOrientation {
	return value === 'portrait' || value === 'landscape';
}

/**
 * Read a project's page setup, defaulting and clamping field by field —
 * metadata is `unknown` by contract and may predate this feature or come from
 * an imported backup, so a partial or malformed record still yields a usable
 * setup rather than a broken preview.
 */
export function readPageSetup(
	project: Pick<ProjectRecord, 'metadata'> | null | undefined
): PageSetup {
	const stored = project?.metadata?.['pageSetup'];
	if (!stored || typeof stored !== 'object')
		return { ...DEFAULT_PAGE_SETUP, margin: { ...DEFAULT_PAGE_SETUP.margin } };
	const record = stored as { size?: unknown; orientation?: unknown; margin?: unknown };
	const margin = (record.margin ?? {}) as Record<string, unknown>;
	return {
		size: isSize(record.size) ? record.size : DEFAULT_PAGE_SETUP.size,
		orientation: isOrientation(record.orientation)
			? record.orientation
			: DEFAULT_PAGE_SETUP.orientation,
		margin: {
			top: clampMargin(Number(margin['top'] ?? DEFAULT_PAGE_SETUP.margin.top)),
			right: clampMargin(Number(margin['right'] ?? DEFAULT_PAGE_SETUP.margin.right)),
			bottom: clampMargin(Number(margin['bottom'] ?? DEFAULT_PAGE_SETUP.margin.bottom)),
			left: clampMargin(Number(margin['left'] ?? DEFAULT_PAGE_SETUP.margin.left))
		}
	};
}

/**
 * Merge a page setup into the project's STORED metadata (FR-035) — never the
 * caller's copy of it, which may predate labels created since the workspace
 * mounted. Returns the merged metadata.
 */
export async function savePageSetup(
	project: Pick<ProjectRecord, 'id'>,
	setup: PageSetup
): Promise<Record<string, unknown>> {
	return updateProjectMetadata(project.id, { pageSetup: setup });
}
