// UI font setting (FR-121): overrides the --font-ui token for app chrome.
// Comfortaa stays the default (brand); any catalog font can replace it. Applied
// live on <html>, persisted via the settings repo, loaded on demand. --font-mono
// is NEVER touched (mono stays independent). Mirrors theme.svelte / typography.
import { getSetting, setSetting } from '$lib/persistence/settings-repo';
import { resolveFontStack, UI_DEFAULT_FONT_ID } from '$lib/fonts/catalog';
import { loadFont } from '$lib/fonts/font-loader.svelte';

export const SETTING_UI_FONT = 'ui.font';

const uiFont = $state<{ id: string; ready: boolean }>({ id: UI_DEFAULT_FONT_ID, ready: false });

function apply(id: string) {
	const root = document.documentElement.style;
	if (id === UI_DEFAULT_FONT_ID) {
		// Revert to the exact app.css default (Comfortaa + ui-rounded chain).
		root.removeProperty('--font-ui');
	} else {
		const stack = resolveFontStack(id);
		if (stack) root.setProperty('--font-ui', stack);
	}
	uiFont.id = id;
}

/** Load the persisted UI font once at app start (mirrors initTheme). */
export async function initUiFont(): Promise<void> {
	if (uiFont.ready) return;
	const id = await getSetting(SETTING_UI_FONT, UI_DEFAULT_FONT_ID);
	void loadFont(id);
	apply(id);
	uiFont.ready = true;
}

export function getUiFont(): { id: string; ready: boolean } {
	return uiFont;
}

/** Change the UI font live (token updates now) + persist (FR-121). */
export async function setUiFont(id: string): Promise<void> {
	await loadFont(id);
	apply(id);
	await setSetting(SETTING_UI_FONT, id);
}
