import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

// Post-MVP font selection: FR-034 per-selection DOCUMENT font, FR-121 UI font.
// Plus the NFR-01 lazy-load gate (no non-core fonts on the dashboard) and the
// no-CDN / offline-fallback guarantees. Run:
// env -u LD_LIBRARY_PATH bun run test:e2e tests/fonts.test.ts

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
	});
});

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

async function createNote(page: Page) {
	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-note').click();
	await expect(page).toHaveURL(/\/project\//);
	await expect(page.getByTestId('doc-editor')).toBeVisible();
}

async function swReady(page: Page) {
	await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 });
}

async function applyDocFont(page: Page, id: string, search: string) {
	await page.getByTestId('doc-editor').click();
	await page.keyboard.press('ControlOrMeta+a');
	await page.getByTestId('font-picker').click();
	await page.getByTestId('font-search').fill(search);
	await page.getByTestId(`font-option-${id}`).click();
}

test('FR-034: a document font applied to a selection persists + renders on reload', async ({
	page
}) => {
	await createNote(page);
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('fancy words');
	await applyDocFont(page, 'roboto', 'roboto');

	const marked = page.locator('[data-testid="doc-editor"] [data-font="roboto"]');
	await expect(marked).toBeVisible();
	expect(await marked.getAttribute('style')).toContain('Roboto Variable');

	await page.waitForTimeout(700); // debounced save
	await page.reload();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	const reloaded = page.locator('[data-testid="doc-editor"] [data-font="roboto"]');
	await expect(reloaded).toHaveCount(1);
	expect(await reloaded.getAttribute('style')).toContain('Roboto Variable');
});

test('FR-121: UI font applies live and persists across reload; mono untouched', async ({
	page
}) => {
	await page.goto('/settings');
	await page.getByTestId('setting-ui-font').getByTestId('font-picker').click();
	await page.getByTestId('font-search').fill('merri');
	await page.getByTestId('font-option-merriweather').click();

	const uiFont = () =>
		page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--font-ui'));
	const monoFont = () =>
		page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--font-mono'));
	await expect.poll(uiFont).toContain('Merriweather');
	// mono is independent — never overridden by the UI font.
	expect(await monoFont()).not.toContain('Merriweather');

	await expect.poll(() => persistedSetting(page, 'ui.font')).toBe('merriweather');
	await page.reload();
	await expect(page.getByTestId('settings-screen')).toBeVisible();
	await expect.poll(uiFont).toContain('Merriweather');
});

test('FR-034: exported HTML carries the resolved stack, self-contained (no font CDN)', async ({
	page
}) => {
	await createNote(page);
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('styled paragraph');
	await applyDocFont(page, 'lora', 'lora');
	await page.waitForTimeout(700);

	const downloadEvent = page.waitForEvent('download');
	await page.getByTestId('export-menu').click();
	await page.getByTestId('export-html').click();
	const html = await readFile((await (await downloadEvent).path())!, 'utf-8');

	expect(html).toContain('Lora Variable');
	for (const cdn of ['fonts.googleapis', 'fonts.gstatic', '@import', 'stylesheet']) {
		expect(html, `must not reference ${cdn}`).not.toContain(cdn);
	}
});

test('NFR-01: the dashboard loads no non-core font files; applying one loads it', async ({
	page
}) => {
	const CORE = ['comfortaa', 'inter', 'lora', 'jetbrains-mono'];
	const fonts: string[] = [];
	page.on('request', (r) => {
		if (r.resourceType() === 'font' || /\.woff2?(\?|$)/.test(r.url())) fonts.push(r.url());
	});

	await page.goto('/');
	await expect(page.getByTestId('dashboard-search')).toBeVisible();
	await page.waitForLoadState('networkidle');

	const nonCore = fonts.filter((u) => !CORE.some((c) => u.includes(c)));
	expect(nonCore, `non-core fonts on the dashboard: ${nonCore.join(', ')}`).toEqual([]);

	// Positive control: applying a non-core font fetches its file.
	fonts.length = 0;
	await createNote(page);
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('x');
	await applyDocFont(page, 'roboto', 'roboto');
	await expect.poll(() => fonts.some((u) => u.includes('roboto'))).toBe(true);
});

test('FR-130: applying an uncached font while OFFLINE falls back without error', async ({
	page,
	context
}) => {
	await createNote(page);
	await swReady(page);
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('offline styled');

	// Cut the network first, THEN apply a font never loaded before. Its woff2 is
	// uncached and can't be fetched — the mark still applies (id stored), the app
	// does not crash, and the text renders in the category-stack fallback.
	await context.setOffline(true);
	await applyDocFont(page, 'archivo-black', 'archivo');
	await expect(page.getByTestId('doc-editor')).toContainText('offline styled');
	await expect(page.locator('[data-testid="doc-editor"] [data-font="archivo-black"]')).toHaveCount(
		1
	);
	await context.setOffline(false);
});
