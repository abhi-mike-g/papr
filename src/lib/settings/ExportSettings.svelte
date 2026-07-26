<script lang="ts">
	// Export settings (FR-102, SCR-09): the author name written as `dc:creator`
	// into EPUB and ODT exports. App-level rather than per-project — one writer,
	// one byline — and blank simply omits the element, which is valid in both
	// formats. No cloud/account meaning: this never leaves the device (FR-113).
	import SettingRow from './SettingRow.svelte';
	import { getSetting, setSetting, SETTING_AUTHOR } from '$lib/persistence/settings-repo';

	let { flashId = null, onChanged }: { flashId?: string | null; onChanged: () => void } = $props();

	let author = $state('');
	let loaded = $state(false);

	$effect(() => {
		// One-time load; reads no reactive state, so no self-retrigger.
		void (async () => {
			author = await getSetting(SETTING_AUTHOR, '');
			loaded = true;
		})();
	});

	async function save() {
		const value = author.trim();
		author = value;
		await setSetting(SETTING_AUTHOR, value);
		onChanged();
	}
</script>

<SettingRow
	id="author"
	label="Author name"
	description="Written as the author of EPUB and OpenDocument exports. Leave blank to omit it."
	flash={flashId === 'author'}
>
	{#snippet control()}
		<input
			type="text"
			class="input"
			value={author}
			disabled={!loaded}
			placeholder="Unattributed"
			aria-labelledby="author-label"
			data-testid="author-input"
			oninput={(e) => (author = e.currentTarget.value)}
			onchange={save}
		/>
	{/snippet}
</SettingRow>

<p class="hint">
	Exports are written straight to disk through your browser's file picker — nothing is uploaded
	(NFR-07).
</p>

<style>
	.input {
		width: 16rem;
		padding: 0.3rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		color: var(--text);
		font-size: var(--fs-200);
	}
	.input:focus-visible {
		outline: 2px solid var(--accent);
	}
	.hint {
		margin-top: 0.9rem;
		color: var(--text-soft);
		font-size: var(--fs-200);
		max-width: 40rem;
	}
</style>
