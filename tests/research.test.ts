import { expect, test, type Page } from '@playwright/test';
import { tinyPdf } from './helpers/tiny-pdf';

// Phase 8 research flows (SCR-07): FR-090 import into the binder's Research
// folder, FR-091 docked viewer (editor does not move), FR-092 OPFS round-trip
// — a re-opened source renders without re-import. Run with
// `env -u LD_LIBRARY_PATH bun run test:e2e tests/research.test.ts`.

test.beforeEach(async ({ page }) => {
	// Native pickers would hang headless runs — force the input/download
	// fallbacks that fsa.ts ships for browsers without the FSA API.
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

async function importPdf(page: Page, name = 'paper.pdf') {
	await page.getByTestId('binder-add-source').click();
	await expect(page.getByTestId('import-source-dialog')).toBeVisible();
	const chooser = page.waitForEvent('filechooser');
	await page.getByTestId('import-pdf').click();
	await (
		await chooser
	).setFiles({
		name,
		mimeType: 'application/pdf',
		buffer: tinyPdf('Deep sea notes')
	});
}

test('FR-090/091: import a PDF → Research folder node; viewer docks, editor does not move', async ({
	page
}) => {
	await createBook(page);
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('chapter words stay put');

	await importPdf(page);

	// Binder: Research folder with the source nested inside (FR-090).
	await expect(rowByTitle(page, 'Research')).toBeVisible();
	await expect(rowByTitle(page, 'paper.pdf')).toBeVisible();

	// The viewer docks on the right (FR-091) — pdf.js renders page + thumbnail.
	await expect(page.getByTestId('research-viewer')).toBeVisible();
	await expect(page.getByTestId('pdf-viewer')).toBeVisible();
	await expect(page.getByTestId('pdf-thumb')).toHaveCount(1);
	await expect(page.getByTestId('pdf-page').locator('canvas')).toBeVisible();

	// THE EDITOR DOES NOT MOVE: still mounted, same content, still editable.
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await expect(page.getByTestId('doc-editor')).toContainText('chapter words stay put');

	// Close returns the pane to the inspector (INT-01).
	await page.getByTestId('viewer-close').click();
	await expect(page.getByTestId('research-viewer')).toHaveCount(0);
	await expect(page.getByTestId('inspector')).toBeVisible();
});

test('FR-092: a re-opened source renders from OPFS without re-import', async ({ page }) => {
	await createBook(page);
	await importPdf(page);
	await expect(page.getByTestId('pdf-viewer')).toBeVisible();

	await page.reload();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await expect(page.getByTestId('research-viewer')).toHaveCount(0);

	// Selecting the stored source docks the viewer again — no re-import.
	await rowByTitle(page, 'paper.pdf').click();
	await expect(page.getByTestId('pdf-viewer')).toBeVisible();
	await expect(page.getByTestId('pdf-page').locator('canvas')).toBeVisible();
});

test('FR-090: web source via pasted HTML → sanitized reader view in a sandboxed frame', async ({
	page
}) => {
	await createBook(page);
	await page.getByTestId('binder-add-source').click();
	await page.getByTestId('import-web').click();
	await page.getByTestId('import-web-url').fill('https://a.example/ocean');
	await page
		.getByTestId('import-web-html')
		.fill(
			'<title>Ocean Currents</title><body><script>evil()</script><p>Reader text about currents.</p></body>'
		);
	await page.getByTestId('import-web-add').click();

	// Node named from the page title; reader view docked, sandboxed.
	await expect(rowByTitle(page, 'Ocean Currents')).toBeVisible();
	await expect(page.getByTestId('web-viewer')).toBeVisible();
	const frame = page.frameLocator('[data-testid="web-viewer"] iframe');
	await expect(frame.locator('p')).toContainText('Reader text about currents.');
	await expect(page.locator('[data-testid="web-viewer"] iframe[sandbox=""]')).toHaveCount(1);
});
