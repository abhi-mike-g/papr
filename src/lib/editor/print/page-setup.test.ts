// FR-035: page setup defaults, validation, persistence, and — the point of the
// whole model — that the Print Layout view and the PDF export route resolve
// IDENTICAL geometry, because both call `pageCss` on the same stored record.
import { beforeEach, describe, expect, it } from 'vitest';
import { createProject, getProject, updateProjectMetadata } from '$lib/persistence/project-repo';
import { db } from '$lib/persistence/db';
import {
	DEFAULT_PAGE_SETUP,
	MARGIN_MAX_MM,
	MARGIN_MIN_MM,
	clampMargin,
	pageCss,
	pageDimensions,
	readPageSetup,
	savePageSetup,
	type PageSetup
} from './page-setup';
import type { ProjectRecord } from '$lib/shared/types';

beforeEach(async () => {
	await db.projects.clear();
});

const LETTER_LANDSCAPE: PageSetup = {
	size: 'letter',
	orientation: 'landscape',
	margin: { top: 12, right: 15, bottom: 18, left: 25 }
};

function withMetadata(metadata: Record<string, unknown>): Pick<ProjectRecord, 'metadata'> {
	return { metadata };
}

describe('defaults and validation', () => {
	it('defaults to A4 portrait with 20 mm margins when nothing is stored', () => {
		expect(readPageSetup(withMetadata({}))).toEqual(DEFAULT_PAGE_SETUP);
		expect(readPageSetup(null)).toEqual(DEFAULT_PAGE_SETUP);
	});

	it('never hands back the shared default object (a caller may mutate it)', () => {
		const first = readPageSetup(withMetadata({}));
		first.margin.top = 45;
		expect(readPageSetup(withMetadata({})).margin.top).toBe(DEFAULT_PAGE_SETUP.margin.top);
		expect(DEFAULT_PAGE_SETUP.margin.top).toBe(20);
	});

	it('falls back field by field on a partial or malformed record', () => {
		const setup = readPageSetup(
			withMetadata({ pageSetup: { size: 'legal', orientation: 'sideways', margin: { top: 30 } } })
		);
		expect(setup.size).toBe('legal');
		expect(setup.orientation).toBe('portrait'); // unknown → default
		expect(setup.margin.top).toBe(30);
		expect(setup.margin.left).toBe(DEFAULT_PAGE_SETUP.margin.left);
	});

	it('clamps margins rather than erroring — an out-of-range page is unprintable', () => {
		expect(clampMargin(0)).toBe(MARGIN_MIN_MM);
		expect(clampMargin(999)).toBe(MARGIN_MAX_MM);
		expect(clampMargin(Number.NaN)).toBe(DEFAULT_PAGE_SETUP.margin.top);
		expect(readPageSetup(withMetadata({ pageSetup: { margin: { top: -5 } } })).margin.top).toBe(
			MARGIN_MIN_MM
		);
	});
});

describe('geometry', () => {
	it('gives portrait dimensions per size', () => {
		expect(pageDimensions(DEFAULT_PAGE_SETUP)).toEqual({ width: 210, height: 297 });
		expect(pageDimensions({ ...DEFAULT_PAGE_SETUP, size: 'legal' })).toEqual({
			width: 215.9,
			height: 355.6
		});
	});

	it('swaps width and height for landscape', () => {
		expect(pageDimensions({ ...DEFAULT_PAGE_SETUP, orientation: 'landscape' })).toEqual({
			width: 297,
			height: 210
		});
	});

	it('emits an @page rule with explicit size and per-edge margins', () => {
		expect(pageCss(DEFAULT_PAGE_SETUP)).toBe(
			'@page { size: 210mm 297mm; margin: 20mm 20mm 20mm 20mm; }'
		);
		expect(pageCss(LETTER_LANDSCAPE)).toBe(
			'@page { size: 279.4mm 215.9mm; margin: 12mm 15mm 18mm 25mm; }'
		);
	});
});

describe('persistence (FR-035)', () => {
	it('round-trips through the project record', async () => {
		const project = await createProject({ name: 'Book', type: 'book' });
		await savePageSetup(project, LETTER_LANDSCAPE);
		const stored = await getProject(project.id);
		expect(readPageSetup(stored)).toEqual(LETTER_LANDSCAPE);
	});

	it('preserves other project metadata (labels live there too)', async () => {
		const project = await createProject({
			name: 'Book',
			type: 'book',
			metadata: { labels: [{ id: 'l1', name: 'POV', color: '--marker' }] }
		});
		await savePageSetup(project, LETTER_LANDSCAPE);
		const stored = await getProject(project.id);
		expect(stored?.metadata['labels']).toHaveLength(1);
		expect(readPageSetup(stored)).toEqual(LETTER_LANDSCAPE);
	});

	it('keeps labels created AFTER the workspace mounted its project', async () => {
		// `project` is the stale copy a mounted workspace holds; the label was
		// created since. Saving the page setup used to write that stale metadata
		// back and erase the label.
		const project = await createProject({ name: 'Book', type: 'book' });
		const label = { id: 'l1', name: 'POV', color: 'marker' };
		await updateProjectMetadata(project.id, { labels: [label] });
		await savePageSetup(project, LETTER_LANDSCAPE);
		const stored = await getProject(project.id);
		expect(stored?.metadata['labels']).toEqual([label]);
		expect(readPageSetup(stored)).toEqual(LETTER_LANDSCAPE);
	});

	it('is per project — one book on Letter leaves another on the default', async () => {
		const a = await createProject({ name: 'A', type: 'book' });
		const b = await createProject({ name: 'B', type: 'book' });
		await savePageSetup(a, LETTER_LANDSCAPE);
		expect(readPageSetup(await getProject(a.id))).toEqual(LETTER_LANDSCAPE);
		expect(readPageSetup(await getProject(b.id))).toEqual(DEFAULT_PAGE_SETUP);
	});
});

describe('preview and export cannot diverge (FR-035 AC)', () => {
	it('resolves the same CSS for both consumers from one stored record', async () => {
		const project = await createProject({ name: 'Book', type: 'book' });
		await savePageSetup(project, LETTER_LANDSCAPE);
		const stored = await getProject(project.id);

		// The Print Layout view reads the project it was handed…
		const preview = pageCss(readPageSetup(stored));
		// …and the /print export route re-reads the same record.
		const exported = pageCss(readPageSetup(await getProject(project.id)));

		expect(preview).toBe(exported);
		expect(preview).toContain('279.4mm 215.9mm');
	});

	it('changing the size changes the geometry both would use', async () => {
		const project = await createProject({ name: 'Book', type: 'book' });
		const a4 = pageCss(readPageSetup(await getProject(project.id)));
		await savePageSetup(project, { ...DEFAULT_PAGE_SETUP, size: 'legal' });
		const legal = pageCss(readPageSetup(await getProject(project.id)));

		expect(a4).not.toBe(legal);
		expect(legal).toContain('215.9mm 355.6mm');
	});
});
