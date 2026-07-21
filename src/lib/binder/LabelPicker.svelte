<script lang="ts">
	// Inspector label field (CMP-04): a picker over the project's labels plus an
	// inline "new label" affordance (Design.md §2 "Label palette"). Label
	// management beyond this is out of MVP scope.
	import { LABEL_COLORS, LABEL_COLOR_META, DEFAULT_LABEL_COLOR } from '$lib/shared/labels';
	import type { LabelColor, ProjectLabel } from '$lib/shared/types';

	let {
		labels,
		selected,
		onSelect,
		onCreate
	}: {
		labels: ProjectLabel[];
		/** Selected label id, or null for no label. */
		selected: string | null;
		onSelect: (id: string | null) => void;
		onCreate: (name: string, color: LabelColor) => void;
	} = $props();

	let creating = $state(false);
	let draftName = $state('');
	let draftColor = $state<LabelColor>(DEFAULT_LABEL_COLOR);

	function submit() {
		const name = draftName.trim();
		if (name === '') return;
		onCreate(name, draftColor);
		creating = false;
		draftName = '';
		draftColor = DEFAULT_LABEL_COLOR;
	}
</script>

<div role="group" aria-label="Label" data-testid="label-picker">
	<div class="options">
		<button
			type="button"
			class="option"
			aria-pressed={selected === null}
			data-testid="label-none"
			onclick={() => onSelect(null)}
		>
			None
		</button>
		{#each labels as label (label.id)}
			<button
				type="button"
				class="option"
				aria-pressed={selected === label.id}
				data-testid="label-option"
				onclick={() => onSelect(label.id)}
			>
				<span
					class="dot"
					style="background: {LABEL_COLOR_META[label.color].token};"
					aria-hidden="true"
				></span>
				{label.name}
			</button>
		{/each}
	</div>

	{#if creating}
		<form
			class="new-form"
			data-testid="label-new-form"
			onsubmit={(e) => {
				e.preventDefault();
				submit();
			}}
		>
			<input
				class="name"
				type="text"
				placeholder="e.g. subplot, POV…"
				aria-label="New label name"
				data-testid="label-new-name"
				bind:value={draftName}
				onkeydown={(e) => {
					if (e.key === 'Escape') {
						e.stopPropagation();
						creating = false;
					}
				}}
			/>
			<div class="swatches" role="radiogroup" aria-label="Label color">
				{#each LABEL_COLORS as color (color)}
					<button
						type="button"
						class="swatch"
						class:selected={draftColor === color}
						role="radio"
						aria-checked={draftColor === color}
						aria-label={LABEL_COLOR_META[color].name}
						title={LABEL_COLOR_META[color].name}
						data-testid={`label-color-${color}`}
						style="background: {LABEL_COLOR_META[color].token};"
						onclick={() => (draftColor = color)}
					></button>
				{/each}
			</div>
			<div class="actions">
				<button type="button" class="mini" onclick={() => (creating = false)}>Cancel</button>
				<button
					type="submit"
					class="mini"
					disabled={draftName.trim() === ''}
					data-testid="label-new-add"
				>
					Add
				</button>
			</div>
		</form>
	{:else}
		<button type="button" class="new" data-testid="label-new" onclick={() => (creating = true)}>
			+ New label
		</button>
	{/if}
</div>

<style>
	.options {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
	}
	.option {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.15rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: 999px;
		background: var(--bg);
		color: var(--text);
		font-size: var(--fs-200);
		cursor: pointer;
	}
	.option:hover {
		background: var(--fill);
	}
	.option[aria-pressed='true'] {
		background: var(--accent-soft);
		border-color: var(--accent);
	}
	.option:focus-visible,
	.swatch:focus-visible,
	.new:focus-visible,
	.mini:focus-visible {
		outline: 2px solid var(--accent-soft);
		outline-offset: 1px;
	}
	.dot {
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 999px;
		border: 1px solid var(--border);
		flex: none;
	}
	.new {
		margin-top: 0.35rem;
		color: var(--text-soft);
		font-size: var(--fs-200);
		cursor: pointer;
		border-radius: var(--radius-sm);
		padding: 0.1rem 0.2rem;
	}
	.new:hover {
		color: var(--text);
	}
	.new-form {
		margin-top: 0.4rem;
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
	}
	.name {
		width: 100%;
		padding: 0.3rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		color: var(--text);
		font-family: var(--font-ui);
		font-size: var(--fs-200);
	}
	.swatches {
		display: flex;
		gap: 0.3rem;
	}
	.swatch {
		width: 1.1rem;
		height: 1.1rem;
		border-radius: 999px;
		border: 1px solid var(--border);
		cursor: pointer;
	}
	.swatch.selected {
		outline: 2px solid var(--accent);
		outline-offset: 1px;
	}
	.actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.3rem;
	}
	.mini {
		padding: 0.15rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--fill);
		color: var(--text);
		font-size: var(--fs-100);
		cursor: pointer;
	}
	.mini:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}
</style>
