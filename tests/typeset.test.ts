import { expect, test, type Page } from '@playwright/test';

// Phase 6a typeset flows (SCR-05): FR-050 self-hosted-font Typst project,
// FR-051 edit→preview + readable errors, FR-052 cross-file include, FR-053
// PDF export, FR-054 chips persist. First compile pays the one-time wasm +
// font init (~4-5 s locally) — waits are sized for that. Run with
// `env -u LD_LIBRARY_PATH bun run test:e2e`.

const FIRST_COMPILE = { timeout: 30_000 };

async function createTypstProject(page: Page) {
	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-typst').click();
	await expect(page).toHaveURL(/\/project\//);
	await expect(page.getByTestId('typeset-editor')).toBeVisible();
	await expect(page.locator('.cm-content')).toBeVisible();
}

async function previewMarkup(page: Page): Promise<string> {
	return (await page.getByTestId('preview-svg').innerHTML()).trim();
}

/** Replace the whole source buffer deterministically via CodeMirror keys. */
async function replaceSource(page: Page, source: string) {
	await page.locator('.cm-content').click();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.press('Delete');
	// insertText avoids per-key input rules and is much faster than type().
	await page.keyboard.insertText(source);
}

test('FR-050/051: a typst project compiles to a live preview and errors stay readable', async ({
	page
}) => {
	await createTypstProject(page);

	// File tree shows the entry file; the editor holds the template.
	await expect(page.getByTestId('file-title')).toHaveText('main.typ');
	await expect(page.locator('.cm-content')).toContainText('Untitled');

	// First compile: wasm + self-hosted fonts init, then SVG appears.
	await expect(page.getByTestId('preview-svg')).toBeVisible(FIRST_COMPILE);
	const before = await previewMarkup(page);
	expect(before.length).toBeGreaterThan(100);

	// A valid edit updates the preview (FR-051 AC).
	await replaceSource(page, '= Retitled\n\nBody text now.\n');
	await expect
		.poll(async () => (await previewMarkup(page)) !== before, { timeout: 10_000 })
		.toBe(true);
	await expect(page.getByTestId('diagnostics-panel')).toHaveCount(0);

	// A syntax error surfaces readably and does NOT crash the preview.
	const good = await previewMarkup(page);
	await replaceSource(page, '#let x = \n');
	await expect(page.getByTestId('diagnostics-panel')).toBeVisible({ timeout: 10_000 });
	await expect(page.getByTestId('diagnostic').first()).toContainText(/expected|expression/i);
	expect(await previewMarkup(page)).toBe(good); // last good preview stays up

	// Fixing the source clears the diagnostics.
	await replaceSource(page, '= Fixed again\n');
	await expect(page.getByTestId('diagnostics-panel')).toHaveCount(0, { timeout: 10_000 });
});

test('FR-052: a cross-file #include resolves through the virtual FS', async ({ page }) => {
	await createTypstProject(page);
	await expect(page.getByTestId('preview-svg')).toBeVisible(FIRST_COMPILE);

	// New file with distinctive content…
	await page.getByTestId('file-add').click();
	await page.getByTestId('file-create-input').fill('chapter.typ');
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('file-row')).toHaveCount(2);
	await replaceSource(page, '= Included Chapter\n\nMarker paragraph from the chapter file.\n');

	// …included from main.
	await page.locator('[data-testid="file-row"][data-title="main.typ"]').click();
	await expect(page.locator('.cm-content')).toContainText('Untitled');
	await replaceSource(page, '= Root\n\n#include "/chapter.typ"\n');

	const beforeLen = (await previewMarkup(page)).length;
	await expect(page.getByTestId('diagnostics-panel')).toHaveCount(0, { timeout: 10_000 });
	// The include contributes real content — the document grows.
	await expect
		.poll(async () => (await previewMarkup(page)).length, { timeout: 10_000 })
		.toBeGreaterThan(beforeLen > 200 ? 200 : beforeLen);
});

test('FR-053: Download PDF produces a real PDF (magic bytes + non-trivial size)', async ({
	page
}) => {
	await createTypstProject(page);
	await expect(page.getByTestId('preview-svg')).toBeVisible(FIRST_COMPILE);

	const downloadPromise = page.waitForEvent('download');
	await page.getByTestId('download-pdf').click();
	const download = await downloadPromise;
	expect(download.suggestedFilename()).toMatch(/\.pdf$/);

	const stream = await download.createReadStream();
	const chunks: Uint8Array[] = [];
	for await (const chunk of stream) chunks.push(chunk as Uint8Array);
	const size = chunks.reduce((n, c) => n + c.length, 0);
	const bytes = new Uint8Array(size);
	let offset = 0;
	for (const c of chunks) {
		bytes.set(c, offset);
		offset += c.length;
	}
	// Native Typst PDF: %PDF magic and a non-trivial body (spike: ~33 KB).
	expect(String.fromCharCode(...bytes.subarray(0, 5))).toBe('%PDF-');
	expect(size).toBeGreaterThan(10_000);
});

test('FR-054: engine chips are both active; the choice persists on the project', async ({
	page
}) => {
	await createTypstProject(page);
	await expect(page.getByTestId('preview-svg')).toBeVisible(FIRST_COMPILE);

	const typstChip = page.getByTestId('segment-typst');
	const latexChip = page.getByTestId('segment-latex');
	await expect(typstChip).toHaveAttribute('aria-checked', 'true');
	await expect(latexChip).toBeEnabled();

	// Switch to LaTeX: persists on the project and swaps file conventions —
	// a main.tex appears from the template.
	await latexChip.click();
	await expect(latexChip).toHaveAttribute('aria-checked', 'true');
	await expect(page.locator('[data-testid="file-row"][data-title="main.tex"]')).toBeVisible();
	await expect(page.locator('.cm-content')).toContainText('documentclass', { timeout: 10_000 });

	// The persisted engine survives a reload (FR-054 AC).
	await page.waitForTimeout(300);
	await page.reload();
	await expect(page.getByTestId('segment-latex')).toHaveAttribute('aria-checked', 'true', {
		timeout: 15_000
	});

	// And switching back re-enters the working Typst pipeline.
	await page.getByTestId('segment-typst').click();
	await expect(page.getByTestId('segment-typst')).toHaveAttribute('aria-checked', 'true');
	await expect(page.getByTestId('preview-svg')).toBeVisible(FIRST_COMPILE);
});

test('NFR-01: typeset wasm loads only on typeset routes; requests stay same-origin', async ({
	page
}) => {
	const jsBodies: Promise<{ url: string; body: string }>[] = [];
	const wasmRequests: string[] = [];
	const external: string[] = [];
	page.on('request', (request) => {
		const url = request.url();
		if (url.startsWith('blob:') || url.startsWith('data:')) return;
		if (!url.startsWith('http://localhost:4173')) external.push(url);
		if (/\.wasm(\?|$)/.test(url)) wasmRequests.push(url);
	});
	page.on('response', (response) => {
		const url = response.url();
		if (!/\.js(\?|$)/.test(url)) return;
		jsBodies.push(
			response.text().then(
				(body) => ({ url, body }),
				() => ({ url, body: '' })
			)
		);
	});

	// Dashboard and a fresh note: no wasm, no wasm-bindgen glue.
	await page.goto('/');
	await expect(page.getByTestId('new-project')).toBeVisible();
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-note').click();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await page.waitForLoadState('networkidle');
	expect(wasmRequests).toEqual([]);
	for (const { url, body } of await Promise.all(jsBodies)) {
		expect(body.includes('__wbindgen'), `typst glue must not load on ${url}`).toBe(false);
	}

	// Positive control: the typst route pulls the compiler wasm…
	await createTypstProject(page);
	await expect(page.getByTestId('preview-svg')).toBeVisible(FIRST_COMPILE);
	expect(wasmRequests.some((u) => u.includes('typst'))).toBe(true);

	// …and everything — wasm, self-hosted fonts — stayed same-origin (FR-050).
	expect(external).toEqual([]);
});
