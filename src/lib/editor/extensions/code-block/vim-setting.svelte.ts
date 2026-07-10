// Shared vim-mode state (FR-061): one reactive source read by every open code
// block, persisted under SETTING_VIM through the settings repo. The header
// toggle in ANY block flips it for ALL blocks. The full Settings screen
// (Phase 9) will read/write the same key.
import { SETTING_VIM, getSetting, setSetting } from '$lib/persistence/settings-repo';

const vim = $state({ enabled: false, ready: false });
let started = false;

export function getVimState(): { readonly enabled: boolean; readonly ready: boolean } {
	if (!started) {
		started = true;
		void getSetting(SETTING_VIM, false).then((value) => {
			// A toggle that raced ahead of this first read wins — don't clobber it.
			if (vim.ready) return;
			vim.enabled = value;
			vim.ready = true;
		});
	}
	return vim;
}

export async function setVimEnabled(enabled: boolean): Promise<void> {
	vim.enabled = enabled;
	vim.ready = true;
	await setSetting(SETTING_VIM, enabled);
}
