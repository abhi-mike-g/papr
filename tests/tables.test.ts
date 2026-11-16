import { expect, test, type Page } from '@playwright/test';

// FR-036 Tables — create and read: the size picker (CMP-24, INT-12) from the
// ribbon and the slash menu, the remembered Header row choice, and the table
// being legible while editing (visible cell selection, visible resize handle,
// wide tables scroll). Run with `env -u LD_LIBRARY_PATH bun run test:e2e` on
// this dev box.

async function createNote(page: Page) {
	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-note').click();
	await expect(page).toHaveURL(/\/project\//);
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await page.getByTestId('doc-editor').click();
}

const table = (page: Page) => page.locator('.papr-prose table');
const picker = (page: Page) => page.getByTestId('table-picker');
const square = (page: Page, cols: number, rows: number) =>
	page.getByTestId(`table-size-${cols}-${rows}`);

/** Open the picker from the ribbon and pick a size with the pointer. */
async function insertTable(page: Page, cols: number, rows: number) {
	await page.getByTestId('table-control').click();
	await expect(picker(page)).toBeVisible();
	await square(page, cols, rows).hover();
	await square(page, cols, rows).click();
	await expect(picker(page)).toBeHidden();
	await expect(table(page)).toBeVisible();
}

/** Read one settings value straight from IndexedDB (see tests/shell.test.ts). */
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

/** Has the autosave committed a document whose content contains `needle`? */
function storedContentIncludes(page: Page, needle: string): Promise<boolean> {
	return page.evaluate(
		(text) =>
			new Promise<boolean>((resolve) => {
				const req = indexedDB.open('papr');
				req.onsuccess = () => {
					try {
						const store = req.result.transaction('documents', 'readonly').objectStore('documents');
						const all = store.getAll();
						all.onsuccess = () =>
							resolve(all.result.some((doc) => JSON.stringify(doc.content ?? '').includes(text)));
						all.onerror = () => resolve(false);
					} catch {
						resolve(false);
					}
				};
				req.onerror = () => resolve(false);
			}),
		needle
	);
}

/** The computed colour a token resolves to in the current theme. */
function tokenColor(page: Page, token: string): Promise<string> {
	return page.evaluate((name) => {
		const probe = document.createElement('div');
		probe.style.background = `var(${name})`;
		document.body.append(probe);
		const color = getComputedStyle(probe).backgroundColor;
		probe.remove();
		return color;
	}, token);
}

test('FR-036: the picker inserts exactly the size chosen, header row first', async ({ page }) => {
	await createNote(page);
	await page.getByTestId('table-control').click();
	await expect(picker(page)).toBeVisible();

	await square(page, 5, 2).hover();
	await expect(page.getByTestId('table-size-label')).toHaveText('5 × 2');
	// The choice is drawn as the table: header band on top, body below.
	await expect(square(page, 5, 1)).toHaveAttribute('data-state', 'header');
	await expect(square(page, 5, 2)).toHaveAttribute('data-state', 'chosen');
	await expect(square(page, 6, 1)).toHaveAttribute('data-state', 'default');

	await square(page, 5, 2).click();
	await expect(picker(page)).toBeHidden();

	const rows = table(page).locator('tr');
	await expect(rows).toHaveCount(2);
	await expect(rows.nth(0).locator('th')).toHaveCount(5);
	await expect(rows.nth(1).locator('td')).toHaveCount(5);

	// The caret lands in the first cell.
	await page.keyboard.type('first');
	await expect(rows.nth(0).locator('th').first()).toHaveText('first');
});

test('FR-036: keyboard alone — open from the ribbon, size with arrows, Enter inserts', async ({
	page
}) => {
	await createNote(page);
	await page.getByTestId('table-control').focus();
	await page.keyboard.press('Enter');

	// Opens with 3 × 3 chosen and focused — one tab stop for the whole grid.
	await expect(square(page, 3, 3)).toBeFocused();
	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('ArrowUp');
	await expect(page.getByTestId('table-size-label')).toHaveText('4 × 2');
	await expect(square(page, 4, 2)).toBeFocused();

	await page.keyboard.press('Enter');
	await expect(picker(page)).toBeHidden();
	const rows = table(page).locator('tr');
	await expect(rows).toHaveCount(2);
	await expect(rows.nth(0).locator('th')).toHaveCount(4);
	// Writing continues: focus is back in the document.
	await expect(page.getByTestId('doc-editor')).toBeFocused();
});

test('FR-036: typing straight after an insert lands in the first cell', async ({ page }) => {
	// No waiting between the insert and the keys: the editor must hold focus
	// the moment the picker closes, not a frame later.
	await createNote(page);
	await page.getByTestId('table-control').click();
	await square(page, 2, 2).hover();
	await square(page, 2, 2).click();
	await page.keyboard.type('pointer');
	await expect(table(page).locator('th').first()).toHaveText('pointer');

	// Same by keyboard: Enter to insert, then keep typing.
	await page.locator('.papr-prose > p').last().click();
	await expect(page.getByTestId('table-control')).toBeEnabled();
	await page.getByTestId('table-control').focus();
	await page.keyboard.press('Enter');
	await expect(square(page, 3, 3)).toBeFocused();
	await page.keyboard.press('Enter');
	await page.keyboard.type('keys');
	await expect(table(page).nth(1).locator('th').first()).toHaveText('keys');
});

test('FR-036: /table opens the same picker at the caret', async ({ page }) => {
	await createNote(page);
	await page.keyboard.type('/table');
	await expect(page.getByTestId('slash-item-table')).toBeVisible();
	await page.keyboard.press('Enter');

	await expect(picker(page)).toBeVisible();
	await expect(square(page, 3, 3)).toBeFocused();
	await page.keyboard.press('Enter');

	const rows = table(page).locator('tr');
	await expect(rows).toHaveCount(3);
	await expect(rows.nth(0).locator('th')).toHaveCount(3);
	await expect(page.getByTestId('doc-editor')).not.toContainText('/table');
});

test('FR-036: Esc inserts nothing and returns focus to where it came from', async ({ page }) => {
	await createNote(page);

	// From the ribbon → back to the ribbon button.
	await page.getByTestId('table-control').focus();
	await page.keyboard.press('Enter');
	await expect(picker(page)).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(picker(page)).toBeHidden();
	await expect(table(page)).toHaveCount(0);
	await expect(page.getByTestId('table-control')).toBeFocused();

	// From the slash menu → back to the caret.
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('/table');
	await page.keyboard.press('Enter');
	await expect(picker(page)).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(picker(page)).toBeHidden();
	await expect(table(page)).toHaveCount(0);
	await expect(page.getByTestId('doc-editor')).toBeFocused();
});

test('FR-036: clicking away closes the picker without inserting', async ({ page }) => {
	await createNote(page);
	await page.getByTestId('table-control').click();
	await expect(picker(page)).toBeVisible();
	// The editor's top-left corner — clear of the popover, which hangs under ⊞.
	await page.getByTestId('doc-editor').click({ position: { x: 4, y: 4 } });
	await expect(picker(page)).toBeHidden();
	await expect(table(page)).toHaveCount(0);

	// The trigger toggles: a second press closes rather than reopening.
	await page.getByTestId('table-control').click();
	await expect(picker(page)).toBeVisible();
	await page.getByTestId('table-control').click();
	await expect(picker(page)).toBeHidden();
});

test('FR-036: an inserted table survives save and reload', async ({ page }) => {
	await createNote(page);
	await insertTable(page, 4, 3);
	await page.keyboard.type('kept');

	// Wait for the debounced autosave to commit before tearing the page down.
	await expect.poll(() => storedContentIncludes(page, 'kept')).toBe(true);
	await page.reload();

	const rows = table(page).locator('tr');
	await expect(rows).toHaveCount(3);
	await expect(rows.nth(0).locator('th')).toHaveCount(4);
	await expect(rows.nth(0).locator('th').first()).toHaveText('kept');
});

test('FR-036: the Header row choice is remembered across reload', async ({ page }) => {
	await createNote(page);
	await page.getByTestId('table-control').click();
	await expect(page.getByTestId('table-header-row')).toBeChecked();
	await page.getByTestId('table-header-row').uncheck();
	// No header band once the option is off.
	await expect(square(page, 1, 1)).toHaveAttribute('data-state', 'chosen');
	await expect.poll(() => persistedSetting(page, 'editor.tableHeaderRow')).toBe(false);

	await square(page, 2, 2).click();
	await expect(table(page).locator('th')).toHaveCount(0);
	await expect(table(page).locator('td')).toHaveCount(4);

	await expect.poll(() => storedContentIncludes(page, 'tableCell')).toBe(true);
	await page.reload();
	await expect(table(page)).toBeVisible();

	// Caret out of the table (the paragraph after it), then reopen the picker.
	await page.locator('.papr-prose > p').last().click();
	await expect(page.getByTestId('table-control')).toBeEnabled();
	await page.getByTestId('table-control').click();
	await expect(page.getByTestId('table-header-row')).not.toBeChecked();
});

test('FR-036: a table is never offered inside a table', async ({ page }) => {
	await createNote(page);
	await insertTable(page, 3, 3);

	// The caret is in the first cell: the ribbon control stands down…
	await expect(page.getByTestId('table-control')).toBeDisabled();
	// …and the slash menu has no table entry to offer.
	await page.keyboard.type('/table');
	await expect(page.getByTestId('slash-item-table')).toHaveCount(0);
});

test('FR-036: selected cells and the resize handle are visible in both themes', async ({
	page
}) => {
	await createNote(page);
	await insertTable(page, 3, 3);
	const cells = table(page).locator('td');

	for (const theme of ['light', 'dark'] as const) {
		if (theme === 'dark') await page.getByTestId('theme-toggle').click();
		await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

		// Hover a column border → a real handle in the accent, and a resize cursor.
		const edge = (await cells.nth(0).boundingBox())!;
		await page.mouse.move(edge.x + edge.width - 1, edge.y + edge.height / 2);
		const handle = table(page).locator('.column-resize-handle').first();
		await expect(handle).toBeVisible();
		await expect(handle).toHaveCSS('background-color', await tokenColor(page, '--accent'));
		const handleBox = (await handle.boundingBox())!;
		expect(handleBox.width).toBeGreaterThan(0);
		expect(handleBox.height).toBeGreaterThan(0);
		await expect(page.getByTestId('doc-editor')).toHaveCSS('cursor', 'col-resize');

		// Drag across four body cells → a cell selection, drawn in the accent.
		const from = (await cells.nth(0).boundingBox())!;
		const to = (await cells.nth(4).boundingBox())!;
		await page.mouse.move(from.x + 12, from.y + from.height / 2);
		await page.mouse.down();
		await page.mouse.move(to.x + 12, to.y + to.height / 2, { steps: 8 });
		await page.mouse.up();
		const selected = table(page).locator('.selectedCell');
		await expect(selected).toHaveCount(4);
		const accentSoft = await tokenColor(page, '--accent-soft');
		await expect(selected.first()).toHaveCSS('background-color', accentSoft);
		await expect(cells.nth(5)).not.toHaveCSS('background-color', accentSoft);

		// Collapse the selection (the last body cell is outside it) before the
		// next theme.
		await cells.nth(5).click();
		await expect(selected).toHaveCount(0);
	}
});

test('FR-036: a table wider than the page scrolls inside its own wrapper', async ({ page }) => {
	await createNote(page);
	await insertTable(page, 3, 2);
	const cells = table(page).locator('td');

	// Drag the first two column borders wide enough that the columns no longer
	// fit the measure.
	for (const [index, by] of [
		[0, 320],
		[1, 260]
	] as const) {
		const box = (await cells.nth(index).boundingBox())!;
		await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width + by, box.y + box.height / 2, { steps: 6 });
		await page.mouse.up();
	}

	const geometry = await page.evaluate(() => {
		const wrapper = document.querySelector('.papr-prose .tableWrapper')!;
		const prose = document.querySelector('.papr-prose')!;
		return {
			overflowX: getComputedStyle(wrapper).overflowX,
			scrollWidth: wrapper.scrollWidth,
			clientWidth: wrapper.clientWidth,
			wrapperRight: wrapper.getBoundingClientRect().right,
			proseRight: prose.getBoundingClientRect().right
		};
	});
	expect(geometry.overflowX).toBe('auto');
	expect(geometry.scrollWidth).toBeGreaterThan(geometry.clientWidth);
	// The wrapper itself stays inside the page — only its content scrolls.
	expect(geometry.wrapperRight).toBeLessThanOrEqual(geometry.proseRight + 1);
});
