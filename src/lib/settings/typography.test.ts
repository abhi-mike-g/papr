// @vitest-environment jsdom
// FR-121: editor typography applies to the CSS tokens live and persists.
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '$lib/persistence/db';
import { getSetting } from '$lib/persistence/settings-repo';
import {
	getTypography,
	resetTypography,
	setTypography,
	SETTING_EDITOR_FONT_SIZE,
	TYPOGRAPHY_DEFAULTS
} from './typography.svelte';

const root = () => document.documentElement.style;

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
	await resetTypography();
});

describe('editor typography (FR-121)', () => {
	it('applies font size to --editor-fs and persists it', async () => {
		await setTypography('fontSize', 19);
		expect(getTypography().value.fontSize).toBe(19);
		expect(root().getPropertyValue('--editor-fs')).toBe('19px');
		expect(await getSetting(SETTING_EDITOR_FONT_SIZE, 0)).toBe(19);
	});

	it('maps line height and measure to their tokens', async () => {
		await setTypography('lineHeight', 1.6);
		await setTypography('measure', 52);
		expect(root().getPropertyValue('--editor-lh')).toBe('1.6');
		expect(root().getPropertyValue('--measure')).toBe('52rem');
	});

	it('reset restores the defaults (live + persisted)', async () => {
		await setTypography('fontSize', 21);
		await resetTypography();
		expect(getTypography().value.fontSize).toBe(TYPOGRAPHY_DEFAULTS.fontSize);
		expect(root().getPropertyValue('--editor-fs')).toBe(`${TYPOGRAPHY_DEFAULTS.fontSize}px`);
		expect(await getSetting(SETTING_EDITOR_FONT_SIZE, 0)).toBe(TYPOGRAPHY_DEFAULTS.fontSize);
	});
});
