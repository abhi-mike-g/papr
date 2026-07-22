<script lang="ts">
	// Keybindings (FR-122). Vim mode is the one configurable binding (it feeds
	// FR-061 code editing + Typst editing); the rest follow editor/OS
	// conventions and are documented, not remappable, in this release — a
	// central remap layer is post-MVP. Stated plainly so the surface is honest.
	import SettingRow from './SettingRow.svelte';
	import { getVimState, setVimEnabled } from '$lib/editor/extensions/code-block/vim-setting.svelte';

	let { flashId = null, onChanged }: { flashId?: string | null; onChanged: () => void } = $props();

	const vim = getVimState();

	async function toggleVim() {
		await setVimEnabled(!vim.enabled);
		onChanged();
	}

	const SHORTCUTS: { keys: string; action: string }[] = [
		{ keys: '/', action: 'Open the insert menu (heading, list, math, code, diagram)' },
		{ keys: 'Ctrl / ⌘ B', action: 'Bold' },
		{ keys: 'Ctrl / ⌘ I', action: 'Italic' },
		{ keys: 'Ctrl / ⌘ U', action: 'Underline' },
		{ keys: 'Ctrl / ⌘ Z', action: 'Undo' },
		{ keys: 'Ctrl / ⌘ ⇧ Z', action: 'Redo' },
		{ keys: 'Enter', action: 'Open the selected diagram embed' },
		{ keys: 'Esc', action: 'Dismiss a menu, exit zen mode, close a dialog' }
	];
</script>

<SettingRow
	id="vim"
	label="Vim mode"
	description="Use vim keybindings inside code blocks and the typeset editor. Applies to every open editor."
	flash={flashId === 'vim'}
>
	{#snippet control()}
		<button
			type="button"
			role="switch"
			aria-checked={vim.enabled}
			aria-labelledby="vim-label"
			class="switch"
			class:on={vim.enabled}
			data-testid="vim-toggle"
			onclick={toggleVim}
		>
			<span class="knob"></span>
			<span class="state">{vim.enabled ? 'On' : 'Off'}</span>
		</button>
	{/snippet}
</SettingRow>

<div id="shortcuts" class="shortcuts" data-testid="setting-shortcuts">
	<div class="s-head">Keyboard shortcuts</div>
	<p class="s-note">
		These follow editor and operating-system conventions and aren't remappable in this release (vim
		mode above is the one configurable binding).
	</p>
	<table class="s-table">
		<thead>
			<tr><th scope="col">Keys</th><th scope="col">Action</th></tr>
		</thead>
		<tbody>
			{#each SHORTCUTS as s (s.keys + s.action)}
				<tr>
					<td><kbd>{s.keys}</kbd></td>
					<td>{s.action}</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<style>
	.switch {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.2rem 0.5rem 0.2rem 0.25rem;
		border: 1px solid var(--border);
		border-radius: 999px;
		background: var(--surface);
		color: var(--text-soft);
		font-size: var(--fs-200);
		cursor: pointer;
	}
	.switch .knob {
		width: 1.1rem;
		height: 1.1rem;
		border-radius: 50%;
		background: var(--text-soft);
		transition: background 0.15s ease;
	}
	.switch.on {
		background: var(--accent-soft);
		color: var(--text);
	}
	.switch.on .knob {
		background: var(--accent);
	}
	.shortcuts {
		margin-top: 1.4rem;
		scroll-margin-top: 1rem;
	}
	.s-head {
		font-weight: 500;
	}
	.s-note {
		margin: 0.15rem 0 0.7rem;
		color: var(--text-soft);
		font-size: var(--fs-200);
		max-width: 36rem;
	}
	.s-table {
		border-collapse: collapse;
		width: 100%;
		max-width: 34rem;
	}
	.s-table th {
		text-align: left;
		font-size: var(--fs-100);
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--text-soft);
		padding: 0.3rem 0.6rem;
		border-bottom: 1px solid var(--border);
	}
	.s-table td {
		padding: 0.4rem 0.6rem;
		border-bottom: 1px solid var(--border);
		font-size: var(--fs-200);
	}
	kbd {
		font-family: var(--font-mono);
		font-size: var(--fs-100);
		background: var(--fill);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		padding: 0.05rem 0.35rem;
		white-space: nowrap;
	}
</style>
