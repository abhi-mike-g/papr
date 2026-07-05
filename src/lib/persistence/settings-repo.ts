import { db } from './db';

// Well-known settings keys (grow as FRs land; FR-121 theme lives here).
export const SETTING_THEME = 'theme';

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
	const record = await db.settings.get(key);
	if (record === undefined) return fallback;
	return record.value as T;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
	await db.settings.put({ key, value });
}

export async function deleteSetting(key: string): Promise<void> {
	await db.settings.delete(key);
}
