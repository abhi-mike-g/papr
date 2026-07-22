// Editor typography (FR-121): font size / line height / page measure applied
// as CSS custom properties on <html> so the editor — which reads those tokens
// (never literals; CLAUDE.md) — updates live without a reload. Persisted
// through the settings repo; components never touch storage.
import { getSetting, setSetting } from '$lib/persistence/settings-repo';

export const SETTING_EDITOR_FONT_SIZE = 'editor.fontSize';
export const SETTING_EDITOR_LINE_HEIGHT = 'editor.lineHeight';
export const SETTING_EDITOR_MEASURE = 'editor.measure';

export interface Typography {
	/** Editor base font size, px. */
	fontSize: number;
	/** Editor line height, unitless. */
	lineHeight: number;
	/** Page measure (content column), rem. */
	measure: number;
}

export const TYPOGRAPHY_DEFAULTS: Typography = { fontSize: 16, lineHeight: 1.75, measure: 46 };

export const TYPOGRAPHY_BOUNDS: Record<
	keyof Typography,
	{ min: number; max: number; step: number; unit: string }
> = {
	fontSize: { min: 13, max: 22, step: 1, unit: 'px' },
	lineHeight: { min: 1.3, max: 2.1, step: 0.05, unit: '' },
	measure: { min: 32, max: 68, step: 1, unit: 'rem' }
};

const SETTING_KEYS: Record<keyof Typography, string> = {
	fontSize: SETTING_EDITOR_FONT_SIZE,
	lineHeight: SETTING_EDITOR_LINE_HEIGHT,
	measure: SETTING_EDITOR_MEASURE
};

const typography = $state<{ value: Typography; ready: boolean }>({
	value: { ...TYPOGRAPHY_DEFAULTS },
	ready: false
});

function apply(next: Typography) {
	const root = document.documentElement.style;
	root.setProperty('--editor-fs', `${next.fontSize}px`);
	root.setProperty('--editor-lh', `${next.lineHeight}`);
	root.setProperty('--measure', `${next.measure}rem`);
	typography.value = next;
}

/** Load persisted typography once at app start (mirrors initTheme). */
export async function initTypography(): Promise<void> {
	if (typography.ready) return;
	apply({
		fontSize: await getSetting(SETTING_EDITOR_FONT_SIZE, TYPOGRAPHY_DEFAULTS.fontSize),
		lineHeight: await getSetting(SETTING_EDITOR_LINE_HEIGHT, TYPOGRAPHY_DEFAULTS.lineHeight),
		measure: await getSetting(SETTING_EDITOR_MEASURE, TYPOGRAPHY_DEFAULTS.measure)
	});
	typography.ready = true;
}

export function getTypography(): { value: Typography; ready: boolean } {
	return typography;
}

/** Update one typography field live (tokens change now) + persist (FR-121). */
export async function setTypography<K extends keyof Typography>(
	field: K,
	value: number
): Promise<void> {
	apply({ ...typography.value, [field]: value });
	await setSetting(SETTING_KEYS[field], value);
}

/** Restore the defaults (live + persisted). */
export async function resetTypography(): Promise<void> {
	apply({ ...TYPOGRAPHY_DEFAULTS });
	await Promise.all(
		(Object.keys(SETTING_KEYS) as (keyof Typography)[]).map((f) =>
			setSetting(SETTING_KEYS[f], TYPOGRAPHY_DEFAULTS[f])
		)
	);
}
