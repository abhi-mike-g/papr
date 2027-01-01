import { expect, test, type Page } from '@playwright/test';
import { FIRST_BOOT_MS, createLatexProject, pdfFrame } from './helpers/latex';

// DEV-MODE smoke (regression gate for dev/prod worker asymmetry). The rest of
// the e2e suite runs against the PRODUCTION build (build + preview), where Vite
// emits classic (iife) workers. In `bun dev` Vite serves workers as ES modules
// regardless of build.worker.format — so a worker relying on classic-only APIs
// (importScripts) boots in build but throws in dev. This spec runs against
// `bun dev` (playwright.dev.config.ts) and asserts BOTH engines load.
// Run locally: env -u LD_LIBRARY_PATH bun run test:e2e:dev

/**
 * Vite bundles dependencies before the first page load. One that its scan missed
 * is found mid-load instead: Vite bundles again and reloads the page, dropping
 * whatever was just clicked. Only a cold cache (a CI runner, a fresh clone) shows it.
 */
function expectNoReload(page: Page): () => void {
	let loads = 0;
	page.on('load', () => loads++);
	return () => expect(loads, 'Vite reloaded the page: see optimizeDeps in vite.config.ts').toBe(1);
}

async function createTypstProject(page: Page) {
	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-typst').click();
	await expect(page).toHaveURL(/\/project\//);
}

test('Typst engine loads in dev (module worker)', async ({ page }) => {
	const checkReloads = expectNoReload(page);
	await createTypstProject(page);
	// The Typst engine boots and compiles the default doc to an SVG preview.
	await expect(page.getByTestId('preview-svg')).toBeVisible({ timeout: 60_000 });
	checkReloads();
});

test('LaTeX engine loads in dev (classic/module worker parity)', async ({ page }) => {
	test.setTimeout(FIRST_BOOT_MS + 60_000);
	const checkReloads = expectNoReload(page);
	await createLatexProject(page);
	// `engine-booting` is posted only AFTER the pipeline's importScripts
	// succeeds — so this fast-fails if the worker is served as a module (the
	// bug this spec exists to catch) instead of waiting out the full boot.
	await expect(page.getByTestId('engine-booting')).toBeVisible({ timeout: 30_000 });
	// Full load: the core template downloads + compiles to a PDF preview.
	await expect(pdfFrame(page)).toBeVisible({ timeout: FIRST_BOOT_MS });
	checkReloads();
});
