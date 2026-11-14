import { expect, test, type Page } from '@playwright/test';

// Phase 9 settings (SCR-09): FR-120 nav + global search + preview-on-change,
// FR-121 theme + typography persist and apply live, FR-122 vim toggle persists.
// Run with `env -u LD_LIBRARY_PATH bun run test:e2e tests/settings.test.ts`.

async function openSettings(page: Page) {
	await page.goto('/');
	await page.getByTestId('dashboard-settings').click();
	await expect(page).toHaveURL(/\/settings/);
	await expect(page.getByTestId('settings-screen')).toBeVisible();
}

/**
 * Read a persisted setting straight from IndexedDB. Settings save via an async
 * write; polling this before a reload makes "persists across reload" assertions
 * deterministic rather than racing the commit.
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

test('FR-121: theme choice applies live and persists across reload', async ({ page }) => {
	await openSettings(page);
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
	await page.getByTestId('theme-dark').click();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

	await expect.poll(() => persistedSetting(page, 'theme')).toBe('dark');
	await page.reload();
	await expect(page.getByTestId('settings-screen')).toBeVisible();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('FR-120/121: the live preview appears only after a change; typography persists', async ({
	page
}) => {
	await openSettings(page);
	// No preview until something changes (FR-120).
	await expect(page.getByTestId('settings-preview')).toHaveCount(0);

	const before = await page.evaluate(() =>
		getComputedStyle(document.documentElement).getPropertyValue('--editor-fs')
	);
	const range = page.getByTestId('range-font-size');
	await range.focus();
	for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');

	await expect(page.getByTestId('settings-preview')).toBeVisible();
	const after = await page.evaluate(() =>
		getComputedStyle(document.documentElement).getPropertyValue('--editor-fs')
	);
	expect(after).not.toBe(before);

	// Persisted: wait for the write to commit, then reload and confirm the token.
	await expect.poll(() => persistedSetting(page, 'editor.fontSize')).not.toBe(null);
	await page.reload();
	await expect(page.getByTestId('settings-screen')).toBeVisible();
	await expect
		.poll(() =>
			page.evaluate(() =>
				getComputedStyle(document.documentElement).getPropertyValue('--editor-fs')
			)
		)
		.toBe(after);
});

test('FR-120: global search finds a setting in another section and jumps to it', async ({
	page
}) => {
	await openSettings(page);
	// Start on Appearance; search for a Keybindings setting.
	await page.getByTestId('settings-search').fill('vim');
	await expect(page.getByTestId('search-results')).toBeVisible();
	await page.getByTestId('search-result-vim').click();
	// Navigated into the keybindings section, vim control present.
	await expect(page.getByTestId('nav-keybindings')).toHaveAttribute('aria-current', 'page');
	await expect(page.getByTestId('vim-toggle')).toBeVisible();
});

test('FR-122: vim mode toggles and persists across reload', async ({ page }) => {
	await openSettings(page);
	await page.getByTestId('nav-keybindings').click();
	const toggle = page.getByTestId('vim-toggle');
	await expect(toggle).toHaveAttribute('aria-checked', 'false');
	await toggle.click();
	await expect(toggle).toHaveAttribute('aria-checked', 'true');

	await expect.poll(() => persistedSetting(page, 'vim')).toBe(true);
	await page.reload();
	await expect(page.getByTestId('settings-screen')).toBeVisible();
	await page.getByTestId('nav-keybindings').click();
	await expect(page.getByTestId('vim-toggle')).toHaveAttribute('aria-checked', 'true');
});

test('FR-122: the LaTeX cache clear + engine controls are reachable', async ({ page }) => {
	await openSettings(page);
	await page.getByTestId('nav-storage').click();
	await expect(page.getByTestId('cache-size')).toBeVisible();
	await expect(page.getByTestId('durability-state')).toBeVisible();
	await page.getByTestId('nav-typesetting').click();
	await expect(page.getByTestId('driver-xetex')).toBeVisible();
	await expect(page.getByTestId('endpoint-input')).toBeVisible();
});

// Svelte never restores an earlier page's <title> on client navigation, so
// every route sets its own — the tab used to keep saying "Settings — papr"
// after going back to the projects.
test('each route names its own tab — the Settings title does not stick', async ({ page }) => {
	await openSettings(page);
	await expect(page).toHaveTitle('Settings — papr');

	await page.getByTestId('settings-back').click();
	await expect(page.getByTestId('new-project')).toBeVisible();
	await expect(page).toHaveTitle('papr');

	// A project tab is named for the project it shows.
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-note').click();
	await expect(page).toHaveURL(/\/project\//);
	await expect(page).toHaveTitle('Untitled note — papr');
});
