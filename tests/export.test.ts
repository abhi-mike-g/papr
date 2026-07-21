import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { tinyPdf } from './helpers/tiny-pdf';

// Phase 8 export flows: FR-100 Markdown download, FR-101/DR-007 paged-PDF
// smoke (selectable text layer + %PDF magic via headless print-to-pdf),
// FR-112 ZIP export → import → equivalent project (content + diagram embed
// thumbnail + research source render). Run with
// `env -u LD_LIBRARY_PATH bun run test:e2e tests/export.test.ts`.

test.beforeEach(async ({ page }) => {
	// Force fsa.ts's <a download>/<input> fallbacks — native pickers hang headless.
	await page.addInitScript(() => {
		delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
		delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
	});
});

async function createBook(page: Page) {
	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-book').click();
	await expect(page).toHaveURL(/\/project\//);
	await expect(page.getByTestId('doc-editor')).toBeVisible();
}

function rowByTitle(page: Page, title: string) {
	return page.locator('[data-testid="binder-row"]', {
		has: page.locator(`[data-testid="binder-title"]:text-is("${title}")`)
	});
}

test('FR-100: export a book chapter as Markdown — non-empty download with headings', async ({
	page
}) => {
	await createBook(page);
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('# The Deep');
	await page.keyboard.press('Enter');
	await page.keyboard.type('Body paragraph words.');

	const downloadEvent = page.waitForEvent('download');
	await page.getByTestId('export-menu').click();
	await page.getByTestId('export-markdown').click();
	const download = await downloadEvent;
	expect(download.suggestedFilename()).toMatch(/\.md$/);
	const markdown = await readFile((await download.path())!, 'utf-8');
	expect(markdown).toContain('# The Deep');
	expect(markdown).toContain('Body paragraph words.');
});

test('FR-101/DR-007: paged print view — text layer present, headless print yields %PDF', async ({
	page
}) => {
	await createBook(page);
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('# Print Me');
	await page.keyboard.press('Enter');
	await page.keyboard.type('Selectable print body text.');

	const popupEvent = page.waitForEvent('popup');
	await page.getByTestId('export-menu').click();
	await page.getByTestId('export-pdf').click();
	const popup = await popupEvent;

	await expect(popup.getByTestId('print-view')).toHaveAttribute('data-print-state', 'ready', {
		timeout: 20000
	});
	// paged.js produced real pages…
	expect(await popup.locator('.pagedjs_page').count()).toBeGreaterThanOrEqual(1);
	// …whose content is a genuine text layer (selectable text, not raster).
	await expect(popup.locator('.pagedjs_page')).toContainText('Selectable print body text.');

	// Chromium's print-to-pdf over the paged output is the smoke for the real
	// dialog flow: a genuine PDF materializes.
	const pdf = await popup.pdf();
	expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
});

test('FR-112: ZIP export → import restores an equivalent project (content + embed + research pdf)', async ({
	page
}) => {
	test.setTimeout(90_000);
	await createBook(page);

	// Content with a drawn diagram embed.
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('Round trip body text.');
	await page.keyboard.press('Enter');
	await page.keyboard.type('/diagram');
	await expect(page.getByTestId('slash-menu')).toBeVisible();
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('diagram-embed')).toBeVisible();
	await page.keyboard.press('Enter'); // open the draw-alongside dock
	await expect(page.getByTestId('excalidraw-canvas')).toBeVisible();
	await page.waitForFunction(() => {
		const el = document.querySelector('[data-testid="excalidraw-host"]');
		return !!(el as (Element & { __paprExcalidraw?: unknown }) | null)?.__paprExcalidraw;
	});
	await page.getByTestId('excalidraw-host').evaluate((el) => {
		const hook = (
			el as Element & {
				__paprExcalidraw?: {
					api: { updateScene(scene: unknown): void };
					convertToExcalidrawElements(skeleton: unknown[]): unknown[];
				};
			}
		).__paprExcalidraw!;
		hook.api.updateScene({
			elements: hook.convertToExcalidrawElements([
				{ type: 'rectangle', x: 40, y: 40, width: 160, height: 90 }
			])
		});
	});
	await expect(page.getByTestId('diagram-thumbnail').locator('img')).toBeVisible();
	await page.getByTestId('dock-close').click();

	// A research PDF.
	await page.getByTestId('binder-add-source').click();
	const chooser = page.waitForEvent('filechooser');
	await page.getByTestId('import-pdf').click();
	await (
		await chooser
	).setFiles({
		name: 'paper.pdf',
		mimeType: 'application/pdf',
		buffer: tinyPdf('zip trip')
	});
	await expect(page.getByTestId('pdf-viewer')).toBeVisible();

	// Export the backup.
	const downloadEvent = page.waitForEvent('download');
	await page.getByTestId('export-menu').click();
	await page.getByTestId('export-zip').click();
	const download = await downloadEvent;
	expect(download.suggestedFilename()).toMatch(/\.zip$/);
	const zipPath = (await download.path())!;
	const originalUrl = page.url();

	// Import on the dashboard → a NEW project opens.
	await page.goto('/');
	const importChooser = page.waitForEvent('filechooser');
	await page.getByTestId('import-project').click();
	await (await importChooser).setFiles(zipPath);
	await expect(page).toHaveURL(/\/project\//, { timeout: 20000 });
	expect(page.url()).not.toBe(originalUrl);

	// Equivalent: content, embed thumbnail, research source all restored.
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await expect(page.getByTestId('doc-editor')).toContainText('Round trip body text.');
	await expect(page.getByTestId('diagram-thumbnail').locator('img')).toBeVisible();
	await rowByTitle(page, 'paper.pdf').click();
	await expect(page.getByTestId('pdf-viewer')).toBeVisible();
	await expect(page.getByTestId('pdf-page').locator('canvas')).toBeVisible();
});
