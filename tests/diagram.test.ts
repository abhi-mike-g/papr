import { expect, test, type Page } from '@playwright/test';

// Phase 5 diagram flows (SCR-06): FR-040/041 standalone canvas + Excalidraw's
// own inspector island, FR-042/043 dock⇄float, FR-044 embed + thumbnail,
// FR-045 scene persistence, NFR-01 lazy-chunk hygiene. Scene manipulation is
// driven through the imperative API hook — deterministic, no synthetic canvas
// drawing. Run with `env -u LD_LIBRARY_PATH bun run test:e2e`.

async function createProject(page: Page, type: 'note' | 'book' | 'diagram') {
	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId(`chooser-${type}`).click();
	await expect(page).toHaveURL(/\/project\//);
}

interface SceneShape {
	type: string;
	x: number;
	y: number;
	width: number;
	height: number;
}

interface ExcalidrawHook {
	api: {
		updateScene(scene: unknown): void;
		getSceneElements(): SceneShape[];
	};
	convertToExcalidrawElements(skeleton: unknown[]): unknown[];
}

/** Wait for the lazy island to be mounted and its imperative API exposed. */
async function waitForCanvas(page: Page) {
	await expect(page.getByTestId('excalidraw-canvas')).toBeVisible();
	await page.waitForFunction(() => {
		const el = document.querySelector('[data-testid="excalidraw-host"]');
		return !!(el as (Element & { __paprExcalidraw?: unknown }) | null)?.__paprExcalidraw;
	});
}

async function addRectangle(page: Page, rect = { x: 40, y: 40, width: 160, height: 90 }) {
	await page.getByTestId('excalidraw-host').evaluate((el, r) => {
		const hook = (el as Element & { __paprExcalidraw?: unknown })
			.__paprExcalidraw as ExcalidrawHook;
		hook.api.updateScene({
			elements: hook.convertToExcalidrawElements([{ type: 'rectangle', ...r }])
		});
	}, rect);
}

function sceneShapes(page: Page): Promise<SceneShape[]> {
	return page.getByTestId('excalidraw-host').evaluate((el) => {
		const hook = (el as Element & { __paprExcalidraw?: unknown })
			.__paprExcalidraw as ExcalidrawHook;
		return hook.api
			.getSceneElements()
			.map(({ type, x, y, width, height }) => ({ type, x, y, width, height }));
	});
}

test('FR-040/045: a diagram project is a full canvas; the scene survives reload faithfully', async ({
	page
}) => {
	await createProject(page, 'diagram');

	// Full-canvas main: no binder, no papr inspector (SCR-06).
	await expect(page.getByTestId('side-pane')).toHaveCount(0);
	await expect(page.getByTestId('inspector-pane')).toHaveCount(0);
	await waitForCanvas(page);

	await addRectangle(page, { x: 40, y: 40, width: 160, height: 90 });
	expect(await sceneShapes(page)).toEqual([
		{ type: 'rectangle', x: 40, y: 40, width: 160, height: 90 }
	]);

	// Outlive the 500 ms save debounce, then reload — OPFS is the source.
	await page.waitForTimeout(700);
	await page.reload();
	await waitForCanvas(page);
	expect(await sceneShapes(page)).toEqual([
		{ type: 'rectangle', x: 40, y: 40, width: 160, height: 90 }
	]);
});

/** The stored scene's elements (OPFS, via the diagrams record of the open project). */
function storedElements(page: Page): Promise<{ type?: string; isDeleted?: boolean }[]> {
	return page.evaluate(async () => {
		const projectId = location.pathname.split('/').filter(Boolean).pop();
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const req = indexedDB.open('papr');
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => reject(req.error);
		});
		const rows = await new Promise<{ ownerRef: string; sceneRef: string }[]>((resolve, reject) => {
			const req = db.transaction('diagrams').objectStore('diagrams').getAll();
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => reject(req.error);
		});
		db.close();
		const ref = rows.find((r) => r.ownerRef === projectId)?.sceneRef ?? '';
		let dir = await navigator.storage.getDirectory();
		const parts = ref.split('/');
		const file = parts.pop() ?? '';
		for (const part of parts) dir = await dir.getDirectoryHandle(part);
		const text = await (await (await dir.getFileHandle(file)).getFile()).text();
		return (JSON.parse(text) as { elements: { type?: string; isDeleted?: boolean }[] }).elements;
	});
}

test('FR-045/141: a deleted line reloads cleanly; the stored scene keeps a minimal tombstone', async ({
	page
}) => {
	await createProject(page, 'diagram');
	await waitForCanvas(page);
	await addRectangle(page);
	await page.getByTestId('excalidraw-host').evaluate((el) => {
		const hook = (el as Element & { __paprExcalidraw?: unknown })
			.__paprExcalidraw as ExcalidrawHook;
		hook.api.updateScene({
			elements: [
				...hook.api.getSceneElements(),
				...hook.convertToExcalidrawElements([
					{
						type: 'line',
						x: 20,
						y: 200,
						points: [
							[0, 0],
							[120, 40]
						]
					}
				])
			]
		});
	});
	await page.waitForTimeout(700);
	// Delete the line: the canvas serializes only what is left.
	await page.getByTestId('excalidraw-host').evaluate((el) => {
		const hook = (el as Element & { __paprExcalidraw?: unknown })
			.__paprExcalidraw as ExcalidrawHook;
		hook.api.updateScene({
			elements: hook.api.getSceneElements().filter((e) => e.type !== 'line')
		});
	});
	await page.waitForTimeout(700);

	const stored = await storedElements(page);
	const tombstone = stored.find((e) => e.type === 'line');
	expect(tombstone?.isDeleted).toBe(true);
	expect(Object.keys(tombstone ?? {}).sort()).toEqual(
		['id', 'isDeleted', 'type', 'updated', 'version', 'versionNonce'].sort()
	);

	// Excalidraw's restore() would throw on a line without points: the canvas
	// must load anyway, showing only the rectangle.
	await page.reload();
	await waitForCanvas(page);
	await expect(page.getByRole('alert')).toHaveCount(0);
	expect((await sceneShapes(page)).map((s) => s.type)).toEqual(['rectangle']);
});

test('FR-041: Excalidraw’s own island appears on tool-select and shape-select; Esc → plain canvas', async ({
	page
}) => {
	await createProject(page, 'diagram');
	await waitForCanvas(page);

	// Plain canvas: no properties island.
	const island = page.locator('.App-menu__left');
	await expect(island).toHaveCount(0);

	// Tool-select → the island shows next-shape defaults (INT-07). The testid
	// sits on Excalidraw's radio input underneath its icon — force past it.
	await page.getByTestId('toolbar-rectangle').click({ force: true });
	await expect(island).toBeVisible();

	// Esc returns to the plain canvas (selection tool, island gone).
	await page.keyboard.press('Escape');
	await expect(island).toHaveCount(0);

	// Shape-select → the island docks again (FR-041).
	await addRectangle(page);
	await page.getByTestId('excalidraw-host').evaluate((el) => {
		const hook = (
			el as Element & {
				__paprExcalidraw?: {
					api: {
						getSceneElements(): { id: string }[];
						updateScene(scene: unknown): void;
					};
				};
			}
		).__paprExcalidraw!;
		const [shape] = hook.api.getSceneElements();
		hook.api.updateScene({ appState: { selectedElementIds: { [shape.id]: true } } });
	});
	await expect(island).toBeVisible();
});

test('FR-044/032: slash-insert an embed → draw → thumbnail inline → reload → double-click reopens the scene', async ({
	page
}) => {
	await createProject(page, 'note');
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await page.getByTestId('doc-editor').click();

	await page.keyboard.type('/diagram');
	await expect(page.getByTestId('slash-menu')).toBeVisible();
	await page.keyboard.press('Enter');

	// The embed lands node-selected with its empty placeholder (FR-044).
	const embed = page.getByTestId('diagram-embed');
	await expect(embed).toBeVisible();
	await expect(page.getByTestId('diagram-empty')).toBeVisible();
	await expect(page.getByTestId('diagram-dock')).toHaveCount(0);

	// Enter is double-click's keyboard twin: it opens the draw-alongside pane.
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('diagram-dock')).toBeVisible();
	await waitForCanvas(page);

	await addRectangle(page);
	// Debounced save regenerates the thumbnail, which updates inline.
	const thumbnail = page.getByTestId('diagram-thumbnail');
	await expect(thumbnail).toBeVisible();
	await expect(thumbnail.locator('img')).toBeVisible();

	await page.getByTestId('dock-close').click();
	await expect(page.getByTestId('diagram-dock')).toHaveCount(0);

	await page.waitForTimeout(700);
	await page.reload();

	// The thumbnail persists and double-click reopens the editor on the scene.
	await expect(page.getByTestId('diagram-thumbnail')).toBeVisible();
	await page.getByTestId('diagram-thumbnail').dblclick();
	await expect(page.getByTestId('diagram-dock')).toBeVisible();
	await waitForCanvas(page);
	expect(await sceneShapes(page)).toEqual([
		{ type: 'rectangle', x: 40, y: 40, width: 160, height: 90 }
	]);
});

test('FR-042/043: dock ⇄ float preserves the in-progress canvas; Esc closes after a flush', async ({
	page
}) => {
	await createProject(page, 'note');
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('/diagram');
	await expect(page.getByTestId('slash-menu')).toBeVisible();
	await page.keyboard.press('Enter');
	await page.keyboard.press('Enter');

	const dock = page.getByTestId('diagram-dock');
	await expect(dock).toBeVisible();
	await expect(dock).toHaveAttribute('data-floating', 'false');
	// Draw-alongside: the document stays mounted and visible (FR-042).
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await waitForCanvas(page);

	// In-progress content (inside the debounce window)…
	await addRectangle(page);

	// ⧉ float: fixed window, resizable both dimensions — no canvas remount.
	await page.getByTestId('dock-float-toggle').click();
	await expect(dock).toHaveAttribute('data-floating', 'true');
	await expect(page.getByTestId('diagram-loading')).toHaveCount(0);
	const style = await dock.evaluate((el) => {
		const s = getComputedStyle(el);
		return { position: s.position, resize: s.resize };
	});
	expect(style.position).toBe('fixed');
	expect(style.resize).toBe('both');
	expect(await sceneShapes(page)).toHaveLength(1);

	// ⇥ dock again: same content, still no remount.
	await page.getByTestId('dock-float-toggle').click();
	await expect(dock).toHaveAttribute('data-floating', 'false');
	await expect(page.getByTestId('diagram-loading')).toHaveCount(0);
	expect(await sceneShapes(page)).toHaveLength(1);

	// Esc (nothing for Excalidraw to dismiss) closes after flushing — the
	// thumbnail appears without waiting out the debounce.
	await dock.press('Escape');
	await expect(dock).toHaveCount(0);
	await expect(page.getByTestId('diagram-thumbnail')).toBeVisible();
});

test('NFR-01: Excalidraw/React load only when a diagram editor opens; every request stays same-origin', async ({
	page
}) => {
	const MARKERS: Record<string, string> = {
		excalidraw: 'excalidraw-wysiwyg',
		react: 'Minified React error'
	};
	const collector = { loads: [] as Promise<{ url: string; body: string }>[] };
	const external: string[] = [];
	page.on('request', (request) => {
		const url = request.url();
		if (url.startsWith('blob:') || url.startsWith('data:')) return;
		if (!url.startsWith('http://localhost:4173')) external.push(url);
	});
	page.on('response', (response) => {
		const url = response.url();
		if (!/\.(js|css)(\?|$)/.test(url)) return;
		collector.loads.push(
			response.text().then(
				(body) => ({ url, body }),
				() => ({ url, body: '' })
			)
		);
	});

	const expectMarkers = async (present: boolean, where: string) => {
		const bodies = await Promise.all(collector.loads);
		for (const [lib, marker] of Object.entries(MARKERS)) {
			const hits = bodies.filter(({ body }) => body.includes(marker)).map(({ url }) => url);
			if (present) {
				expect(hits.length, `${lib} should have loaded after ${where}`).toBeGreaterThan(0);
			} else {
				expect(hits, `${lib} code ("${marker}") must not load on ${where}`).toEqual([]);
			}
		}
	};

	// Dashboard: no Excalidraw, no React.
	await page.goto('/');
	await expect(page.getByTestId('new-project')).toBeVisible();
	await page.waitForLoadState('networkidle');
	await expectMarkers(false, 'the dashboard');

	// Build a book whose chapter holds a drawn embed (editing loads the
	// island — expected; not asserted).
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-book').click();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await page.getByTestId('doc-editor').click();
	await page.keyboard.type('/diagram');
	await expect(page.getByTestId('slash-menu')).toBeVisible();
	await page.keyboard.press('Enter');
	await page.keyboard.press('Enter');
	await waitForCanvas(page);
	await addRectangle(page);
	await expect(page.getByTestId('diagram-thumbnail')).toBeVisible();
	await page.getByTestId('dock-close').click();
	await page.waitForTimeout(700);

	// A fresh navigation that RENDERS the thumbnail must not load the island.
	collector.loads = [];
	await page.reload();
	await expect(page.getByTestId('doc-editor')).toBeVisible();
	await expect(page.getByTestId('diagram-thumbnail')).toBeVisible();
	await page.waitForLoadState('networkidle');
	await expectMarkers(false, 'a book rendering a diagram thumbnail');

	// Positive control: opening the editor pulls exactly these libraries in.
	await page.getByTestId('diagram-thumbnail').dblclick();
	await waitForCanvas(page);
	await expectMarkers(true, 'opening the embedded editor');

	// The no-CDN rule (DR-004/FR-050 principle): fonts and all — same origin.
	expect(external).toEqual([]);
});
