import { expect, test, type Page } from '@playwright/test';

// Phase 3 book-workspace flows (SCR-04): FR-020 three panes, FR-021 collapse
// persistence, FR-022 switch flushes edits, FR-024 reorder persists, FR-025
// status cycle. Run with `env -u LD_LIBRARY_PATH bun run test:e2e`.

async function createBook(page: Page) {
	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-book').click();
	await expect(page).toHaveURL(/\/project\//);
	// A fresh book opens with its first chapter active (FR-020).
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await expect(page.getByTestId('binder-row')).toHaveCount(1);
}

function rowByTitle(page: Page, title: string) {
	return page.locator('[data-testid="binder-row"]', {
		has: page.locator(`[data-testid="binder-title"]:text-is("${title}")`)
	});
}

test('FR-020: binder tree, editor and inspector render as three panes', async ({ page }) => {
	await createBook(page);
	await expect(page.getByTestId('binder')).toBeVisible();
	await expect(page.getByTestId('main-pane')).toBeVisible();
	await expect(page.getByTestId('inspector')).toBeVisible();
	await expect(rowByTitle(page, 'Chapter 1')).toBeVisible();
	// Inspector shows the active document (INT-01).
	await expect(page.getByTestId('inspector')).toContainText('Chapter 1');
	await expect(page.getByTestId('snapshots-empty')).toBeVisible();
});

test('FR-022: switching documents flushes the pending edit — no edits lost', async ({ page }) => {
	await createBook(page);

	// Second chapter; creating selects it.
	await page.getByTestId('binder-add-root').click();
	await expect(page.getByTestId('binder-row')).toHaveCount(2);
	await expect(page.locator('h1:has-text("papr")')).toHaveCount(0); // sanity: still in workspace

	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('second chapter words');

	// Switch immediately — well inside the 500 ms debounce window.
	await rowByTitle(page, 'Chapter 1').click();
	await expect(page.getByTestId('doc-editor')).not.toContainText('second chapter words');
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('first chapter words');

	await rowByTitle(page, 'New chapter').click();
	await expect(page.getByTestId('doc-editor')).toContainText('second chapter words');

	await rowByTitle(page, 'Chapter 1').click();
	await expect(page.getByTestId('doc-editor')).toContainText('first chapter words');

	// Title and word count follow the active document (FR-022).
	await expect(page.locator('header')).toContainText('Chapter 1');
	await expect(page.getByTestId('word-count')).toHaveText('3 words');
});

test('FR-024: drag-reorder persists across reload', async ({ page }) => {
	await createBook(page);
	await page.getByTestId('binder-add-root').click();
	await expect(page.getByTestId('binder-row')).toHaveCount(2);

	const titles = page.getByTestId('binder-title');
	await expect(titles.nth(0)).toHaveText('Chapter 1');
	await expect(titles.nth(1)).toHaveText('New chapter');

	// Mouse drag "New chapter" above "Chapter 1" (svelte-dnd-action needs
	// gradual movement past its start threshold).
	const source = (await rowByTitle(page, 'New chapter').boundingBox())!;
	const target = (await rowByTitle(page, 'Chapter 1').boundingBox())!;
	await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
	await page.mouse.down();
	await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2 - 8, {
		steps: 4
	});
	await page.mouse.move(target.x + target.width / 2, target.y + 2, { steps: 12 });
	await page.waitForTimeout(200);
	await page.mouse.up();

	await expect(titles.nth(0)).toHaveText('New chapter');
	await expect(titles.nth(1)).toHaveText('Chapter 1');

	await page.reload();
	await expect(page.getByTestId('binder-row')).toHaveCount(2);
	await expect(titles.nth(0)).toHaveText('New chapter');
	await expect(titles.nth(1)).toHaveText('Chapter 1');
});

test('FR-024: keyboard alternative reorders too (NFR-04)', async ({ page }) => {
	await createBook(page);
	await page.getByTestId('binder-add-root').click();
	await expect(page.getByTestId('binder-row')).toHaveCount(2);

	// Focus the second row and move it up with Ctrl+ArrowUp.
	await rowByTitle(page, 'New chapter').focus();
	await page.keyboard.press('Control+ArrowUp');

	const titles = page.getByTestId('binder-title');
	await expect(titles.nth(0)).toHaveText('New chapter');
	await expect(titles.nth(1)).toHaveText('Chapter 1');
});

test('FR-024: Enter opens the focused binder row; the chip keeps its own Enter (NFR-04)', async ({
	page
}) => {
	await createBook(page);
	await page.getByTestId('binder-add-root').click();
	await expect(page.getByTestId('binder-row')).toHaveCount(2);
	// The new chapter is active; go back to Chapter 1 with the keyboard alone.
	await expect(rowByTitle(page, 'New chapter')).toHaveAttribute('aria-selected', 'true');
	await rowByTitle(page, 'Chapter 1').focus();
	await page.keyboard.press('Enter');
	// The drag library binds Enter on every row and used to swallow it — the
	// row started a keyboard drag instead of opening its document.
	await expect(rowByTitle(page, 'Chapter 1')).toHaveAttribute('aria-selected', 'true');
	await expect(page.getByTestId('inspector')).toContainText('Chapter 1');

	// Enter on the row's status chip cycles the status; it must not be claimed
	// by the row (which would re-select and cancel the chip's activation).
	const chip = rowByTitle(page, 'New chapter').getByTestId('status-chip');
	await chip.focus();
	await page.keyboard.press('Enter');
	await expect(chip).toHaveAttribute('data-status', 'drafting');
	await expect(rowByTitle(page, 'Chapter 1')).toHaveAttribute('aria-selected', 'true');
});

test('FR-025: status cycles from binder chip, reflects in inspector, persists', async ({
	page
}) => {
	await createBook(page);
	const rowChip = rowByTitle(page, 'Chapter 1').getByTestId('status-chip');
	const inspectorChip = page.getByTestId('inspector').getByTestId('status-chip');

	await expect(rowChip).toContainText('To do');
	await expect(inspectorChip).toContainText('To do');

	await rowChip.click();
	await expect(rowChip).toContainText('Drafting');
	await expect(inspectorChip).toContainText('Drafting');

	// Cycle from the inspector too — one shared component, same record.
	await inspectorChip.click();
	await expect(rowChip).toContainText('Needs edit');

	await page.reload();
	await expect(rowByTitle(page, 'Chapter 1').getByTestId('status-chip')).toContainText(
		'Needs edit'
	);
});

test('FR-021: each pane collapses independently and persists per project', async ({ page }) => {
	await createBook(page);
	await expect(page.getByTestId('side-pane')).toBeVisible();
	await expect(page.getByTestId('inspector-pane')).toBeVisible();

	// Collapse only the inspector — the binder stays (independence).
	await page.getByTestId('collapse-inspector').click();
	await expect(page.getByTestId('inspector-pane')).toHaveCount(0);
	await expect(page.getByTestId('side-pane')).toBeVisible();

	// Collapse the binder as well (both collapsed ≈ in-workspace zen).
	await page.getByTestId('collapse-side').click();
	await expect(page.getByTestId('side-pane')).toHaveCount(0);

	// Collapse state persists per project (FR-021 AC). The save is a
	// fire-and-forget IndexedDB write with no UI signal, and navigation aborts
	// pending transactions — give it a beat to commit before reloading.
	await page.waitForTimeout(250);
	await page.reload();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await expect(page.getByTestId('side-pane')).toHaveCount(0);
	await expect(page.getByTestId('inspector-pane')).toHaveCount(0);

	// Reversible: expand both again.
	await page.getByTestId('expand-side').click();
	await expect(page.getByTestId('side-pane')).toBeVisible();
	await page.getByTestId('expand-inspector').click();
	await expect(page.getByTestId('inspector-pane')).toBeVisible();
});

test('FR-023: synopsis edits persist; FR-024: rename via context menu', async ({ page }) => {
	await createBook(page);

	// Synopsis persists through the debounced save.
	await page.getByTestId('inspector-synopsis').fill('The hero refuses the call.');
	await page.getByTestId('inspector-synopsis').blur();
	await page.reload();
	await expect(page.getByTestId('inspector-synopsis')).toHaveValue('The hero refuses the call.');

	// Rename through the context menu → inline input (CMP-10 rename-inline).
	await rowByTitle(page, 'Chapter 1').click({ button: 'right' });
	await page.getByTestId('tree-menu-rename').click();
	const input = page.getByTestId('rename-inline');
	await input.fill('Act I');
	await input.press('Enter');
	await expect(rowByTitle(page, 'Act I')).toBeVisible();
	// Title follows in the toolbar and inspector (FR-022/023).
	await expect(page.locator('header')).toContainText('Act I');
	await expect(page.getByTestId('inspector')).toContainText('Act I');
});
