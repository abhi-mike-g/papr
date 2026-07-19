import { expect, test, type BrowserContext, type Page } from '@playwright/test';

// Phase 6b1 LaTeX flows (FR-054/055/056, SCR-05). RESOURCE RULE (8 GB box):
// the busytex engine is the heaviest object in the project (~123 MB assets +
// a large wasm heap) — this spec runs SERIAL on ONE shared page so exactly
// one engine instance boots and is reused; engine switching disposes before
// re-creating. The containment test runs first on its own page, before any
// engine exists.
//
// Run with `env -u LD_LIBRARY_PATH bun run test:e2e` (see CLAUDE.md).

declare global {
	interface Window {
		__paprSaw: { download: boolean; pass: boolean; fetching: boolean };
	}
}

/** First engine boot: 123 MB local asset load + wasm init + first compile. */
const FIRST_BOOT_MS = 180_000;
const RECOMPILE = { timeout: 30_000 };

const SETTING_ENDPOINT_KEY = 'latex.storeEndpoint';

async function replaceSource(page: Page, source: string) {
	await page.locator('.cm-content').click();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.press('Delete');
	await page.keyboard.insertText(source);
}

function coreDoc(body: string): string {
	return [
		'\\documentclass{article}',
		'\\usepackage{lmodern}',
		'\\usepackage[T1]{fontenc}',
		'\\begin{document}',
		body,
		'\\end{document}',
		''
	].join('\n');
}

/** Read the app's texCache compound keys via raw IndexedDB. */
function texCacheKeys(page: Page): Promise<string[]> {
	return page.evaluate(
		() =>
			new Promise<string[]>((resolve) => {
				const open = indexedDB.open('papr');
				open.onsuccess = () => {
					try {
						const tx = open.result.transaction('texCache', 'readonly');
						const req = tx.objectStore('texCache').getAllKeys();
						req.onsuccess = () => {
							resolve(req.result.map((k) => (Array.isArray(k) ? k.join('|') : String(k))));
							open.result.close();
						};
						req.onerror = () => {
							resolve([]);
							open.result.close();
						};
					} catch {
						resolve([]);
						open.result.close();
					}
				};
				open.onerror = () => resolve([]);
			})
	);
}

function putSetting(page: Page, key: string, value: unknown): Promise<void> {
	return page.evaluate(
		([k, v]) =>
			new Promise<void>((resolve, reject) => {
				const open = indexedDB.open('papr');
				open.onsuccess = () => {
					const db = open.result;
					const tx = db.transaction('settings', 'readwrite');
					tx.objectStore('settings').put({ key: k, value: v });
					tx.oncomplete = () => {
						db.close();
						resolve();
					};
					tx.onerror = () => reject(tx.error ?? new Error('settings put failed'));
				};
				open.onerror = () => reject(open.error ?? new Error('indexedDB open failed'));
			}),
		[key, value]
	);
}

const pdfFrame = (page: Page) => page.getByTestId('preview-pdf');

/** The embedded PDF gets a fresh blob URL per successful compile. */
async function pdfUrl(page: Page): Promise<string> {
	return (await pdfFrame(page).getAttribute('data')) ?? '';
}

test('NFR-01: no busytex assets load on dashboard, note, or typst routes', async ({ page }) => {
	const busytex: string[] = [];
	page.on('request', (request) => {
		if (/busytex|latex-worker/.test(request.url())) busytex.push(request.url());
	});

	await page.goto('/');
	await expect(page.getByTestId('new-project')).toBeVisible();

	// A note project…
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-note').click();
	await expect(page.getByTestId('doc-editor')).toBeVisible();

	// …and a typst project (its own engine loads; busytex must not).
	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-typst').click();
	await expect(page.getByTestId('preview-svg')).toBeVisible({ timeout: 30_000 });
	await page.waitForLoadState('networkidle');

	expect(busytex).toEqual([]);
});

test.describe.serial('LaTeX engine on one shared page', () => {
	let context: BrowserContext;
	let page: Page;
	const external: string[] = [];
	const busytexRequests: string[] = [];
	const paprTexRequests: string[] = [];

	test.beforeAll(async ({ browser }) => {
		context = await browser.newContext();
		// The download/pass-n banners are transient — record their appearance
		// from inside the page so assertions are deterministic, not races.
		// (A 50 ms interval, not a MutationObserver: init scripts run before
		// documentElement exists, so observe() would throw and be swallowed.)
		await context.addInitScript(() => {
			window.__paprSaw = { download: false, pass: false, fetching: false };
			setInterval(() => {
				const boot = document.querySelector('[data-testid="engine-booting"]');
				if (boot?.textContent?.includes('Downloading LaTeX core')) window.__paprSaw.download = true;
				const compiling = document.querySelector('[data-testid="compiling"]');
				if (/pass \d/.test(compiling?.textContent ?? '')) window.__paprSaw.pass = true;
				if (document.querySelector('[data-testid="fetching-package"]'))
					window.__paprSaw.fetching = true;
			}, 50);
		});
		page = await context.newPage();
		page.on('request', (request) => {
			const url = request.url();
			if (url.startsWith('blob:') || url.startsWith('data:')) return;
			if (!url.startsWith('http://localhost:4173')) external.push(url);
			if (url.includes('/busytex/')) busytexRequests.push(url);
			if (url.includes('/papr-tex/')) paprTexRequests.push(url);
		});
		await page.goto('/');
		await page.getByTestId('new-project').click();
		await page.getByTestId('chooser-latex').click();
		await expect(page.getByTestId('typeset-editor')).toBeVisible({ timeout: 15_000 });
	});

	test.afterAll(async () => {
		await context?.close();
	});

	test('FR-055: one-time download progress, then the core template compiles to a PDF', async () => {
		test.setTimeout(FIRST_BOOT_MS + 30_000);
		await expect(pdfFrame(page)).toBeVisible({ timeout: FIRST_BOOT_MS });
		expect((await pdfUrl(page)).startsWith('blob:')).toBe(true);

		// The mandatory first-use affordances actually showed (SCR-05).
		const saw = await page.evaluate(() => window.__paprSaw);
		expect(saw.download, 'the "Downloading LaTeX core" progress UI must show').toBe(true);
		expect(saw.pass, 'the "Compiling… pass n" affordance must show').toBe(true);

		// Positive lazy-load control: the engine came over the wire here.
		expect(busytexRequests.some((u) => u.includes('busytex.wasm'))).toBe(true);

		// Native PDF with real magic + a non-trivial body (FR-055 AC).
		const downloadPromise = page.waitForEvent('download');
		await page.getByTestId('download-pdf').click();
		const download = await downloadPromise;
		const stream = await download.createReadStream();
		const chunks: Uint8Array[] = [];
		for await (const chunk of stream) chunks.push(chunk as Uint8Array);
		const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
		let offset = 0;
		for (const c of chunks) {
			bytes.set(c, offset);
			offset += c.length;
		}
		expect(String.fromCharCode(...bytes.subarray(0, 5))).toBe('%PDF-');
		expect(bytes.length).toBeGreaterThan(5_000);
	});

	test('FR-056: uncached packages fetch via /papr-tex/ (transitively) and write through', async () => {
		const before = await pdfUrl(page);
		await replaceSource(
			page,
			[
				'\\documentclass{article}',
				'\\usepackage{lmodern}',
				'\\usepackage[T1]{fontenc}',
				'\\usepackage{paprnote}',
				'\\usepackage{paprchain}',
				'\\begin{document}',
				'Hello \\paprnote{from the store} \\paprchain{chained}.',
				'\\end{document}',
				''
			].join('\n')
		);

		// New successful compile → fresh blob URL, no diagnostics.
		await expect.poll(async () => pdfUrl(page), RECOMPILE).not.toBe(before);
		await expect(page.getByTestId('diagnostics-panel')).toHaveCount(0);

		// The engine's kpathsea misses went through the resolver route —
		// including paprbox.sty, requested only by paprchain.sty (transitive).
		expect(paprTexRequests.some((u) => u.endsWith('/papr-tex/26/paprnote.sty'))).toBe(true);
		expect(paprTexRequests.some((u) => u.endsWith('/papr-tex/26/paprbox.sty'))).toBe(true);

		// Write-through: all three now sit in the app-global texCache.
		await expect
			.poll(() => texCacheKeys(page), RECOMPILE)
			.toEqual(
				expect.arrayContaining([
					'26/paprnote.sty|2026.0',
					'26/paprchain.sty|2026.0',
					'26/paprbox.sty|2026.0'
				])
			);
	});

	test('FR-056: later compiles hit the OPFS cache — a dead store endpoint does not matter', async () => {
		// The endpoint is a setting (FR-056 AC): point it at nothing.
		await putSetting(page, SETTING_ENDPOINT_KEY, '/definitely-dead-store/');
		const before = await pdfUrl(page);
		await replaceSource(
			page,
			[
				'\\documentclass{article}',
				'\\usepackage{lmodern}',
				'\\usepackage[T1]{fontenc}',
				'\\usepackage{paprnote}',
				'\\usepackage{paprchain}',
				'\\begin{document}',
				'Cache hit: \\paprnote{no store needed} \\paprchain{still chained}.',
				'\\end{document}',
				''
			].join('\n')
		);
		await expect.poll(async () => pdfUrl(page), RECOMPILE).not.toBe(before);
		await expect(page.getByTestId('diagnostics-panel')).toHaveCount(0);
		await putSetting(page, SETTING_ENDPOINT_KEY, '/tex-store/');
	});

	test('FR-055/056: a genuinely missing package fails readably; the preview survives', async () => {
		const goodPdf = await pdfUrl(page);
		await replaceSource(
			page,
			coreDoc('Broken: \\usepackage is above.').replace(
				'\\begin{document}',
				'\\usepackage{paprmissing}\n\\begin{document}'
			)
		);

		await expect(page.getByTestId('diagnostics-panel')).toBeVisible(RECOMPILE);
		const diagnostic = page.getByTestId('diagnostic').first();
		await expect(diagnostic).toContainText(/paprmissing\.sty.*not found/);
		// The SPA fallback served index.html for the missing .sty — validated
		// away, NOT written into the compile (the spike's poisoning symptom
		// was a baffling "Missing \begin{document}").
		await expect(diagnostic).not.toContainText('Missing \\begin{document}');
		// Last good preview stays up (FR-051 pattern).
		expect(await pdfUrl(page)).toBe(goodPdf);

		// Leave the shared page compilable for the engine-switch test.
		await replaceSource(page, coreDoc('Recovered after the missing package.'));
		await expect.poll(async () => pdfUrl(page), RECOMPILE).not.toBe(goodPdf);
		await expect(page.getByTestId('diagnostics-panel')).toHaveCount(0);
	});

	test('FR-054: chips swap engine + conventions; the choice persists across reload', async () => {
		test.setTimeout(FIRST_BOOT_MS + 60_000);
		// To Typst: the LaTeX engine is disposed (one engine alive at a time),
		// typst compiles the same project's main.typ.
		await page.getByTestId('segment-typst').click();
		await expect(page.getByTestId('segment-typst')).toHaveAttribute('aria-checked', 'true');
		await expect(page.locator('[data-testid="file-row"][data-title="main.typ"]')).toBeVisible();
		await expect(page.getByTestId('preview-svg')).toBeVisible({ timeout: 60_000 });

		// Persisted: reload → still Typst.
		await page.waitForTimeout(300);
		await page.reload();
		await expect(page.getByTestId('segment-typst')).toHaveAttribute('aria-checked', 'true', {
			timeout: 15_000
		});

		// Back to LaTeX: warm boot (EM_PRELOAD_CACHE), PDF preview again.
		await page.getByTestId('segment-latex').click();
		await expect(page.getByTestId('segment-latex')).toHaveAttribute('aria-checked', 'true');
		await expect(page.locator('[data-testid="file-row"][data-title="main.tex"]')).toBeVisible();
		await expect(pdfFrame(page)).toBeVisible({ timeout: FIRST_BOOT_MS });

		// Whole-session hygiene: nothing ever left this origin (the store
		// endpoint is the local fixture — FR-056's only sanctioned network).
		expect(external).toEqual([]);
	});
});
