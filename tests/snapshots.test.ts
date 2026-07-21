import { expect, test, type Page } from '@playwright/test';

// Phase 7 snapshot flows (SCR-08): FR-080 take, FR-081 diff + timeline +
// compare preload, FR-082 revert with safety snapshot. Run with
// `env -u LD_LIBRARY_PATH bun run test:e2e tests/snapshots.test.ts`.

async function createBook(page: Page) {
	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-book').click();
	await expect(page).toHaveURL(/\/project\//);
	await expect(page.getByTestId('doc-editor')).toBeVisible();
}

async function typeAtEnd(page: Page, text: string) {
	await page.getByTestId('doc-editor').click();
	await page.keyboard.press('Control+End');
	await page.keyboard.type(text);
}

test('FR-080: take snapshot from toolbar and inspector (with optional label)', async ({ page }) => {
	await createBook(page);
	await typeAtEnd(page, 'alpha beta');

	// Toolbar quick snapshot — flushes the pending edit first.
	await page.getByTestId('take-snapshot').click();
	await expect(page.getByTestId('version-card')).toHaveCount(1);
	await expect(page.getByTestId('version-card')).toContainText('alpha beta');
	await expect(page.getByTestId('snapshots-empty')).toHaveCount(0);

	// Inspector snapshot with a label.
	await page.getByTestId('snapshot-label-input').fill('milestone');
	await page.getByTestId('snapshot-take').click();
	await expect(page.getByTestId('version-card')).toHaveCount(2);
	await expect(page.getByTestId('version-label')).toContainText('milestone');

	// Snapshots survive reload (persisted via snapshot-repo).
	await page.reload();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await expect(page.getByTestId('version-card')).toHaveCount(2);
});

test('FR-081: compare opens the diff preloaded; ▤/⇄ switcher toggles timeline', async ({
	page
}) => {
	await createBook(page);
	await typeAtEnd(page, 'alpha beta');
	await page.getByTestId('take-snapshot').click();
	await expect(page.getByTestId('version-card')).toHaveCount(1);
	await typeAtEnd(page, ' gamma');

	// Select the version in the inspector and compare → diff view preloaded.
	await page.getByTestId('version-card').click();
	await page.getByTestId('snapshot-compare').click();
	await expect(page.getByTestId('history-view')).toBeVisible();
	await expect(page.getByTestId('diff-view')).toBeVisible();
	await expect(page.locator('[data-kind="removed"]')).toContainText('alpha beta');
	await expect(page.locator('[data-kind="added"]')).toContainText('alpha beta gamma');

	// Switch to the timeline filmstrip (CMP-13).
	await page.getByTestId('segment-timeline').click();
	await expect(page.getByTestId('timeline-view')).toBeVisible();

	// Selecting a version + compare reopens the diff preloaded (FR-081 AC).
	await page.getByTestId('timeline-view').getByTestId('version-card').click();
	await page.getByTestId('timeline-compare').click();
	await expect(page.getByTestId('diff-view')).toBeVisible();
	await expect(page.locator('[data-kind="removed"]')).toContainText('alpha beta');

	// Close returns to the editor.
	await page.getByTestId('history-close').click();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
});

test('FR-082: revert restores the snapshot AND auto-creates a labeled safety snapshot', async ({
	page
}) => {
	await createBook(page);
	await typeAtEnd(page, 'alpha beta');
	await page.getByTestId('take-snapshot').click();
	await expect(page.getByTestId('version-card')).toHaveCount(1);
	await typeAtEnd(page, ' gamma');
	await expect(page.getByTestId('doc-editor')).toContainText('alpha beta gamma');

	// Compare shows the delta, then revert from history (with confirm).
	await page.getByTestId('version-card').click();
	await page.getByTestId('snapshot-compare').click();
	await expect(page.getByTestId('diff-view')).toBeVisible();
	await page.getByTestId('history-revert').click();
	await expect(page.getByTestId('confirm-dialog')).toBeVisible();
	await page.getByTestId('confirm-accept').click();

	// The editor reflects the revert immediately (FR-082).
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await expect(page.getByTestId('doc-editor')).toContainText('alpha beta');
	await expect(page.getByTestId('doc-editor')).not.toContainText('gamma');

	// A safety snapshot of the pre-revert state exists, labeled as such.
	await expect(page.getByTestId('version-card')).toHaveCount(2);
	await expect(page.getByTestId('version-label')).toContainText('Pre-revert safety');
	const safety = page.locator('[data-testid="version-card"]', {
		has: page.getByTestId('version-label')
	});
	await expect(safety).toContainText('alpha beta gamma');
});
