import { expect, test, type Page } from '@playwright/test';

/**
 * Read a persisted setting straight from IndexedDB. The toggle applies the theme
 * synchronously but writes it asynchronously, so polling this before a reload
 * makes "persists across reload" deterministic rather than racing the commit.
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

test('shell boots: toolbar, status bar and durability indicator render', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByRole('heading', { name: 'papr' })).toBeVisible();
	// The indicator must reflect the ACTUAL persist() result (FR-111) — any
	// resolved state is fine, but it must never stay in 'checking'.
	const durability = page.getByTestId('durability');
	await expect(durability).toBeVisible();
	await expect(durability).not.toHaveAttribute('data-state', 'checking');
	await expect(durability).toContainText('saved locally');
});

test('theme toggles via data-theme and persists across reload (FR-121)', async ({ page }) => {
	await page.goto('/');
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

	await page.getByTestId('theme-toggle').click();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

	// Wait for the write to commit before reloading — otherwise the reload can
	// tear the page down mid-transaction and the choice is genuinely lost.
	await expect.poll(() => persistedSetting(page, 'theme')).toBe('dark');
	await page.reload();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

	// back to light for a clean slate
	await page.getByTestId('theme-toggle').click();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('workspace shell shows the four pane types on a deep link (NFR-05)', async ({ page }) => {
	// Deep link must be served by the SPA fallback (adapter-static, DR-001).
	await page.goto('/project/00000000-0000-0000-0000-000000000000');
	await expect(page.getByTestId('rail')).toBeVisible();
	await expect(page.getByTestId('side-pane')).toBeVisible();
	await expect(page.getByTestId('main-pane')).toBeVisible();
	await expect(page.getByTestId('inspector-pane')).toBeVisible();
	await expect(page.getByTestId('project-not-found')).toBeVisible();
	await expect(page.getByTestId('word-count')).toContainText('words');
});
