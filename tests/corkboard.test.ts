import { expect, test, type Page } from '@playwright/test';

// Phase 7 corkboard flows (SCR-10): FR-070 view toggle + shared model, FR-071
// grid order + chip cycle, FR-072 freeform drag persistence, FR-073 lanes,
// FR-074 cross-lens consistency. Run with `env -u LD_LIBRARY_PATH bun run
// test:e2e tests/corkboard.test.ts`.

async function createBook(page: Page) {
	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-book').click();
	await expect(page).toHaveURL(/\/project\//);
	await expect(page.getByTestId('doc-editor')).toBeVisible();
}

/** A document's persisted freeform position (metadata.corkboard) from IndexedDB.
 *  The freeform drag saves on a debounce, so poll this before a reload rather
 *  than racing the commit (FR-072). */
function persistedCorkboardPos(page: Page, docId: string): Promise<unknown> {
	return page.evaluate(
		(id) =>
			new Promise((resolve) => {
				const req = indexedDB.open('papr');
				req.onsuccess = () => {
					try {
						const store = req.result.transaction('documents', 'readonly').objectStore('documents');
						const get = store.get(id);
						get.onsuccess = () => resolve(get.result?.metadata?.corkboard ?? null);
						get.onerror = () => resolve(null);
					} catch {
						resolve(null);
					}
				};
				req.onerror = () => resolve(null);
			}),
		docId
	);
}

function rowByTitle(page: Page, title: string) {
	return page.locator('[data-testid="binder-row"]', {
		has: page.locator(`[data-testid="binder-title"]:text-is("${title}")`)
	});
}

function cardByTitle(page: Page, title: string) {
	return page.locator('[data-testid="corkboard-card"]', {
		has: page.locator(`.title:text-is("${title}")`)
	});
}

async function openCorkboard(page: Page) {
	await page.getByTestId('segment-corkboard').click();
	await expect(page.getByTestId('corkboard')).toBeVisible();
}

test('FR-070/071: toggle to corkboard; grid shows cards in manuscript order; chip cycles (INT-04)', async ({
	page
}) => {
	await createBook(page);
	await page.getByTestId('binder-add-root').click();
	await expect(page.getByTestId('binder-row')).toHaveCount(2);

	await openCorkboard(page);
	await expect(page.getByTestId('lens-grid')).toBeVisible();
	const cards = page.getByTestId('corkboard-card');
	await expect(cards).toHaveCount(2);
	// Manuscript (binder) order.
	await expect(cards.nth(0)).toContainText('Chapter 1');
	await expect(cards.nth(1)).toContainText('New chapter');

	// The card's status chip cycles exactly as everywhere else (FR-071) and the
	// binder row agrees without reload (FR-074).
	await cardByTitle(page, 'Chapter 1').getByTestId('status-chip').click();
	await expect(cardByTitle(page, 'Chapter 1').getByTestId('status-chip')).toContainText('Drafting');
	await expect(rowByTitle(page, 'Chapter 1').getByTestId('status-chip')).toContainText('Drafting');

	// Double-click opens that document in the editor (SCR-10).
	await cardByTitle(page, 'New chapter').dblclick();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await expect(page.locator('header')).toContainText('New chapter');
});

test('FR-074: add in grid → present in freeform + lanes; lanes status change → grid + binder + inspector agree', async ({
	page
}) => {
	await createBook(page);
	await openCorkboard(page);
	await expect(page.getByTestId('corkboard-card')).toHaveCount(1);

	// Add a card in the grid — it appears in the binder too (same model).
	await page.getByTestId('corkboard-add').click();
	await expect(page.getByTestId('corkboard-card')).toHaveCount(2);
	await expect(page.getByTestId('binder-row')).toHaveCount(2);

	// Present in freeform…
	await page.getByTestId('segment-freeform').click();
	await expect(page.getByTestId('lens-freeform')).toBeVisible();
	await expect(page.getByTestId('corkboard-card')).toHaveCount(2);

	// …and in lanes, in the todo lane.
	await page.getByTestId('segment-lanes').click();
	await expect(page.getByTestId('lens-lanes')).toBeVisible();
	const todoLane = page.getByTestId('lane-todo');
	await expect(todoLane.getByTestId('corkboard-card')).toHaveCount(2);

	// Move "New chapter" one lane to the right (FR-073 ‹ › affordance).
	await cardByTitle(page, 'New chapter').getByTestId('lane-move-next').click();
	await expect(page.getByTestId('lane-drafting').getByTestId('corkboard-card')).toHaveCount(1);
	await expect(todoLane.getByTestId('corkboard-card')).toHaveCount(1);

	// Grid agrees without reload…
	await page.getByTestId('segment-grid').click();
	await expect(cardByTitle(page, 'New chapter').getByTestId('status-chip')).toContainText(
		'Drafting'
	);
	// …binder agrees…
	await expect(rowByTitle(page, 'New chapter').getByTestId('status-chip')).toContainText(
		'Drafting'
	);
	// …and the inspector agrees after selecting the card (INT-01).
	await cardByTitle(page, 'New chapter').click();
	await expect(page.getByTestId('inspector')).toContainText('New chapter');
	await expect(page.getByTestId('inspector').getByTestId('status-chip')).toContainText('Drafting');
});

test('FR-072: freeform drag persists per project; connectors follow; keyboard alternative moves', async ({
	page
}) => {
	await createBook(page);
	await page.getByTestId('binder-add-root').click();
	await expect(page.getByTestId('binder-row')).toHaveCount(2);

	await openCorkboard(page);
	await page.getByTestId('segment-freeform').click();
	const slots = page.getByTestId('freeform-slot');
	await expect(slots).toHaveCount(2);
	// Two cards → one dashed connector between the sequential documents.
	await expect(page.getByTestId('connector')).toHaveCount(1);

	const slot = slots.nth(0);
	const before = (await slot.getAttribute('style'))!;
	const box = (await slot.boundingBox())!;

	// Drag the first card down-right.
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width / 2 + 140, box.y + box.height / 2 + 90, { steps: 8 });
	await page.mouse.up();

	const after = (await slot.getAttribute('style'))!;
	expect(after).not.toBe(before);

	// Position persists across reload (FR-072 AC) — wait for the debounced save
	// to commit before reloading, then confirm.
	const docId = (await slot.getAttribute('data-doc-id'))!;
	await expect.poll(() => persistedCorkboardPos(page, docId)).not.toBeNull();
	await page.reload();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await openCorkboard(page);
	await page.getByTestId('segment-freeform').click();
	await expect(page.getByTestId('freeform-slot').nth(0)).toHaveAttribute('style', after);

	// Keyboard alternative (NFR-04): arrows move the focused card.
	const movedBefore = (await page.getByTestId('freeform-slot').nth(1).getAttribute('style'))!;
	await page.getByTestId('freeform-slot').nth(1).getByTestId('corkboard-card').focus();
	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('ArrowDown');
	const movedAfter = (await page.getByTestId('freeform-slot').nth(1).getAttribute('style'))!;
	expect(movedAfter).not.toBe(movedBefore);
});

test('FR-073: lanes ‹ › updates the document status, visible in the binder after reload', async ({
	page
}) => {
	await createBook(page);
	await openCorkboard(page);
	await page.getByTestId('segment-lanes').click();
	await expect(page.getByTestId('lane-todo').getByTestId('corkboard-card')).toHaveCount(1);

	await cardByTitle(page, 'Chapter 1').getByTestId('lane-move-next').click();
	await expect(page.getByTestId('lane-drafting').getByTestId('corkboard-card')).toHaveCount(1);
	// Binder reflects immediately (FR-074)…
	await expect(rowByTitle(page, 'Chapter 1').getByTestId('status-chip')).toContainText('Drafting');

	// …and the status survives a reload (persisted through the repo).
	await page.reload();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await expect(rowByTitle(page, 'Chapter 1').getByTestId('status-chip')).toContainText('Drafting');
});

test('FR-023/CMP-08: inline new label in the inspector shows as the card color chip', async ({
	page
}) => {
	await createBook(page);
	// Create + assign a label through the picker.
	await page.getByTestId('label-new').click();
	await page.getByTestId('label-new-name').fill('POV');
	await page.getByTestId('label-color-status-complete').click();
	await page.getByTestId('label-new-add').click();
	await expect(page.getByTestId('label-option')).toHaveCount(1);
	await expect(page.getByTestId('label-option')).toHaveAttribute('aria-pressed', 'true');

	// The card shows the label chip (CMP-08); survives reload (persisted model).
	await openCorkboard(page);
	await expect(cardByTitle(page, 'Chapter 1').getByTestId('card-label')).toContainText('POV');
	await page.reload();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await openCorkboard(page);
	await expect(cardByTitle(page, 'Chapter 1').getByTestId('card-label')).toContainText('POV');
});
