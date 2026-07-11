import { expect, test, type Page } from '@playwright/test';

// Phase 4 block flows: FR-032 insert plumbing (slash menu + ribbon), FR-061
// code blocks (CodeMirror, language select, shared vim setting), FR-060 math
// blocks (MathLive edit → KaTeX render), NFR-01 lazy-chunk hygiene. Run with
// `env -u LD_LIBRARY_PATH bun run test:e2e` on this dev box.

async function createNote(page: Page) {
	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-note').click();
	await expect(page).toHaveURL(/\/project\//);
	await expect(page.getByTestId('doc-editor')).toBeVisible();
}

/** Type `/query` at the caret and confirm the slash menu is showing. */
async function openSlash(page: Page, query: string) {
	await page.keyboard.type(`/${query}`);
	await expect(page.getByTestId('slash-menu')).toBeVisible();
}

test('FR-032: slash menu is keyboard-first — arrows move, Esc dismisses, filter narrows; ribbon inserts too', async ({
	page
}) => {
	await createNote(page);
	await page.getByTestId('doc-editor').click();

	// '/' alone lists every registered block.
	await openSlash(page, '');
	const codeItem = page.getByTestId('slash-item-code');
	const mathItem = page.getByTestId('slash-item-math');
	await expect(codeItem).toBeVisible();
	await expect(mathItem).toBeVisible();

	// Arrow keys move the active option (roving aria-selected).
	await expect(codeItem).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('ArrowDown');
	await expect(mathItem).toHaveAttribute('aria-selected', 'true');
	await expect(codeItem).toHaveAttribute('aria-selected', 'false');
	await page.keyboard.press('ArrowUp');
	await expect(codeItem).toHaveAttribute('aria-selected', 'true');

	// Esc dismisses without inserting anything — and the dismissal sticks
	// while typing continues on the same token (suggestion dismissedRange).
	await page.keyboard.press('Escape');
	await expect(page.getByTestId('slash-menu')).toBeHidden();
	await page.keyboard.type('co');
	await expect(page.getByTestId('slash-menu')).toBeHidden();
	await expect(page.getByTestId('code-block')).toHaveCount(0);
	await expect(page.getByTestId('math-block')).toHaveCount(0);

	// Whitespace resets the dismissal; a fresh '/co' filters to code only.
	await page.keyboard.type(' ');
	await openSlash(page, 'co');
	await expect(codeItem).toBeVisible();
	await expect(mathItem).toHaveCount(0);
	await page.keyboard.press('Escape');

	// The ribbon drives the same registry (FR-032): its insert button places
	// the node at the cursor too.
	await page.getByTestId('ribbon-row-1').getByRole('button', { name: 'Math block' }).click();
	await expect(page.getByTestId('math-block')).toBeVisible();
});

test('FR-061: slash-insert a code block, type, pick a language — persists across reload', async ({
	page
}) => {
	await createNote(page);
	const editor = page.getByTestId('doc-editor');
	await editor.click();
	await page.keyboard.type('notes on code');
	await page.keyboard.press('Enter');

	await openSlash(page, 'code');
	await page.keyboard.press('Enter');

	// CodeMirror lazy-loads (NFR-01), then focuses the fresh block.
	const block = page.getByTestId('code-block');
	await expect(block).toBeVisible();
	await expect(block.locator('.cm-content')).toBeVisible();
	await page.keyboard.type('const answer = 42;');
	await expect(block.locator('.cm-content')).toContainText('const answer = 42;');

	// Language select writes the node attr.
	await page.getByTestId('code-language').selectOption('javascript');
	await expect(block).toHaveAttribute('data-language', 'javascript');

	// Outlive the 500 ms save debounce, then a full reload.
	await page.waitForTimeout(700);
	await page.reload();

	const reloaded = page.getByTestId('code-block');
	await expect(reloaded).toBeVisible();
	await expect(reloaded).toHaveAttribute('data-language', 'javascript');
	await expect(reloaded.locator('.cm-content')).toContainText('const answer = 42;');
	await expect(page.getByTestId('code-language')).toHaveValue('javascript');
	await expect(editor).toContainText('notes on code');
});

test('FR-060: insert math, edit, blur renders KaTeX — persists across reload, click re-opens', async ({
	page
}) => {
	await createNote(page);
	const editor = page.getByTestId('doc-editor');
	await editor.click();
	await page.keyboard.type('intro');
	await page.keyboard.press('Enter');

	await openSlash(page, 'math');
	await page.keyboard.press('Enter');

	// A fresh empty block opens straight into MathLive editing (lazy-loaded);
	// type only once the field really owns focus.
	await expect(page.getByTestId('math-editing')).toBeVisible();
	const field = page.locator('math-field');
	await expect(field).toBeVisible();
	await expect(field).toBeFocused();
	await page.keyboard.type('x^2+1');

	// Blur (click back into the prose) confirms and renders via KaTeX.
	await editor.locator('p', { hasText: 'intro' }).click();
	const rendered = page.getByTestId('math-rendered');
	await expect(rendered).toBeVisible();
	await expect(rendered.locator('.katex')).toBeVisible();

	await page.waitForTimeout(700);
	await page.reload();

	await expect(page.getByTestId('math-rendered')).toBeVisible();
	await expect(page.getByTestId('math-rendered').locator('.katex')).toBeVisible();

	// Click re-opens MathLive editing on the stored source.
	await page.getByTestId('math-rendered').click();
	await expect(page.getByTestId('math-editing')).toBeVisible();
	await expect(page.locator('math-field')).toBeVisible();
});

test('FR-061: vim toggled in one code block reflects in every other block and persists', async ({
	page
}) => {
	await createNote(page);
	await page.getByTestId('doc-editor').click();

	await openSlash(page, 'code');
	await page.keyboard.press('Enter');
	await expect(page.locator('.cm-content')).toBeVisible();

	// Escape exits the block to the trailing paragraph; insert a second one.
	await page.keyboard.press('Escape');
	await openSlash(page, 'code');
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('code-block')).toHaveCount(2);

	const toggles = page.getByTestId('vim-toggle');
	await expect(toggles).toHaveCount(2);
	await expect(toggles.nth(0)).toHaveAttribute('aria-pressed', 'false');
	await expect(toggles.nth(1)).toHaveAttribute('aria-pressed', 'false');

	// One shared setting: toggling the first flips the second too (FR-061).
	await toggles.nth(0).click();
	await expect(toggles.nth(0)).toHaveAttribute('aria-pressed', 'true');
	await expect(toggles.nth(1)).toHaveAttribute('aria-pressed', 'true');

	// SETTING_VIM persists in the settings table — survives a reload. (The
	// 700 ms outlives the content debounce so the block inserts persist too.)
	await page.waitForTimeout(700);
	await page.reload();
	await expect(page.getByTestId('vim-toggle')).toHaveCount(2);
	await expect(page.getByTestId('vim-toggle').nth(0)).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByTestId('vim-toggle').nth(1)).toHaveAttribute('aria-pressed', 'true');
});

test('NFR-01: the dashboard loads neither CodeMirror nor MathLive/KaTeX code', async ({ page }) => {
	// Collect every JS/CSS body the app loads; scan for strings that only the
	// heavy libraries contain. A positive control at the end proves the
	// markers actually detect the libraries (so this can never silently rot).
	const MARKERS: Record<string, string> = {
		codemirror: 'cm-scroller',
		mathlive: 'ML__',
		katex: 'katex-display',
		// Phase 5: the Excalidraw island (and its React runtime) is just as
		// lazy — its own positive control lives in diagram.test.ts.
		excalidraw: 'excalidraw-wysiwyg',
		react: 'Minified React error'
	};
	const loads: Promise<{ url: string; body: string }>[] = [];
	page.on('response', (response) => {
		const url = response.url();
		if (!/\.(js|css)(\?|$)/.test(url)) return;
		loads.push(
			response.text().then(
				(body) => ({ url, body }),
				() => ({ url, body: '' })
			)
		);
	});

	const expectMarkers = async (present: boolean, where: string, markers = MARKERS) => {
		const bodies = await Promise.all(loads);
		for (const [lib, marker] of Object.entries(markers)) {
			const hits = bodies.filter(({ body }) => body.includes(marker)).map(({ url }) => url);
			if (present) {
				expect(hits.length, `${lib} should have loaded after ${where}`).toBeGreaterThan(0);
			} else {
				expect(hits, `${lib} code ("${marker}") must not load on ${where}`).toEqual([]);
			}
		}
	};

	await page.goto('/');
	await expect(page.getByTestId('new-project')).toBeVisible();
	await page.waitForLoadState('networkidle');
	await expectMarkers(false, 'the dashboard');

	// A fresh note with no blocks must not pull them in either.
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-note').click();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await page.waitForLoadState('networkidle');
	await expectMarkers(false, 'an empty note');

	// Positive control: inserting the blocks loads exactly these libraries.
	await page.getByTestId('doc-editor').click();
	await openSlash(page, 'code');
	await page.keyboard.press('Enter');
	await expect(page.locator('.cm-content')).toBeVisible();
	await page.keyboard.press('Escape');
	await openSlash(page, 'math');
	await page.keyboard.press('Enter');
	await expect(page.locator('math-field')).toBeVisible();
	await expect(page.locator('math-field')).toBeFocused();
	await page.keyboard.type('e^x');
	await page.getByTestId('doc-editor').locator('p').first().click();
	await expect(page.getByTestId('math-rendered').locator('.katex')).toBeVisible();
	await expectMarkers(true, 'inserting code + math blocks', {
		codemirror: MARKERS.codemirror,
		mathlive: MARKERS.mathlive,
		katex: MARKERS.katex
	});
});
