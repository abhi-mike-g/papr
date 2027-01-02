import { expect, test, type Page } from '@playwright/test';

// FR-035 Print Layout (DR-012): the EDITABLE page layout, the measured break
// overlay, the separate read-only export preview, and the type-scale parity
// that the first implementation got wrong. Run with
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

/**
 * The stored documents' content, straight from IndexedDB. Autosave is debounced
 * (~500 ms, FR-031) and the layout switch no longer flushes — it has nothing to
 * re-read — so poll this before navigating rather than racing the commit. It
 * also makes the assertion the real one: the edit reached the repository.
 */
function persistedContent(page: Page): Promise<string> {
	return page.evaluate(
		() =>
			new Promise<string>((resolve) => {
				const req = indexedDB.open('papr');
				req.onsuccess = () => {
					try {
						const store = req.result.transaction('documents', 'readonly').objectStore('documents');
						const all = store.getAll();
						all.onsuccess = () => resolve(JSON.stringify(all.result.map((d) => d.content)));
						all.onerror = () => resolve('');
					} catch {
						resolve('');
					}
				};
				req.onerror = () => resolve('');
			})
	);
}

/**
 * A persisted setting, straight from IndexedDB. The settings UI updates before
 * its async write commits, and a full navigation aborts a write still in flight
 * (seen as a flaky 16px-vs-21px failure under load) — poll this before leaving.
 */
function persistedSetting(page: Page, key: string): Promise<unknown> {
	return page.evaluate(
		(k) =>
			new Promise((resolve) => {
				const req = indexedDB.open('papr');
				req.onsuccess = () => {
					try {
						const store = req.result.transaction('settings', 'readonly').objectStore('settings');
						const get = store.get(k);
						get.onsuccess = () => resolve(get.result ? get.result.value : null);
						get.onerror = () => resolve(null);
					} catch {
						resolve(null);
					}
				};
				req.onerror = () => resolve(null);
			}),
		key
	);
}

/** Switch layout. Nothing to await but the styling — the editor never remounts. */
async function toPrintLayout(page: Page) {
	await page.getByTestId('segment-print').click();
	await expect(page.getByTestId('editor-scroll')).toHaveAttribute('data-layout', 'print');
}

async function openExactPreview(page: Page) {
	await page.getByTestId('preview-export').click();
	await expect(page.getByTestId('exact-preview')).toHaveAttribute('data-preview-state', 'ready', {
		timeout: 30_000
	});
}

/** Computed type of the first body paragraph under `root`. */
function bodyType(page: Page, root: string) {
	return page.evaluate((selector) => {
		const el = document.querySelector(`${selector} p`);
		if (!el) throw new Error(`no paragraph under ${selector}`);
		const style = getComputedStyle(el);
		return {
			fontSize: style.fontSize,
			lineHeight: style.lineHeight,
			fontFamily: style.fontFamily
		};
	}, root);
}

const breakCount = (page: Page) =>
	page.getByTestId('page-breaks').getAttribute('data-break-count').then(Number);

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

// ——— DR-012: Print Layout is a layout you write in ———

test('FR-035/INT-10: Print Layout is editable — type on the page, and it persists', async ({
	page
}) => {
	await createNote(page);
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('# The Deep');
	await page.keyboard.press('Enter');
	await page.keyboard.type('Written in continuous.');

	await toPrintLayout(page);

	// The page column is a real sheet, and it is the SAME editor — still visible,
	// still contenteditable, with its ribbon.
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await expect(page.getByTestId('doc-editor')).toHaveAttribute('contenteditable', 'true');
	await expect(page.getByTestId('editor-ribbon')).toBeVisible();
	const column = page.locator('.editor-page');
	expect(Math.abs((await column.boundingBox())!.width - mmToPx(210))).toBeLessThan(4);

	// The defect, inverted: typing on the page WORKS.
	await page.getByTestId('doc-editor').click();
	await page.keyboard.press('ControlOrMeta+End');
	await page.keyboard.type(' Written on the page.');
	await expect(page.getByTestId('doc-editor')).toContainText('Written on the page.');

	// Formatting works here too — the ribbon is not decoration.
	await page.keyboard.press('ControlOrMeta+a');
	await page.getByTestId('editor-ribbon').getByLabel('Bold').click();
	await expect(page.locator('[data-testid="doc-editor"] strong').first()).toBeVisible();

	// The old read-only affordances are gone, not merely hidden.
	await expect(page.getByTestId('print-readonly')).toHaveCount(0);
	await expect(page.getByTestId('print-edit')).toHaveCount(0);

	// FR-031: it autosaves like any other edit — through the repository, on the
	// ordinary debounce — and survives a reload.
	await expect.poll(() => persistedContent(page)).toContain('Written on the page.');
	await page.reload();
	await expect(page.getByTestId('doc-editor')).toContainText('Written on the page.', {
		timeout: 15_000
	});
	// …and the layout choice came back with it (per-project persistence).
	await expect(page.getByTestId('editor-scroll')).toHaveAttribute('data-layout', 'print');

	// Still editable after the reload, still on the page.
	await page.getByTestId('doc-editor').click();
	await page.keyboard.press('ControlOrMeta+End');
	await page.keyboard.type(' And again.');
	await expect(page.getByTestId('doc-editor')).toContainText('And again.');
});

test('FR-033: word count and cursor keep updating while writing on the page', async ({ page }) => {
	await createNote(page);
	await toPrintLayout(page);
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('one two three four five');
	await expect(page.getByTestId('word-count')).toContainText('5 words');
	await expect(page.getByTestId('cursor-pos')).not.toContainText('ln –');
});

// ——— DEFECT 1: one type scale, three surfaces ———

test('FR-035: body type is identical in Continuous and Print Layout', async ({ page }) => {
	await createNote(page);
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('Body paragraph for measuring.');

	const continuous = await bodyType(page, '[data-testid="doc-editor"]');
	await toPrintLayout(page);
	const print = await bodyType(page, '[data-testid="doc-editor"]');

	expect(print).toEqual(continuous);

	// Not merely equal by luck: both resolve from the token the FR-121 setting
	// writes. The original bug was paged content inheriting the 14px app chrome.
	const editorFs = await page.evaluate(() =>
		getComputedStyle(document.documentElement).getPropertyValue('--editor-fs').trim()
	);
	expect(print.fontSize).toBe(editorFs);
	const chromeFs = await page.evaluate(() => getComputedStyle(document.body).fontSize);
	expect(print.fontSize).not.toBe(chromeFs);
});

test('FR-035: the exact export preview renders at the same type scale as the editor', async ({
	page
}) => {
	await createNote(page);
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('Body paragraph for measuring.');

	const editor = await bodyType(page, '[data-testid="doc-editor"]');
	await openExactPreview(page);
	const paged = await bodyType(page, '.pagedjs_page');

	// This is the regression that shipped: paged output fell through to the app
	// chrome (14px, UI face) instead of the document type.
	expect(paged.fontSize).toBe(editor.fontSize);
	expect(paged.lineHeight).toBe(editor.lineHeight);
	expect(paged.fontFamily).toBe(editor.fontFamily);
});

test('FR-035/FR-121: the typography setting moves every surface together', async ({ page }) => {
	await createNote(page);
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('Body paragraph for measuring.');

	const before = (await bodyType(page, '[data-testid="doc-editor"]')).fontSize;
	// Leaving the page is a full navigation; let the edit commit first.
	await expect.poll(() => persistedContent(page)).toContain('Body paragraph for measuring.');

	// Raise the editor font size through the real settings surface (FR-121).
	await page.goto('/settings');
	await page.getByTestId('range-font-size').fill('21');
	await expect(page.getByTestId('val-font-size')).toContainText('21');
	await expect.poll(() => persistedSetting(page, 'editor.fontSize')).toBe(21);
	await page.goBack();
	await expect(page.getByTestId('doc-editor')).toBeVisible();

	const continuous = await bodyType(page, '[data-testid="doc-editor"]');
	expect(continuous.fontSize).toBe('21px');
	expect(continuous.fontSize).not.toBe(before);

	// Print Layout follows, because it IS this editor…
	await toPrintLayout(page);
	expect((await bodyType(page, '[data-testid="doc-editor"]')).fontSize).toBe('21px');

	// …and so does the paged pipeline, which is the part that used to ignore it
	// completely and paginate at a fixed 14px.
	await openExactPreview(page);
	expect((await bodyType(page, '.pagedjs_page')).fontSize).toBe('21px');
});

// ——— Page setup drives the column AND the break interval ———

test('FR-035: page setup changes both the column width and the break interval', async ({
	page
}) => {
	test.setTimeout(120_000);
	await createNote(page);
	await injectParagraphs(page, 120);
	await page.reload();
	await expect(page.getByTestId('doc-editor')).toContainText('Paragraph 1 ');

	await toPrintLayout(page);
	await expect(page.getByTestId('page-breaks')).toBeVisible();
	const a4Breaks = await breakCount(page);
	const a4Width = (await page.locator('.editor-page').boundingBox())!.width;
	expect(a4Breaks).toBeGreaterThan(1);
	expect(Math.abs(a4Width - mmToPx(210))).toBeLessThan(4);

	// Legal: wider AND taller than A4, so the column widens and the same text
	// needs fewer pages.
	await page.getByTestId('page-setup').click();
	await page.getByTestId('page-size').selectOption('legal');
	await page.keyboard.press('Escape');

	await expect
		.poll(async () => (await page.locator('.editor-page').boundingBox())!.width)
		.toBeGreaterThan(a4Width);
	expect(
		Math.abs((await page.locator('.editor-page').boundingBox())!.width - mmToPx(215.9))
	).toBeLessThan(4);
	await expect.poll(() => breakCount(page)).toBeLessThan(a4Breaks);

	// A bigger top/bottom margin shrinks the usable block, so breaks come sooner.
	const legalBreaks = await breakCount(page);
	await page.getByTestId('page-setup').click();
	await page.getByTestId('margin-top').fill('50');
	await page.getByTestId('margin-top').blur();
	await page.getByTestId('margin-bottom').fill('50');
	await page.getByTestId('margin-bottom').blur();
	await page.keyboard.press('Escape');
	await expect.poll(() => breakCount(page)).toBeGreaterThan(legalBreaks);
});

test('FR-035: the break overlay says it is approximate and never blocks a click', async ({
	page
}) => {
	await createNote(page);
	await injectParagraphs(page, 80);
	await page.reload();
	await toPrintLayout(page);
	await expect(page.getByTestId('page-breaks')).toBeVisible();

	// DR-012: the UI must not imply export fidelity.
	await expect(page.getByTestId('page-breaks-note')).toContainText('Approximate');
	await expect(page.getByTestId('page-breaks-note')).toContainText('Preview export');
	await expect(page.getByTestId('page-breaks-note')).toContainText('PDF');

	// A click near a break rule must reach the text and place a caret, not land
	// on the overlay — the failure mode an editable page layout cannot have.
	const rule = page.locator('[data-testid="page-breaks"] .mark').first();
	// The first rule sits a full page down, below the fold — scroll it into the
	// viewport or the click lands nowhere.
	await rule.scrollIntoViewIfNeeded();
	const box = (await rule.boundingBox())!;
	await page.mouse.click(box.x + box.width / 2, box.y + 4);
	await expect(page.getByTestId('doc-editor')).toBeFocused();
});

test('FR-035: the two page surfaces are told apart by fidelity, without hovering', async ({
	page
}) => {
	await createNote(page);
	await injectParagraphs(page, 120);
	await page.reload();
	await expect(page.getByTestId('doc-editor')).toContainText('Paragraph 1 ');

	// Before either is opened, the TOOLBAR already separates them: the segment
	// you write on is marked approximate in its own label, not only on hover.
	await expect(page.getByTestId('segment-print')).toContainText('≈');
	await expect(page.getByTestId('segment-continuous')).not.toContainText('≈');
	expect((await page.getByTestId('segment-print').getAttribute('title'))!.toLowerCase()).toContain(
		'approximate'
	);
	expect((await page.getByTestId('preview-export').getAttribute('title'))!.toLowerCase()).toContain(
		'exact'
	);

	await toPrintLayout(page);
	const caption = page.getByTestId('page-breaks-note');
	await expect(caption).toBeInViewport();

	// The AC that a non-sticky caption fails: scroll deep into the document —
	// where a writer actually reads a page number — and BOTH labels still hold.
	await page.getByTestId('editor-scroll').evaluate((el) => el.scrollTo(0, el.scrollHeight));
	await expect(caption).toBeInViewport();
	await expect(caption).toContainText('Approximate');

	// …and the mark itself carries the qualifier, so a page number is never a
	// bare authoritative claim.
	const visibleMark = page.locator('[data-testid="page-breaks"] .num').last();
	await expect(visibleMark).toContainText('≈ Page');

	// The exact surface claims precisely what the page column disclaims.
	await openExactPreview(page);
	const badge = page.getByTestId('preview-readonly');
	await expect(badge).toContainText('Exact');
	await expect(badge).toContainText('read-only');
	await expect(badge).toContainText('PDF');
	await expect(badge).not.toContainText('≈');
	// No approximate-break furniture leaks into the exact view.
	await expect(page.getByTestId('page-breaks-note')).toBeHidden();
	await expect(page.getByTestId('page-breaks')).toBeHidden();
});

// ——— INT-11: the exact preview keeps the paged.js work ———

test('INT-11: Preview export renders real paged.js pages, read-only, and closes back', async ({
	page
}) => {
	await createNote(page);
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('Body paragraph words.');
	await toPrintLayout(page);

	await openExactPreview(page);
	expect(await pageCount(page)).toBeGreaterThanOrEqual(1);
	await expect(page.getByTestId('preview-pages')).toContainText('Body paragraph words.');
	await expect(page.getByTestId('preview-page-count')).toContainText('page');
	await expect(page.getByTestId('preview-readonly')).toContainText('read-only');

	// Read-only for real: no editing surface inside the pages, and the live
	// editor is hidden behind rather than typed into.
	const pages = page.getByTestId('preview-pages');
	expect(await pages.locator('[contenteditable="true"]').count()).toBe(0);
	await expect(page.getByTestId('doc-editor')).toBeHidden();
	await pages.locator('.pagedjs_page').first().click();
	await page.keyboard.type('THIS MUST NOT APPEAR');
	await expect(pages).not.toContainText('THIS MUST NOT APPEAR');

	// Closing returns to writing, in the layout we came from — the preview is a
	// look, not a mode, so it never touches the persisted layout choice.
	await page.getByTestId('preview-close').click();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await expect(page.getByTestId('exact-preview')).toHaveCount(0);
	await expect(page.getByTestId('editor-scroll')).toHaveAttribute('data-layout', 'print');
	await expect(page.getByTestId('doc-editor')).not.toContainText('THIS MUST NOT APPEAR');

	// Esc is the other way out (INT-11).
	await openExactPreview(page);
	await page.keyboard.press('Escape');
	await expect(page.getByTestId('exact-preview')).toHaveCount(0);
});

test('INT-11: the preview is reachable from Continuous too, and agrees with the export route', async ({
	page
}) => {
	test.setTimeout(120_000);
	await createNote(page);
	await injectParagraphs(page, 60);
	await page.reload();
	await expect(page.getByTestId('doc-editor')).toContainText('Paragraph 1 ');

	// Page setup applies regardless of which layout you are writing in.
	await page.getByTestId('page-setup').click();
	await page.getByTestId('page-size').selectOption('legal');
	await page.keyboard.press('Escape');

	await openExactPreview(page);
	expectSheet(await page.locator('.pagedjs_page').first().boundingBox(), 215.9, 355.6);

	// The PDF export route reads the SAME stored page setup and the same
	// pipeline — its sheets match the preview's, which is what the browser prints.
	const popupEvent = page.waitForEvent('popup');
	await page.getByTestId('preview-close').click();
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
				if (el.getAttribute('data-testid') === 'exact-preview') {
					(window as unknown as { __phases: string[] }).__phases.push(
						el.getAttribute('data-preview-state') ?? ''
					);
				}
			}
		}).observe(document.body, {
			subtree: true,
			attributes: true,
			attributeFilter: ['data-preview-state']
		});
	});

	await openExactPreview(page);

	const phases = await page.evaluate(() => (window as unknown as { __phases: string[] }).__phases);
	const fonts = phases.indexOf('fonts');
	const paginating = phases.indexOf('paginating');
	const ready = phases.indexOf('ready');
	expect(fonts, `phases: ${phases.join(' → ')}`).toBeGreaterThanOrEqual(0);
	expect(paginating).toBeGreaterThan(fonts);
	expect(ready).toBeGreaterThan(paginating);

	// …and the font set really had settled when pagination started, rather than
	// the phase merely being labelled in the right order.
	await expect(page.getByTestId('exact-preview')).toHaveAttribute('data-fonts-status', 'loaded');
	const usedFace = await page.evaluate(() => document.fonts.check("400 1em 'Playfair Display'"));
	expect(usedFace).toBe(true);
});

// ——— Scoping, laziness, zen ———

test('NFR-01: paged.js loads only for the export preview — never to write on a page', async ({
	page
}) => {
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

	// Continuous view: still nothing.
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-note').click();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('Lazy until asked.');
	await expect(page.getByTestId('layout-toggle')).toBeVisible();
	await page.waitForLoadState('networkidle');
	expect(await loadedPagedjs(), 'paged.js loaded in continuous view').toBe(false);

	// Print Layout: STILL nothing — the whole point of DR-012 is that writing on
	// a page costs no pagination engine.
	await toPrintLayout(page);
	await page.waitForLoadState('networkidle');
	expect(await loadedPagedjs(), 'paged.js loaded merely to show the page layout').toBe(false);

	// Positive control: the export preview pulls it in.
	await openExactPreview(page);
	expect(await loadedPagedjs(), 'paged.js did NOT load for the export preview').toBe(true);
});

test('INT-03/INT-10: zen keeps the page but drops the break furniture', async ({ page }) => {
	await createNote(page);
	await injectParagraphs(page, 80);
	await page.reload();
	await toPrintLayout(page);
	await expect(page.getByTestId('page-breaks')).toBeVisible();

	const width = (await page.locator('.editor-page').boundingBox())!.width;
	await page.getByTestId('zen-toggle').click();
	await expect(page.getByTestId('zen-exit')).toBeVisible();

	// Furniture gone, page kept — no reflow shock mid-thought.
	await expect(page.getByTestId('page-breaks')).toHaveCount(0);
	await expect(page.getByTestId('page-breaks-note')).toHaveCount(0);
	expect((await page.locator('.editor-page').boundingBox())!.width).toBeCloseTo(width, 0);

	// …and it is still the editor: zen on a page is still writing.
	await page.getByTestId('doc-editor').click();
	await page.keyboard.press('ControlOrMeta+End');
	await page.keyboard.type(' Zen on a page.');
	await expect(page.getByTestId('doc-editor')).toContainText('Zen on a page.');

	await page.keyboard.press('Escape');
	await expect(page.getByTestId('page-breaks')).toBeVisible();
	await expect(page.getByTestId('editor-scroll')).toHaveAttribute('data-layout', 'print');
});

test('FR-035: layout toggle and export preview are offered in note and book only', async ({
	page
}) => {
	await createNote(page);
	await expect(page.getByTestId('layout-toggle')).toBeVisible();
	await expect(page.getByTestId('preview-export')).toBeVisible();

	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-book').click();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await expect(page.getByTestId('layout-toggle')).toBeVisible();
	await expect(page.getByTestId('preview-export')).toBeVisible();

	// …and a book writes on the page too, into the ACTIVE document.
	await page.getByTestId('segment-print').click();
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('Chapter one, on the page.');
	await expect(page.getByTestId('doc-editor')).toContainText('Chapter one, on the page.');

	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-diagram').click();
	await expect(page.getByTestId('excalidraw-canvas')).toBeVisible();
	await expect(page.getByTestId('layout-toggle')).toHaveCount(0);
	await expect(page.getByTestId('preview-export')).toHaveCount(0);

	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-typst').click();
	await expect(page).toHaveURL(/\/project\//);
	await expect(page.getByTestId('export-menu')).toBeVisible();
	await expect(page.getByTestId('layout-toggle')).toHaveCount(0);
	await expect(page.getByTestId('preview-export')).toHaveCount(0);
});
