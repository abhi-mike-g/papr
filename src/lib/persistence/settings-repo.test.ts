import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { deleteSetting, getSetting, SETTING_THEME, setSetting } from './settings-repo';

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
});

describe('settings-repo', () => {
	it('returns the fallback for unset keys', async () => {
		expect(await getSetting(SETTING_THEME, 'light')).toBe('light');
	});

	it('round-trips a value (theme persistence, FR-121)', async () => {
		await setSetting(SETTING_THEME, 'dark');
		expect(await getSetting(SETTING_THEME, 'light')).toBe('dark');
	});

	it('overwrites on repeated set and deletes cleanly', async () => {
		await setSetting('editor.fontSize', 16);
		await setSetting('editor.fontSize', 18);
		expect(await getSetting('editor.fontSize', 0)).toBe(18);
		await deleteSetting('editor.fontSize');
		expect(await getSetting('editor.fontSize', 0)).toBe(0);
	});
});
