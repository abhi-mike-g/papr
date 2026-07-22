// Shared helpers for the LaTeX e2e specs (latex.test.ts, latex-offline.
// test.ts). Not a spec file — Playwright's testMatch ignores it.
import type { Page } from '@playwright/test';

declare global {
	interface Window {
		__paprSaw: { download: boolean; pass: boolean; fetching: boolean };
	}
}

/** First engine boot: 123 MB local asset load + wasm init + first compile. */
export const FIRST_BOOT_MS = 180_000;
export const RECOMPILE = { timeout: 30_000 };

export const SETTING_ENDPOINT_KEY = 'latex.storeEndpoint';

export async function replaceSource(page: Page, source: string) {
	await page.locator('.cm-content').click();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.press('Delete');
	await page.keyboard.insertText(source);
}

export function coreDoc(body: string): string {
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
export function texCacheKeys(page: Page): Promise<string[]> {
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

export function putSetting(page: Page, key: string, value: unknown): Promise<void> {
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

export const pdfFrame = (page: Page) => page.getByTestId('preview-pdf');

/** The embedded PDF gets a fresh blob URL per successful compile. */
export async function pdfUrl(page: Page): Promise<string> {
	return (await pdfFrame(page).getAttribute('data')) ?? '';
}

/** Create a fresh LaTeX project from the dashboard and wait for the editor. */
export async function createLatexProject(page: Page) {
	await page.goto('/');
	await page.getByTestId('new-project').click();
	await page.getByTestId('chooser-latex').click();
}

/**
 * The persisted project type (the active engine, FR-054) straight from
 * IndexedDB. The chip write is async; poll this before a reload so the
 * "persists across reload" assertion doesn't race the commit.
 */
export function projectType(page: Page, id: string): Promise<string | null> {
	return page.evaluate(
		(pid) =>
			new Promise<string | null>((resolve) => {
				const open = indexedDB.open('papr');
				open.onsuccess = () => {
					try {
						const tx = open.result.transaction('projects', 'readonly');
						const get = tx.objectStore('projects').get(pid);
						get.onsuccess = () => resolve(get.result ? (get.result.type ?? null) : null);
						get.onerror = () => resolve(null);
					} catch {
						resolve(null);
					}
				};
				open.onerror = () => resolve(null);
			}),
		id
	);
}
