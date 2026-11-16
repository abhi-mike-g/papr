import { readFile } from 'node:fs/promises';
import { expect, test, type Download, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { tinyPdf } from './helpers/tiny-pdf';

// Phase 8 export flows: FR-100 Markdown download, FR-101/DR-007 paged-PDF
// smoke (selectable text layer + %PDF magic via headless print-to-pdf),
// FR-112 ZIP export → import → equivalent project (content + diagram embed
// thumbnail + research source render), plus FR-102 ODT/RTF/EPUB downloads over
// a book carrying every construct. Run with
// `env -u LD_LIBRARY_PATH bun run test:e2e tests/export.test.ts`.

test.beforeEach(async ({ page }) => {
	// Force fsa.ts's <a download>/<input> fallbacks — native pickers hang headless.
	await page.addInitScript(() => {
		delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
		delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
	});
});

async function createBook(page: Page) {
	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-book').click();
	await expect(page).toHaveURL(/\/project\//);
	await expect(page.getByTestId('doc-editor')).toBeVisible();
}

function rowByTitle(page: Page, title: string) {
	return page.locator('[data-testid="binder-row"]', {
		has: page.locator(`[data-testid="binder-title"]:text-is("${title}")`)
	});
}

test('FR-100: export a book chapter as Markdown — non-empty download with headings', async ({
	page
}) => {
	await createBook(page);
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('# The Deep');
	await page.keyboard.press('Enter');
	await page.keyboard.type('Body paragraph words.');

	const downloadEvent = page.waitForEvent('download');
	await page.getByTestId('export-menu').click();
	await page.getByTestId('export-markdown').click();
	const download = await downloadEvent;
	expect(download.suggestedFilename()).toMatch(/\.md$/);
	const markdown = await readFile((await download.path())!, 'utf-8');
	expect(markdown).toContain('# The Deep');
	expect(markdown).toContain('Body paragraph words.');
});

test('FR-101/DR-007: paged print view — text layer present, headless print yields %PDF', async ({
	page
}) => {
	await createBook(page);
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('# Print Me');
	await page.keyboard.press('Enter');
	await page.keyboard.type('Selectable print body text.');

	const popupEvent = page.waitForEvent('popup');
	await page.getByTestId('export-menu').click();
	await page.getByTestId('export-pdf').click();
	const popup = await popupEvent;

	await expect(popup.getByTestId('print-view')).toHaveAttribute('data-print-state', 'ready', {
		timeout: 20000
	});
	// paged.js produced real pages…
	expect(await popup.locator('.pagedjs_page').count()).toBeGreaterThanOrEqual(1);
	// …whose content is a genuine text layer (selectable text, not raster).
	await expect(popup.locator('.pagedjs_page')).toContainText('Selectable print body text.');

	// Chromium's print-to-pdf over the paged output is the smoke for the real
	// dialog flow: a genuine PDF materializes.
	const pdf = await popup.pdf();
	expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
});

test('FR-112: ZIP export → import restores an equivalent project (content + embed + research pdf)', async ({
	page
}) => {
	test.setTimeout(90_000);
	await createBook(page);

	// Content with a drawn diagram embed.
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('Round trip body text.');
	await page.keyboard.press('Enter');
	await page.keyboard.type('/diagram');
	await expect(page.getByTestId('slash-menu')).toBeVisible();
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('diagram-embed')).toBeVisible();
	await page.keyboard.press('Enter'); // open the draw-alongside dock
	await expect(page.getByTestId('excalidraw-canvas')).toBeVisible();
	await page.waitForFunction(() => {
		const el = document.querySelector('[data-testid="excalidraw-host"]');
		return !!(el as (Element & { __paprExcalidraw?: unknown }) | null)?.__paprExcalidraw;
	});
	await page.getByTestId('excalidraw-host').evaluate((el) => {
		const hook = (
			el as Element & {
				__paprExcalidraw?: {
					api: { updateScene(scene: unknown): void };
					convertToExcalidrawElements(skeleton: unknown[]): unknown[];
				};
			}
		).__paprExcalidraw!;
		hook.api.updateScene({
			elements: hook.convertToExcalidrawElements([
				{ type: 'rectangle', x: 40, y: 40, width: 160, height: 90 }
			])
		});
	});
	await expect(page.getByTestId('diagram-thumbnail').locator('img')).toBeVisible();
	await page.getByTestId('dock-close').click();

	// A research PDF.
	await page.getByTestId('binder-add-source').click();
	const chooser = page.waitForEvent('filechooser');
	await page.getByTestId('import-pdf').click();
	await (
		await chooser
	).setFiles({
		name: 'paper.pdf',
		mimeType: 'application/pdf',
		buffer: tinyPdf('zip trip')
	});
	await expect(page.getByTestId('pdf-viewer')).toBeVisible();

	// Export the backup.
	const downloadEvent = page.waitForEvent('download');
	await page.getByTestId('export-menu').click();
	await page.getByTestId('export-zip').click();
	const download = await downloadEvent;
	expect(download.suggestedFilename()).toMatch(/\.zip$/);
	const zipPath = (await download.path())!;
	const originalUrl = page.url();

	// Import on the dashboard → a NEW project opens.
	await page.goto('/');
	const importChooser = page.waitForEvent('filechooser');
	await page.getByTestId('import-project').click();
	await (await importChooser).setFiles(zipPath);
	await expect(page).toHaveURL(/\/project\//, { timeout: 20000 });
	expect(page.url()).not.toBe(originalUrl);

	// Equivalent: content, embed thumbnail, research source all restored.
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await expect(page.getByTestId('doc-editor')).toContainText('Round trip body text.');
	await expect(page.getByTestId('diagram-thumbnail').locator('img')).toBeVisible();
	await rowByTitle(page, 'paper.pdf').click();
	await expect(page.getByTestId('pdf-viewer')).toBeVisible();
	await expect(page.getByTestId('pdf-page').locator('canvas')).toBeVisible();
});

// ——— FR-102: ODT · RTF · EPUB ———

async function download(page: Page, format: string): Promise<Download> {
	const event = page.waitForEvent('download');
	await page.getByTestId('export-menu').click();
	await page.getByTestId(`export-${format}`).click();
	return event;
}

async function downloadBytes(page: Page, format: string) {
	const file = await download(page, format);
	return { name: file.suggestedFilename(), bytes: await readFile((await file.path())!) };
}

/** The ODT/EPUB package rule, read straight off the first local file header. */
function expectMimetypeFirst(bytes: Buffer, mimetype: string) {
	expect([...bytes.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]); // PK\x03\x04
	expect(bytes.readUInt16LE(8)).toBe(0); // STORE, not DEFLATE
	expect(bytes.subarray(30, 38).toString('latin1')).toBe('mimetype');
	expect(bytes.subarray(38, 38 + mimetype.length).toString('latin1')).toBe(mimetype);
}

/**
 * A book chapter containing every construct FR-102 has to map: heading, table,
 * code block, math block, diagram embed and a document font mark.
 */
async function writeRichChapter(page: Page) {
	const editor = page.getByTestId('doc-editor');
	// Every block insert starts from the end of the prose. Clicking the heading
	// is the one deterministic way back into ProseMirror from a NodeView that
	// owns focus (CodeMirror, MathLive) — the editor's centre may be a block.
	const caretToEnd = async () => {
		await editor.locator('h1').click();
		await page.keyboard.press('ControlOrMeta+End');
	};

	await editor.click();
	await page.keyboard.type('# The Deep');
	await page.keyboard.press('Enter');
	await page.keyboard.type('Body paragraph in a chosen face.');

	// FR-034 document font over the prose written so far.
	await page.keyboard.press('ControlOrMeta+a');
	await page.getByTestId('font-picker').click();
	await page.getByTestId('font-search').fill('roboto');
	await page.getByTestId('font-option-roboto').click();
	await expect(editor.locator('[data-font="roboto"]').first()).toBeVisible();
	await caretToEnd();
	await page.keyboard.press('Enter');

	// FR-036: ⊞ opens the size picker on 3 × 3 — Enter takes that default.
	await page.getByTestId('ribbon-row-1').getByRole('button', { name: 'Table' }).click();
	await expect(page.getByTestId('table-size-3-3')).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(editor.locator('table')).toBeVisible();
	await page.keyboard.type('Head');

	// Out of the table, then the two atom blocks and the diagram.
	await caretToEnd();
	await page.keyboard.type('/code');
	await expect(page.getByTestId('slash-menu')).toBeVisible();
	await page.keyboard.press('Enter');
	// CodeMirror lazy-loads and focuses the fresh block (NFR-01).
	await expect(page.getByTestId('code-block').locator('.cm-content')).toBeVisible();
	await page.keyboard.type('if x:\n    print(1)');
	await expect(page.getByTestId('code-block').locator('.cm-content')).toContainText('print(1)');

	await caretToEnd();
	await page.getByTestId('ribbon-row-1').getByRole('button', { name: 'Math block' }).click();
	// A fresh block opens straight into MathLive; type once it owns focus.
	await expect(page.getByTestId('math-editing')).toBeVisible();
	await expect(page.locator('math-field')).toBeFocused();
	await page.keyboard.type('e=mc^2');
	await caretToEnd(); // blur confirms and renders via KaTeX
	await expect(page.getByTestId('math-rendered').locator('.katex')).toBeVisible();

	await page.keyboard.type('/diagram');
	await expect(page.getByTestId('slash-menu')).toBeVisible();
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('diagram-embed')).toBeVisible();
	await page.getByTestId('diagram-empty').click(); // open the draw-alongside dock
	await expect(page.getByTestId('excalidraw-canvas')).toBeVisible();
	await page.waitForFunction(() => {
		const el = document.querySelector('[data-testid="excalidraw-host"]');
		return !!(el as (Element & { __paprExcalidraw?: unknown }) | null)?.__paprExcalidraw;
	});
	await page.getByTestId('excalidraw-host').evaluate((el) => {
		const hook = (
			el as Element & {
				__paprExcalidraw?: {
					api: { updateScene(scene: unknown): void };
					convertToExcalidrawElements(skeleton: unknown[]): unknown[];
				};
			}
		).__paprExcalidraw!;
		hook.api.updateScene({
			elements: hook.convertToExcalidrawElements([
				{ type: 'rectangle', x: 40, y: 40, width: 160, height: 90 }
			])
		});
	});
	await expect(page.getByTestId('diagram-thumbnail').locator('img')).toBeVisible();
	await page.getByTestId('dock-close').click();
}

test('FR-102: ODT, RTF and EPUB download as valid packages over a full-featured book', async ({
	page
}) => {
	test.setTimeout(150_000);
	await createBook(page);
	await writeRichChapter(page);

	// A second binder document, so the EPUB has a real spine to get right.
	await page.getByTestId('binder-add-root').click();
	await expect(page.getByTestId('binder-row')).toHaveCount(2);
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('The second chapter.');
	// Back to the rich chapter — ODT and RTF export the ACTIVE document.
	await rowByTitle(page, 'Chapter 1').click();
	await expect(page.getByTestId('doc-editor')).toContainText('The Deep');

	// ——— ODT ———
	const odt = await downloadBytes(page, 'odt');
	expect(odt.name).toMatch(/\.odt$/);
	expect(odt.bytes.byteLength).toBeGreaterThan(0);
	expectMimetypeFirst(odt.bytes, 'application/vnd.oasis.opendocument.text');

	const odtZip = await JSZip.loadAsync(odt.bytes);
	const odtContent = await odtZip.file('content.xml')!.async('string');
	expect(Object.keys(odtZip.files)).toEqual(
		expect.arrayContaining(['META-INF/manifest.xml', 'content.xml', 'styles.xml'])
	);
	// The heading is an outline-level 1 <text:h>; its run carries the font mark.
	expect(odtContent).toContain('<text:h text:style-name="Heading_20_1" text:outline-level="1">');
	expect(odtContent).toContain('>The Deep<');
	expect(odtContent).toContain('<table:table');
	expect(odtContent).toContain('Preformatted_20_Text');
	expect(odtContent).toContain('style:font-name="Roboto"');
	expect(odtContent).toContain('Pictures/diagram-');
	expect(Object.keys(odtZip.files).some((path) => path.startsWith('Pictures/'))).toBe(true);

	// ——— RTF ———
	const rtf = await downloadBytes(page, 'rtf');
	expect(rtf.name).toMatch(/\.rtf$/);
	expect(rtf.bytes.subarray(0, 6).toString('latin1')).toBe('{\\rtf1');
	const rtfText = rtf.bytes.toString('utf8');
	expect(rtfText).toContain('The Deep');
	expect(rtfText).toContain('Roboto;}'); // the FR-034 font reached the font table
	expect(rtfText).toContain('\\trowd'); // table
	expect(rtfText).toContain('print(1)'); // code
	expect(rtfText).toContain('[Diagram]'); // the stated RTF drop
	expect(rtfText.trimEnd().endsWith('}')).toBe(true);

	// ——— EPUB ———
	const epub = await downloadBytes(page, 'epub');
	expect(epub.name).toMatch(/\.epub$/);
	expectMimetypeFirst(epub.bytes, 'application/epub+zip');

	const epubZip = await JSZip.loadAsync(epub.bytes);
	const paths = Object.keys(epubZip.files);
	expect(paths).toEqual(
		expect.arrayContaining(['META-INF/container.xml', 'OEBPS/content.opf', 'OEBPS/nav.xhtml'])
	);
	// One XHTML chapter per binder document (FR-102 AC).
	const chapters = paths.filter((path) => /^OEBPS\/text\/ch\d+\.xhtml$/.test(path)).sort();
	expect(chapters).toHaveLength(await page.getByTestId('binder-row').count());

	const nav = await epubZip.file('OEBPS/nav.xhtml')!.async('string');
	expect(nav).toContain('Chapter 1');
	expect(nav).toContain('New chapter');

	const opf = await epubZip.file('OEBPS/content.opf')!.async('string');
	expect(opf).toContain('<dc:title>');
	expect(opf).toContain('urn:uuid:');
	expect(opf).toContain('dcterms:modified');
	expect(opf).toContain('properties="mathml"');

	const first = await epubZip.file(chapters[0]!)!.async('string');
	expect(first).toContain('<math'); // math → MathML
	expect(first).toContain('<img src="../images/'); // diagram → packaged SVG
	expect(first).toContain("font-family: 'Roboto Variable'"); // FR-034 stack
	expect(first).not.toContain('data:image/svg+xml');
	expect(paths.some((path) => path.startsWith('OEBPS/images/'))).toBe(true);
	// Font FILES are never embedded — only the family is referenced.
	expect(paths.some((path) => /\.(woff2?|ttf|otf)$/.test(path))).toBe(false);
});
