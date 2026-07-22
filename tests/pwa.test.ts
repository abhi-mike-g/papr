import { expect, test, type Page } from '@playwright/test';

// Phase 9 PWA + local-first (FR-130, FR-113): installable (manifest + one
// unified service worker that also carries the /papr-tex/ resolver), app shell
// precached, offline-identical — the app boots and local data is available
// with the network disabled; no cloud/account UI anywhere.
// Run: env -u LD_LIBRARY_PATH bun run test:e2e tests/pwa.test.ts

async function swReady(page: Page) {
	// The SW controls the page only after install (precache) + activate +
	// clients.claim. Waiting for a controller guarantees the shell is cached.
	await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 });
}

test('FR-130: manifest is linked and the service worker registers + controls', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByTestId('dashboard-search')).toBeVisible();

	const href = await page.locator('link[rel="manifest"]').getAttribute('href');
	expect(href).toContain('manifest.webmanifest');
	const manifest = await page.evaluate(async (h) => (await fetch(h!)).json(), href);
	expect(String(manifest.name)).toContain('papr');
	expect(manifest.display).toBe('standalone');
	expect(Array.isArray(manifest.icons) && manifest.icons.length).toBeTruthy();

	await swReady(page);
	expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
});

test('FR-130: the app boots and local data survives with the network disabled', async ({
	page,
	context
}) => {
	await page.goto('/');
	await swReady(page);

	// Create a note with content (local data).
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-note').click();
	await expect(page).toHaveURL(/\/project\//);
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('offline words persist');
	await expect(page.getByTestId('doc-editor')).toContainText('offline words persist');
	await page.waitForTimeout(700); // let the debounced save (500ms) commit
	await page.goto('/'); // flushes the editor; dashboard lists the project
	await expect(page.getByTestId('project-card').first()).toBeVisible();

	// Network OFF → reload. The precached shell must boot (FR-130 AC).
	await context.setOffline(true);
	await page.reload();
	await expect(page.getByTestId('dashboard-search')).toBeVisible();
	await expect(page.getByTestId('project-card').first()).toBeVisible();

	// …and the local data is still there, opened offline.
	await page.getByTestId('project-card').first().click();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await expect(page.getByTestId('doc-editor')).toContainText('offline words persist');

	await context.setOffline(false);
});

test('FR-130: a deep project route survives a hard reload under the SW', async ({ page }) => {
	await page.goto('/');
	await swReady(page);
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-note').click();
	await expect(page).toHaveURL(/\/project\//);
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	const url = page.url();
	await page.reload(); // hard reload of /project/[id] — SW navigation fallback serves '/'
	await expect(page).toHaveURL(url);
	await expect(page.getByTestId('doc-editor')).toBeVisible();
});

test('FR-113: no cloud / account / sign-in affordance anywhere', async ({ page }) => {
	for (const path of ['/', '/settings']) {
		await page.goto(path);
		await expect(page.locator('body')).toBeVisible();
		const text = (await page.locator('body').innerText()).toLowerCase();
		for (const term of [
			'sign in',
			'sign up',
			'log in',
			'log out',
			'create account',
			'sync to cloud'
		]) {
			expect(text, `"${term}" must not appear on ${path}`).not.toContain(term);
		}
	}
	// The durability indicator states the local-first truth instead.
	await page.goto('/');
	await expect(page.getByTestId('durability')).toBeVisible();
});
