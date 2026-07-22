import { expect, test, type Page } from '@playwright/test';

// Phase 9 NFR pass. NFR-01: the initial route pulls no heavy dependency.
// NFR-07: no non-asset / cross-origin request exists outside the two sanctioned
// paths (LaTeX package store, research web import). NFR-06: a large document
// stays responsive (numbers recorded, not optimized unless bad).
// Run: env -u LD_LIBRARY_PATH bun run test:e2e tests/nfr.test.ts

// Strings that ONLY the heavy libraries contain (never our own code). typst.ts
// + busytex are wasm loaded inside workers — their laziness is proven by the
// typeset/latex specs' own NFR-01 checks; the JS-markered deps are covered here.
const HEAVY_MARKERS: Record<string, string> = {
	codemirror: 'cm-scroller',
	mathlive: 'ML__',
	katex: 'katex-display',
	excalidraw: 'excalidraw-wysiwyg',
	react: 'Minified React error',
	pdfjs: 'PDFDocumentLoadingTask',
	pagedjs: 'pagedjs_page',
	docx: 'openxmlformats'
};

test('NFR-01: the initial dashboard route loads none of the heavy deps', async ({ page }) => {
	const bodies: Promise<{ url: string; body: string }>[] = [];
	page.on('response', (response) => {
		const url = response.url();
		if (!/\.(js|css)(\?|$)/.test(url)) return;
		bodies.push(
			response.text().then(
				(body) => ({ url, body }),
				() => ({ url, body: '' })
			)
		);
	});

	await page.goto('/');
	await expect(page.getByTestId('dashboard-search')).toBeVisible();
	await page.waitForLoadState('networkidle');

	const loaded = await Promise.all(bodies);
	expect(loaded.length).toBeGreaterThan(0); // the app really did load JS/CSS
	for (const [lib, marker] of Object.entries(HEAVY_MARKERS)) {
		const hits = loaded.filter(({ body }) => body.includes(marker)).map(({ url }) => url);
		expect(hits, `${lib} loaded on the dashboard (marker "${marker}")`).toEqual([]);
	}
});

test('NFR-07: normal use makes no cross-origin / non-asset request', async ({ page, baseURL }) => {
	const origin = new URL(baseURL ?? 'http://localhost:4173').origin;
	const foreign: string[] = [];
	page.on('request', (request) => {
		const url = request.url();
		if (url.startsWith('data:') || url.startsWith('blob:')) return;
		if (!url.startsWith(origin)) foreign.push(url);
	});

	// A full local session with no LaTeX and no web import — the two sanctioned
	// network paths (the package store, a user-initiated research fetch) are
	// never touched here, so nothing should leave the origin.
	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-note').click();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('local words, no network');
	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-book').click();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await page.waitForLoadState('networkidle');

	expect(foreign, `unexpected outbound requests: ${foreign.join(', ')}`).toEqual([]);
});

test('NFR-06: a several-thousand-paragraph document stays responsive', async ({ page }) => {
	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-note').click();
	await expect(page.getByTestId('doc-editor')).toBeVisible();

	// Inject a large document straight into IndexedDB (typing thousands of
	// paragraphs is impractical), then measure a cold load + a keystroke.
	const PARAS = 3000;
	await injectLargeDoc(page, PARAS);

	const t0 = Date.now();
	await page.reload();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await expect(page.getByTestId('doc-editor')).toContainText('Paragraph 1 ');
	const loadMs = Date.now() - t0;

	// Interaction latency: focus + type a character at the top, time to render.
	await page.getByTestId('doc-editor').click();
	const k0 = Date.now();
	await page.keyboard.type('X');
	await expect(page.getByTestId('doc-editor')).toContainText('X');
	const keyMs = Date.now() - k0;

	console.log(`NFR-06 perf: ${PARAS} paragraphs — cold load ${loadMs}ms, keystroke ${keyMs}ms`);
	// Generous smoke bounds (record, don't optimize unless egregious).
	expect(loadMs).toBeLessThan(20_000);
	expect(keyMs).toBeLessThan(3_000);
});

/** Overwrite the note's single document content with `n` paragraphs, via IDB. */
async function injectLargeDoc(page: Page, n: number): Promise<void> {
	await page.evaluate(
		(count) =>
			new Promise<void>((resolve, reject) => {
				const open = indexedDB.open('papr');
				open.onsuccess = () => {
					const db = open.result;
					const tx = db.transaction('documents', 'readwrite');
					const store = tx.objectStore('documents');
					const all = store.getAll();
					all.onsuccess = () => {
						const doc = all.result[0];
						if (!doc) {
							reject(new Error('no document'));
							return;
						}
						doc.content = {
							type: 'doc',
							content: Array.from({ length: count }, (_, i) => ({
								type: 'paragraph',
								content: [
									{ type: 'text', text: `Paragraph ${i + 1} — lorem ipsum dolor sit amet.` }
								]
							}))
						};
						store.put(doc);
					};
					tx.oncomplete = () => resolve();
					tx.onerror = () => reject(tx.error ?? new Error('idb write failed'));
				};
				open.onerror = () => reject(open.error ?? new Error('idb open failed'));
			}),
		n
	);
}
