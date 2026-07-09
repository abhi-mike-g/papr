import { expect, test, type Page } from '@playwright/test';

// Phase 2 user-visible flows: FR-001 (create → editor → persist), FR-002
// (filter), FR-004 (rename / delete). Each test gets an isolated context, so
// IndexedDB starts empty.

async function createNote(page: Page) {
	await page.getByTestId('new-project').click();
	await expect(page.getByTestId('new-chooser')).toBeVisible();
	await page.getByTestId('chooser-note').click();
	await expect(page).toHaveURL(/\/project\//);
	await expect(page.getByTestId('doc-editor')).toBeVisible();
}

async function renameCard(page: Page, from: string, to: string) {
	const card = page.locator('[data-testid="project-card"]', { hasText: from });
	await card.getByTestId('card-menu').click();
	await page.getByTestId('menu-rename').click();
	const input = page.getByTestId('rename-input');
	await input.fill(to);
	await page.getByTestId('rename-save').click();
	await expect(page.locator('[data-testid="project-card"]', { hasText: to })).toBeVisible();
}

test('FR-001: create a note, type, reload — content persists', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByTestId('dashboard-empty')).toBeVisible();

	await createNote(page);

	const editor = page.getByTestId('doc-editor');
	await editor.click();
	await page.keyboard.type('Hello from papr e2e');

	// Live word count proves the editor is wired to the status bar (FR-033).
	await expect(page.getByTestId('word-count')).toContainText(/\d+ words/);

	// Let the ~500 ms debounce flush to document-repo (FR-031), then reload.
	await page.waitForTimeout(800);
	await page.reload();

	await expect(page.getByTestId('doc-editor')).toContainText('Hello from papr e2e');
});

test('FR-002 / FR-004: rename, search-filter and delete projects', async ({ page }) => {
	await page.goto('/');

	// Two notes, renamed to distinct titles (FR-004 rename).
	await createNote(page);
	await page.goto('/');
	await renameCard(page, 'Untitled note', 'Alpha');

	await createNote(page);
	await page.goto('/');
	await renameCard(page, 'Untitled note', 'Beta');

	await expect(page.locator('[data-testid="project-card"]')).toHaveCount(2);

	// Search narrows by title, case-insensitive (FR-002).
	await page.getByTestId('dashboard-search').fill('ALPH');
	await expect(page.locator('[data-testid="project-card"]', { hasText: 'Alpha' })).toHaveCount(1);
	await expect(page.locator('[data-testid="project-card"]', { hasText: 'Beta' })).toHaveCount(0);

	// Clearing the search restores both.
	await page.getByTestId('dashboard-search').fill('');
	await expect(page.locator('[data-testid="project-card"]')).toHaveCount(2);

	// Delete Beta with confirmation (FR-004 delete).
	const beta = page.locator('[data-testid="project-card"]', { hasText: 'Beta' });
	await beta.getByTestId('card-menu').click();
	await page.getByTestId('menu-delete').click();
	await expect(page.getByTestId('confirm-dialog')).toBeVisible();
	await page.getByTestId('confirm-accept').click();

	await expect(page.locator('[data-testid="project-card"]')).toHaveCount(1);
	await expect(page.locator('[data-testid="project-card"]', { hasText: 'Alpha' })).toHaveCount(1);
});

test('FR-003: opening a card routes to the editor and survives reload', async ({ page }) => {
	await page.goto('/');
	await createNote(page);
	const url = page.url();

	// Back to the dashboard, then open the card again (INT-09).
	await page.goto('/');
	await page.locator('[data-testid="project-card"]').first().click();
	await expect(page).toHaveURL(url);
	await expect(page.getByTestId('doc-editor')).toBeVisible();
});
