import { expect, test } from '@playwright/test';
import {
	FIRST_BOOT_MS,
	RECOMPILE,
	coreDoc,
	createLatexProject,
	pdfFrame,
	pdfUrl,
	replaceSource,
	texCacheKeys
} from './helpers/latex';

// FR-058 offline behaviour (DR-011, SCR-05) as ONE serial test walking the
// whole sequence — never parallel engine instances (8 GB box rule; see
// latex.test.ts). The engine boots online first (the one-time core download
// IS network — FR-057); offline claims start after that, which is exactly
// the FR's contract ("after first-use download, common documents compile
// fully offline").
//
// Run with `env -u LD_LIBRARY_PATH bun run test:e2e` (see CLAUDE.md).

const OFFLINE_DOC = [
	'\\documentclass{article}',
	'\\usepackage{lmodern}',
	'\\usepackage[T1]{fontenc}',
	'\\usepackage{paprbox}',
	'\\begin{document}',
	'Boxed while offline: \\paprbox{cached soon}.',
	'\\end{document}',
	''
].join('\n');

test('FR-058: offline compile, named offline miss + retry, fetch-once, cached offline', async ({
	browser
}) => {
	test.setTimeout(FIRST_BOOT_MS + 120_000);
	const context = await browser.newContext();
	const page = await context.newPage();
	const paprTexRequests: string[] = [];
	page.on('request', (request) => {
		if (request.url().includes('/papr-tex/')) paprTexRequests.push(request.url());
	});

	// Boot the engine ONLINE (first-use download) to the first compiled PDF.
	await createLatexProject(page);
	await expect(page.getByTestId('typeset-editor')).toBeVisible({ timeout: 15_000 });
	await expect(pdfFrame(page)).toBeVisible({ timeout: FIRST_BOOT_MS });

	// ── (a) offline: a core-only document compiles fully offline ──────────
	await context.setOffline(true);
	const bootPdf = await pdfUrl(page);
	await replaceSource(page, coreDoc('Compiled with the network unplugged.'));
	await expect.poll(async () => pdfUrl(page), RECOMPILE).not.toBe(bootPdf);
	await expect(page.getByTestId('diagnostics-panel')).toHaveCount(0);
	const offlineCorePdf = await pdfUrl(page);

	// ── (b) offline + uncached package: structured, package-named miss ────
	expect(await texCacheKeys(page)).not.toContain('26/paprbox.sty|2026.0');
	await replaceSource(page, OFFLINE_DOC);
	await expect(page.getByTestId('diagnostics-panel')).toBeVisible(RECOMPILE);
	// Never a silent failure: the miss names the package and offers retry —
	// the SCR-05 copy ("unavailable offline", "Retry when online").
	const missRow = page.getByTestId('package-missing');
	await expect(missRow).toContainText('paprbox');
	await expect(missRow).toContainText('unavailable offline');
	const retry = page.getByTestId('retry-online');
	await expect(retry).toBeVisible();
	await expect(retry).toHaveText('Retry when online');
	await expect(page.getByTestId('diagnostic').first()).toContainText(/paprbox.*not found/);
	// The last good preview survives the failure (FR-051 pattern).
	expect(await pdfUrl(page)).toBe(offlineCorePdf);

	// ── (c) back online: retry fetches, write-through caches, compiles ────
	await context.setOffline(false);
	paprTexRequests.length = 0;
	await retry.click();
	await expect.poll(async () => pdfUrl(page), RECOMPILE).not.toBe(offlineCorePdf);
	await expect(page.getByTestId('diagnostics-panel')).toHaveCount(0);
	expect(paprTexRequests.some((u) => u.endsWith('/papr-tex/26/paprbox.sty'))).toBe(true);
	// Observed via IndexedDB (SW-internal store fetches are invisible to
	// Playwright): the fetched package now sits in the app-global texCache.
	await expect.poll(() => texCacheKeys(page), RECOMPILE).toContain('26/paprbox.sty|2026.0');
	const onlinePdf = await pdfUrl(page);

	// ── (d) offline again: the same package now compiles from the cache ───
	await context.setOffline(true);
	await replaceSource(page, OFFLINE_DOC.replace('cached soon', 'served from OPFS'));
	await expect.poll(async () => pdfUrl(page), RECOMPILE).not.toBe(onlinePdf);
	await expect(page.getByTestId('diagnostics-panel')).toHaveCount(0);

	await context.close();
});
