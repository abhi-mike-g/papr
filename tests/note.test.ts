import { expect, test, type Page } from '@playwright/test';

// Phase 3 plain-note flows (SCR-03): FR-011 two-row ribbon, FR-012 outline,
// FR-013 selection bubble, FR-014 zen mode. Run with
// `env -u LD_LIBRARY_PATH bun run test:e2e` on this dev box.

async function createNote(page: Page) {
	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-note').click();
	await expect(page).toHaveURL(/\/project\//);
	await expect(page.getByTestId('doc-editor')).toBeVisible();
}

test('FR-011: the ribbon has two always-visible rows whose controls track selection', async ({
	page
}) => {
	await createNote(page);
	await expect(page.getByTestId('ribbon-row-1')).toBeVisible();
	await expect(page.getByTestId('ribbon-row-2')).toBeVisible();

	// Applying bold from the ribbon reflects back into the control's state.
	// (Scoped to the ribbon — the selection bubble adds its own Bold button.)
	const bold = page.getByTestId('ribbon-row-2').getByRole('button', { name: 'Bold' });
	await expect(bold).toHaveAttribute('aria-pressed', 'false');
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('styled');
	// Select the whole block through ProseMirror's own pointer path (a native
	// Shift+Home races PM's async selectionchange sync in headless Chromium),
	// and gate on the bubble — it appearing IS the selection state change.
	await page.getByTestId('doc-editor').locator('p', { hasText: 'styled' }).click({ clickCount: 3 });
	await expect(page.getByTestId('selection-bubble')).toBeVisible();
	await bold.click();
	await expect(bold).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByTestId('doc-editor').locator('strong')).toHaveText('styled');
});

test('FR-012: outline tracks headings live and click jumps to the heading', async ({ page }) => {
	await createNote(page);
	await expect(page.getByTestId('outline-pane')).toContainText('No headings yet');

	const editor = page.getByTestId('doc-editor');
	await editor.click();
	await page.keyboard.type('# One');
	await page.keyboard.press('Enter');
	await page.keyboard.type('some prose');
	await page.keyboard.press('Enter');
	await page.keyboard.type('## Two');

	const entries = page.getByTestId('outline-entry');
	await expect(entries).toHaveCount(2);
	await expect(entries.nth(0)).toHaveText('One');
	await expect(entries.nth(1)).toHaveText('Two');

	// Renaming a heading live-updates the outline.
	await page.keyboard.type(' more');
	await expect(entries.nth(1)).toHaveText('Two more');

	// Clicking an entry places the cursor at that heading (block 3 → ln 3).
	await entries.nth(0).click();
	await expect(page.getByTestId('cursor-pos')).toHaveText('ln 1, col 1');
	await entries.nth(1).click();
	await expect(page.getByTestId('cursor-pos')).toHaveText('ln 3, col 1');

	// Removing the heading removes its entry.
	await page.keyboard.press('End');
	for (let i = 0; i < 'Two more'.length; i++) await page.keyboard.press('Backspace');
	await page.keyboard.press('Backspace'); // heading → paragraph join
	await expect(entries).toHaveCount(1);
});

test('FR-013: selection bubble appears on selection, applies marks, Esc dismisses', async ({
	page
}) => {
	await createNote(page);
	const editor = page.getByTestId('doc-editor');
	await editor.click();
	await page.keyboard.type('bubble me');

	const bubble = page.getByTestId('selection-bubble');
	await expect(bubble).toBeHidden();

	// Triple-click selects the block via ProseMirror's synchronous pointer
	// handling — deterministic where a synthetic Shift+Home races the async
	// native-selection sync. (The bubble itself is modality-agnostic: it
	// reacts to PM selectionUpdate, whatever produced the selection.)
	await page
		.getByTestId('doc-editor')
		.locator('p', { hasText: 'bubble me' })
		.click({ clickCount: 3 });
	await expect(bubble).toBeVisible();

	await page.getByTestId('bubble-bold').click();
	await expect(editor.locator('strong')).toHaveText('bubble me');
	await expect(page.getByTestId('bubble-bold')).toHaveAttribute('aria-pressed', 'true');

	await page.keyboard.press('Escape');
	await expect(bubble).toBeHidden();
});

test('FR-014: zen hides all chrome, writing works, Esc restores the prior layout', async ({
	page
}) => {
	await createNote(page);

	// Collapse the outline first so "restores the prior layout exactly" is
	// observable (the pane must STAY collapsed after zen).
	await page.getByTestId('collapse-side').click();
	await expect(page.getByTestId('side-pane')).toHaveCount(0);

	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('before zen. ');

	await page.getByTestId('zen-toggle').click();
	await expect(page.getByTestId('zen-exit')).toBeVisible();

	// The zen surface covers the whole viewport — no chrome remains visible.
	const viewport = page.viewportSize()!;
	const box = (await page.getByTestId('editor-scroll').boundingBox())!;
	expect(box.x).toBe(0);
	expect(box.y).toBe(0);
	expect(box.width).toBe(viewport.width);
	expect(box.height).toBe(viewport.height);

	// Full-screen writing still lands in the document.
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('written in zen');

	await page.keyboard.press('Escape');
	await expect(page.getByTestId('zen-exit')).toHaveCount(0);

	// Prior layout restored exactly: side pane still collapsed, ribbon back.
	await expect(page.getByTestId('side-pane')).toHaveCount(0);
	await expect(page.getByTestId('expand-side')).toBeVisible();
	await expect(page.getByTestId('editor-ribbon')).toBeVisible();
	const after = (await page.getByTestId('editor-scroll').boundingBox())!;
	expect(after.height).toBeLessThan(viewport.height);
	await expect(page.getByTestId('doc-editor')).toContainText('written in zen');

	// The ⤢ control exits too.
	await page.getByTestId('zen-toggle').click();
	await page.getByTestId('zen-exit').click();
	await expect(page.getByTestId('zen-exit')).toHaveCount(0);
});
