<script lang="ts">
	// Typesetting (DR-005/011): the LaTeX driver and the package-store endpoint,
	// both already honoured by the engine + resolver — this surfaces them (they
	// were only reachable via raw settings keys before). Typst needs no config.
	import SettingRow from './SettingRow.svelte';
	import { getSetting, setSetting } from '$lib/persistence/settings-repo';
	import {
		SETTING_LATEX_DRIVER,
		DEFAULT_LATEX_DRIVER,
		SETTING_TEX_STORE_ENDPOINT,
		DEFAULT_TEX_STORE_ENDPOINT,
		type LatexDriver
	} from '$lib/typeset/latex/constants';

	let { flashId = null, onChanged }: { flashId?: string | null; onChanged: () => void } = $props();

	let driver = $state<LatexDriver>(DEFAULT_LATEX_DRIVER);
	let endpoint = $state(DEFAULT_TEX_STORE_ENDPOINT);
	let loaded = $state(false);

	$effect(() => {
		// One-time load; reads no reactive state, so no self-retrigger.
		void (async () => {
			driver = await getSetting<LatexDriver>(SETTING_LATEX_DRIVER, DEFAULT_LATEX_DRIVER);
			endpoint = await getSetting(SETTING_TEX_STORE_ENDPOINT, DEFAULT_TEX_STORE_ENDPOINT);
			loaded = true;
		})();
	});

	const DRIVERS: { value: LatexDriver; label: string; note: string }[] = [
		{ value: 'xetex', label: 'XeTeX', note: 'UTF-8 / OpenType' },
		{ value: 'pdftex', label: 'PdfTeX', note: 'lighter, English-first' }
	];

	async function pickDriver(value: LatexDriver) {
		driver = value;
		await setSetting(SETTING_LATEX_DRIVER, value);
		onChanged();
	}
	async function saveEndpoint() {
		const value = endpoint.trim() || DEFAULT_TEX_STORE_ENDPOINT;
		endpoint = value;
		await setSetting(SETTING_TEX_STORE_ENDPOINT, value);
		onChanged();
	}
	async function resetEndpoint() {
		endpoint = DEFAULT_TEX_STORE_ENDPOINT;
		await saveEndpoint();
	}
</script>

<SettingRow
	id="latex-driver"
	label="LaTeX engine"
	description="XeTeX renders UTF-8 and OpenType fonts; PdfTeX is lighter for English-first documents."
	flash={flashId === 'latex-driver'}
>
	{#snippet control()}
		<div role="radiogroup" aria-labelledby="latex-driver-label" class="seg">
			{#each DRIVERS as d (d.value)}
				<button
					type="button"
					role="radio"
					aria-checked={driver === d.value}
					class="opt"
					class:on={driver === d.value}
					data-testid={`driver-${d.value}`}
					title={d.note}
					onclick={() => pickDriver(d.value)}
				>
					{d.label}
				</button>
			{/each}
		</div>
	{/snippet}
</SettingRow>

<SettingRow
	id="latex-endpoint"
	label="Package store endpoint"
	description="Where LaTeX fetches packages it doesn't already have. Point it at your own static store if you self-host (DR-011)."
	flash={flashId === 'latex-endpoint'}
>
	{#snippet control()}
		<input
			type="text"
			class="input"
			value={endpoint}
			disabled={!loaded}
			aria-labelledby="latex-endpoint-label"
			data-testid="endpoint-input"
			oninput={(e) => (endpoint = e.currentTarget.value)}
			onchange={saveEndpoint}
		/>
		<button type="button" class="mini" data-testid="endpoint-reset" onclick={resetEndpoint}>
			Reset
		</button>
	{/snippet}
</SettingRow>

<p class="hint">
	Documents are always fully local. Only LaTeX package resolution may touch the network — and only
	the first time a package is needed (DR-011, NFR-07).
</p>

<style>
	.seg {
		display: inline-flex;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		overflow: hidden;
	}
	.opt {
		padding: 0.3rem 0.85rem;
		background: var(--surface);
		color: var(--text-soft);
		font-size: var(--fs-200);
		cursor: pointer;
	}
	.opt + .opt {
		border-left: 1px solid var(--border);
	}
	.opt.on {
		background: var(--accent);
		color: var(--surface);
	}
	.input {
		width: 16rem;
		padding: 0.3rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		color: var(--text);
		font-family: var(--font-mono);
		font-size: var(--fs-200);
	}
	.mini {
		padding: 0.3rem 0.6rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--fill);
		color: var(--text);
		font-size: var(--fs-200);
		cursor: pointer;
	}
	.hint {
		margin-top: 0.9rem;
		color: var(--text-soft);
		font-size: var(--fs-200);
		max-width: 40rem;
	}
</style>
