<script lang="ts">
	// Page setup popover (CMP-21, FR-035): size · orientation · margins, stored
	// per project. Deliberately NOT in Settings — SCR-09 owns app-wide
	// preferences, and page size belongs to the artifact. The same values size
	// the editable page column, the export preview and the PDF export, so this is
	// a WYSIWYG control.
	import {
		clampMargin,
		MARGIN_EDGES,
		MARGIN_MAX_MM,
		MARGIN_MIN_MM,
		PAGE_ORIENTATIONS,
		PAGE_SIZES,
		type PageOrientation,
		type PageSetup,
		type PageSizeId
	} from './page-setup';

	let {
		setup,
		onChange
	}: {
		setup: PageSetup;
		onChange: (next: PageSetup) => void;
	} = $props();

	let open = $state(false);
	let root = $state<HTMLDivElement | null>(null);
	let trigger = $state<HTMLButtonElement | null>(null);

	function close() {
		if (!open) return;
		open = false;
		trigger?.focus();
	}

	function setSize(size: PageSizeId) {
		onChange({ ...setup, size });
	}
	function setOrientation(orientation: PageOrientation) {
		onChange({ ...setup, orientation });
	}
	function setMargin(edge: (typeof MARGIN_EDGES)[number], input: HTMLInputElement) {
		const value = clampMargin(Number(input.value));
		// Write the clamp back by hand: when it lands on the margin already
		// stored (50 → typed 100 → 50) the prop does not change, so nothing
		// re-renders and the field would keep showing a number that is not in
		// effect.
		input.value = String(value);
		onChange({ ...setup, margin: { ...setup.margin, [edge]: value } });
	}
</script>

<svelte:window
	onpointerdown={(event) => {
		if (open && root && !root.contains(event.target as Node)) open = false;
	}}
	onkeydown={(event) => {
		if (event.key === 'Escape' && open) {
			event.stopPropagation();
			close();
		}
	}}
/>

<div class="wrap" bind:this={root}>
	<button
		type="button"
		class="trigger"
		bind:this={trigger}
		aria-haspopup="dialog"
		aria-expanded={open}
		data-testid="page-setup"
		onclick={() => (open = !open)}
	>
		⚙ Page setup
	</button>
	{#if open}
		<div class="menu" role="dialog" aria-label="Page setup" data-testid="page-setup-panel">
			<label class="field">
				<span class="label">Size</span>
				<select
					class="input"
					data-testid="page-size"
					value={setup.size}
					onchange={(e) => setSize(e.currentTarget.value as PageSizeId)}
				>
					{#each PAGE_SIZES as size (size.id)}
						<option value={size.id}>{size.label}</option>
					{/each}
				</select>
			</label>

			<label class="field">
				<span class="label">Orientation</span>
				<select
					class="input"
					data-testid="page-orientation"
					value={setup.orientation}
					onchange={(e) => setOrientation(e.currentTarget.value as PageOrientation)}
				>
					{#each PAGE_ORIENTATIONS as orientation (orientation.id)}
						<option value={orientation.id}>{orientation.label}</option>
					{/each}
				</select>
			</label>

			<fieldset class="margins">
				<legend class="label">Margins (mm)</legend>
				{#each MARGIN_EDGES as edge (edge)}
					<label class="margin">
						<span class="edge">{edge}</span>
						<input
							type="number"
							class="input num"
							min={MARGIN_MIN_MM}
							max={MARGIN_MAX_MM}
							step="1"
							data-testid={`margin-${edge}`}
							value={setup.margin[edge]}
							onchange={(e) => setMargin(edge, e.currentTarget)}
						/>
					</label>
				{/each}
			</fieldset>

			<!-- Names every consumer, and states the DR-012 trade-off where the
			     geometry is actually being chosen — the honest place for it. -->
			<p class="hint">
				Used by the page layout, the export preview and PDF export. Page breaks shown while writing
				are approximate.
			</p>
		</div>
	{/if}
</div>

<style>
	.wrap {
		position: relative;
	}
	.trigger {
		padding: 0.2rem 0.6rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--fill);
		color: var(--text);
		font-size: var(--fs-200);
		cursor: pointer;
		white-space: nowrap;
	}
	.trigger:hover {
		background: var(--accent-soft);
	}
	.trigger:focus-visible,
	.input:focus-visible {
		outline: 2px solid var(--accent);
	}
	.menu {
		position: absolute;
		right: 0;
		top: calc(100% + 4px);
		z-index: 40;
		width: 15rem;
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		padding: 0.75rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		box-shadow: var(--shadow-2);
	}
	.field {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}
	.label {
		color: var(--text-soft);
		font-size: var(--fs-200);
	}
	.input {
		padding: 0.25rem 0.4rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		color: var(--text);
		font-size: var(--fs-200);
	}
	.margins {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.4rem 0.5rem;
		border: none;
		padding: 0;
	}
	.margins legend {
		margin-bottom: 0.3rem;
	}
	.margin {
		display: flex;
		align-items: center;
		gap: 0.35rem;
	}
	.edge {
		flex: 1;
		color: var(--text-soft);
		font-size: var(--fs-100);
		text-transform: capitalize;
	}
	.num {
		width: 3.4rem;
		font-family: var(--font-mono);
	}
	.hint {
		color: var(--text-soft);
		font-size: var(--fs-100);
	}
</style>
