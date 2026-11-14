// Theme state (FR-121): canonical tokens toggled via data-theme on <html>,
// persisted through the settings repository — components never touch storage.
import { getSetting, setSetting, SETTING_THEME } from '$lib/persistence/settings-repo';

export type Theme = 'light' | 'dark';

const themeState = $state<{ current: Theme; ready: boolean }>({
	current: 'light',
	ready: false
});

function apply(theme: Theme) {
	themeState.current = theme;
	document.documentElement.dataset.theme = theme;
}

/** Load the persisted theme once at app start. */
export async function initTheme(): Promise<void> {
	if (themeState.ready) return;
	const stored = await getSetting<Theme>(SETTING_THEME, 'light');
	// A toggle that raced ahead of this first read wins — don't clobber it
	// with the value it just replaced (same guard as the vim setting).
	if (themeState.ready) return;
	apply(stored);
	themeState.ready = true;
}

/** Tokens update immediately (no reload); the choice persists (FR-121 AC). */
export async function setTheme(theme: Theme): Promise<void> {
	apply(theme);
	themeState.ready = true;
	await setSetting(SETTING_THEME, theme);
}

export async function toggleTheme(): Promise<void> {
	await setTheme(themeState.current === 'light' ? 'dark' : 'light');
}

export function getTheme(): { current: Theme; ready: boolean } {
	return themeState;
}
