import { db } from './db';
import { plain } from './snapshot.svelte';

// Well-known settings keys (grow as FRs land; FR-121 theme lives here).
export const SETTING_THEME = 'theme';
// Vim mode for code editing surfaces (FR-061; full settings UI is Phase 9).
export const SETTING_VIM = 'vim';
// Author name written as EPUB `dc:creator` / ODT `dc:creator` (FR-102).
// App-level, not per-project: one writer, one byline, until an export dialog
// earns its keep. Blank omits the element entirely.
export const SETTING_AUTHOR = 'author';

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
	const record = await db.settings.get(key);
	if (record === undefined) return fallback;
	return record.value as T;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
	// plain(): values may carry $state proxies, which IndexedDB rejects.
	await db.settings.put({ key, value: plain(value) });
}

export async function deleteSetting(key: string): Promise<void> {
	await db.settings.delete(key);
}
