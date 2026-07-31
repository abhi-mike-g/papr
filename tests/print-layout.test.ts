import { expect, test, type Page } from '@playwright/test';

// FR-035 Print Layout: the continuous ⇄ paginated toggle, the read-only
// contract, page setup driving real geometry, the fonts-before-pagination
// ordering, and the NFR-01 laziness of paged.js. Run with
// `env -u LD_LIBRARY_PATH bun run test:e2e tests/print-layout.test.ts`.

/** Only paged.js ships this class name — the marker used by tests/nfr.test.ts. */
const PAGEDJS_MARKER = 'pagedjs_page';

async function createNote(page: Page) {
	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-note').click();
	await expect(page).toHaveURL(/\/project\//);
	await expect(page.getByTestId('doc-editor')).toBeVisible();
}

/** Overwrite the note's single document with `n` paragraphs, straight into IDB. */
async function injectParagraphs(page: Page, n: number): Promise<void> {
	await page.evaluate(
		(count) =>
			new Promise<void>((resolve, reject) => {
				const open = indexedDB.open('papr');
				open.onsuccess = () => {
					const tx = open.result.transaction('documents', 'readwrite');
					const store = tx.objectStore('documents');
					const all = store.getAll();
					all.onsuccess = () => {
						const doc = all.result[0];
						if (!doc) {
							reject(new Error('no document'));
							return;
						}
						doc.content = {
							type: 'doc',
							content: Array.from({ length: count }, (_, i) => ({
								type: 'paragraph',
								content: [
									{
										type: 'text',
										text: `Paragraph ${i + 1} — lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore.`
									}
								]
							}))
						};
						store.put(doc);
					};
					tx.oncomplete = () => resolve();
					tx.onerror = () => reject(tx.error ?? new Error('idb write failed'));
				};
				open.onerror = () => reject(open.error ?? new Error('idb open failed'));
			}),
		n
	);
}

async function toPrintLayout(page: Page) {
	await page.getByTestId('segment-print').click();
	await expect(page.getByTestId('print-layout')).toHaveAttribute('data-print-state', 'ready', {
		timeout: 30_000
	});
}

const pageCount = (page: Page) => page.locator('.pagedjs_page').count();

/** CSS millimetres → px at the fixed 96dpi the browser uses for absolute units. */
const mmToPx = (mm: number) => (mm * 96) / 25.4;

/** Page boxes carry a 1px border in the preview, none in the print route. */
function expectSheet(
	box: { width: number; height: number } | null,
	widthMm: number,
	heightMm: number
) {
	expect(box).not.toBeNull();
	expect(Math.abs(box!.width - mmToPx(widthMm))).toBeLessThan(4);
	expect(Math.abs(box!.height - mmToPx(heightMm))).toBeLessThan(4);
}

test('FR-035/INT-10: toggle to Print Layout → real pages, not editable; toggle back → editing intact', async ({
	page
}) => {
	await createNote(page);
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('# The Deep');
	await page.keyboard.press('Enter');
	await page.keyboard.type('Body paragraph words.');

	await toPrintLayout(page);

	// Discrete pages carrying the document, with the preview's page numbering.
	expect(await pageCount(page)).toBeGreaterThanOrEqual(1);
	await expect(page.getByTestId('print-pages')).toContainText('Body paragraph words.');
	await expect(page.getByTestId('print-page-count')).toContainText('page');
	await expect(page.getByTestId('print-readonly')).toContainText('Read-only');

	// Read-only: no editing surface at all, and the ribbon's formatting controls
	// are gone with the editor (they would be a lie here).
	const pages = page.getByTestId('print-pages');
	expect(await pages.locator('[contenteditable="true"]').count()).toBe(0);
	await expect(page.getByTestId('doc-editor')).toBeHidden();

	// Typing into the page area changes nothing.
	await pages.locator('.pagedjs_page').first().click();
	await page.keyboard.type('THIS MUST NOT APPEAR');
	await expect(pages).not.toContainText('THIS MUST NOT APPEAR');

	// Back to continuous: the editor is the same one, content untouched.
	await page.getByTestId('print-edit').click();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await expect(page.getByTestId('print-layout')).toHaveCount(0);
	await expect(page.getByTestId('doc-editor')).toContainText('The Deep');
	await expect(page.getByTestId('doc-editor')).toContainText('Body paragraph words.');
	await expect(page.getByTestId('doc-editor')).not.toContainText('THIS MUST NOT APPEAR');

	// …and editing still works.
	await page.getByTestId('doc-editor').click();
	await page.keyboard.press('ControlOrMeta+End');
	await page.keyboard.type(' Still editable.');
	await expect(page.getByTestId('doc-editor')).toContainText('Still editable.');
});

test('FR-035: the layout choice persists per project', async ({ page }) => {
	await createNote(page);
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('Persisted layout.');
	await toPrintLayout(page);

	await page.reload();
	await expect(page.getByTestId('print-layout')).toHaveAttribute('data-print-state', 'ready', {
		timeout: 30_000
	});
	expect(await pageCount(page)).toBeGreaterThanOrEqual(1);
});

test('FR-035: page setup drives the preview — a taller page fits more, and the export route agrees', async ({
	page
}) => {
	test.setTimeout(120_000);
	await createNote(page);
	// Long enough to span several A4 pages, so a size change is unambiguous.
	await injectParagraphs(page, 120);
	await page.reload();
	await expect(page.getByTestId('doc-editor')).toContainText('Paragraph 1 ');

	await toPrintLayout(page);
	const a4Pages = await pageCount(page);
	const a4Box = await page.locator('.pagedjs_page').first().boundingBox();
	expect(a4Pages).toBeGreaterThan(1);

	// Legal is 355.6mm tall vs A4's 297mm — same width, more lines per page.
	await page.getByTestId('page-setup').click();
	await page.getByTestId('page-size').selectOption('legal');
	await page.keyboard.press('Escape');
	await expect(page.getByTestId('print-layout')).toHaveAttribute('data-print-state', 'ready', {
		timeout: 30_000
	});
	const legalPages = await pageCount(page);
	const legalBox = await page.locator('.pagedjs_page').first().boundingBox();

	// Real geometry, not a coincidence: each sheet measures its configured size.
	expect(legalPages).toBeLessThan(a4Pages);
	expectSheet(a4Box, 210, 297);
	expectSheet(legalBox, 215.9, 355.6);

	// The PDF export route reads the SAME stored page setup — its sheets match
	// the preview's, which is the geometry the browser prints.
	const popupEvent = page.waitForEvent('popup');
	await page.getByTestId('print-edit').click();
	await page.getByTestId('export-menu').click();
	await page.getByTestId('export-pdf').click();
	const popup = await popupEvent;
	await expect(popup.getByTestId('print-view')).toHaveAttribute('data-print-state', 'ready', {
		timeout: 30_000
	});
	expectSheet(await popup.locator('.pagedjs_page').first().boundingBox(), 215.9, 355.6);
	// …and a genuine PDF still comes out the other end (FR-101 regression).
	const pdf = await popup.pdf({ preferCSSPageSize: true });
	expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
});

test('FR-035/FR-034: pagination begins only after the document fonts are ready', async ({
	page
}) => {
	await createNote(page);
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('Metrics decide where the breaks fall.');

	// A NON-CORE font: its file is fetched on demand, so paginating too early
	// would measure the fallback face and break in the wrong places.
	await page.keyboard.press('ControlOrMeta+a');
	await page.getByTestId('font-picker').click();
	await page.getByTestId('font-search').fill('playfair');
	await page.getByTestId('font-option-playfair-display').click();
	await expect(
		page.locator('[data-testid="doc-editor"] [data-font="playfair-display"]')
	).toBeVisible();

	// Record the phase transitions as they happen — the ordering is the assertion.
	await page.evaluate(() => {
		(window as unknown as { __phases: string[] }).__phases = [];
		new MutationObserver((records) => {
			for (const record of records) {
				const el = record.target as Element;
				if (el.getAttribute('data-testid') === 'print-layout') {
					(window as unknown as { __phases: string[] }).__phases.push(
						el.getAttribute('data-print-state') ?? ''
					);
				}
			}
		}).observe(document.body, {
			subtree: true,
			attributes: true,
			attributeFilter: ['data-print-state']
		});
	});

	await toPrintLayout(page);

	const phases = await page.evaluate(() => (window as unknown as { __phases: string[] }).__phases);
	const fonts = phases.indexOf('fonts');
	const paginating = phases.indexOf('paginating');
	const ready = phases.indexOf('ready');
	expect(fonts, `phases: ${phases.join(' → ')}`).toBeGreaterThanOrEqual(0);
	expect(paginating).toBeGreaterThan(fonts);
	expect(ready).toBeGreaterThan(paginating);

	// …and the font set really had settled when pagination started, rather than
	// the phase merely being labelled in the right order.
	await expect(page.getByTestId('print-layout')).toHaveAttribute('data-fonts-status', 'loaded');
	const usedFace = await page.evaluate(() => document.fonts.check("400 1em 'Playfair Display'"));
	expect(usedFace).toBe(true);
});

test('NFR-01: paged.js loads only when Print Layout is entered', async ({ page }) => {
	const scripts: { url: string; body: string }[] = [];
	const pending: Promise<void>[] = [];
	page.on('response', (response) => {
		const url = response.url();
		if (!/\.js(\?|$)/.test(url)) return;
		pending.push(
			response.text().then(
				(body) => void scripts.push({ url, body }),
				() => undefined
			)
		);
	});
	const loadedPagedjs = async () => {
		await Promise.all(pending);
		return scripts.some(({ body }) => body.includes(PAGEDJS_MARKER));
	};

	// Dashboard: nothing.
	await page.goto('/');
	await expect(page.getByTestId('dashboard-search')).toBeVisible();
	await page.waitForLoadState('networkidle');
	expect(await loadedPagedjs(), 'paged.js loaded on the dashboard').toBe(false);

	// Continuous view: still nothing — the toggle is present but unpressed.
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-note').click();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('Lazy until asked.');
	await expect(page.getByTestId('layout-toggle')).toBeVisible();
	await page.waitForLoadState('networkidle');
	expect(await loadedPagedjs(), 'paged.js loaded in continuous view').toBe(false);

	// Positive control: entering Print Layout pulls it in.
	await toPrintLayout(page);
	expect(await loadedPagedjs(), 'paged.js did NOT load for Print Layout').toBe(true);
});

test('FR-035: the toggle is offered in note and book, and in neither typeset nor diagram', async ({
	page
}) => {
	await createNote(page);
	await expect(page.getByTestId('layout-toggle')).toBeVisible();

	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-book').click();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await expect(page.getByTestId('layout-toggle')).toBeVisible();

	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-diagram').click();
	await expect(page.getByTestId('excalidraw-canvas')).toBeVisible();
	await expect(page.getByTestId('layout-toggle')).toHaveCount(0);

	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-typst').click();
	await expect(page).toHaveURL(/\/project\//);
	await expect(page.getByTestId('export-menu')).toBeVisible();
	await expect(page.getByTestId('layout-toggle')).toHaveCount(0);
});
