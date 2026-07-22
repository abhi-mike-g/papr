<script lang="ts">
	// One labeled settings row (FR-120): label + description on the left, the
	// control on the right. The control snippet wires `aria-labelledby` to
	// `${id}-label` for an accessible name (NFR-04). `flash` highlights the row
	// a search hit scrolled to.
	import type { Snippet } from 'svelte';

	let {
		id,
		label,
		description = undefined,
		control,
		flash = false
	}: {
		id: string;
		label: string;
		description?: string;
		control: Snippet;
		flash?: boolean;
	} = $props();
</script>

<div {id} class="row" class:flash data-testid={`setting-${id}`}>
	<div class="text">
		<div class="label" id={`${id}-label`}>{label}</div>
		{#if description}<div class="desc">{description}</div>{/if}
	</div>
	<div class="control">{@render control()}</div>
</div>

<style>
	.row {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1.5rem;
		padding: 0.9rem 0;
		border-bottom: 1px solid var(--border);
		scroll-margin-top: 1rem;
	}
	.flash {
		animation: flash 1.4s ease;
	}
	@keyframes flash {
		from {
			background: var(--accent-soft);
		}
		to {
			background: transparent;
		}
	}
	.text {
		min-width: 0;
	}
	.label {
		font-weight: 500;
	}
	.desc {
		margin-top: 0.15rem;
		color: var(--text-soft);
		font-size: var(--fs-200);
		max-width: 34rem;
	}
	.control {
		flex: none;
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
</style>
