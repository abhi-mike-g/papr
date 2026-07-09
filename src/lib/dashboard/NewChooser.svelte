<script lang="ts">
	// CMP-16 +New chooser (SCR-02, FR-001). Overlay offering all five project
	// types — every option is active (DR-009). Selecting one creates the project
	// and routes to its mode; the parent owns creation so this stays presentational.
	import Modal from '$lib/shared/Modal.svelte';
	import { PROJECT_TYPE_META, PROJECT_TYPE_ORDER } from '$lib/shared/project-types';
	import type { ProjectType } from '$lib/shared/types';

	let {
		onChoose,
		onClose,
		busy = false
	}: {
		onChoose: (type: ProjectType) => void;
		onClose: () => void;
		busy?: boolean;
	} = $props();
</script>

<Modal title="New project" {onClose} testid="new-chooser" maxWidth="32rem">
	<h2 class="mb-1 font-bold" style="font-size: var(--fs-500);">New project</h2>
	<p class="mb-4" style="color: var(--text-soft); font-size: var(--fs-200);">
		Pick a type. Everything stays on this machine.
	</p>
	<div class="grid gap-2">
		{#each PROJECT_TYPE_ORDER as type (type)}
			{@const meta = PROJECT_TYPE_META[type]}
			<button
				type="button"
				class="option"
				disabled={busy}
				data-testid={`chooser-${type}`}
				onclick={() => onChoose(type)}
			>
				<span class="glyph" aria-hidden="true">{meta.glyph}</span>
				<span class="text">
					<span class="label">{meta.label}</span>
					<span class="blurb">{meta.blurb}</span>
				</span>
			</button>
		{/each}
	</div>
</Modal>

<style>
	.option {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		width: 100%;
		text-align: left;
		padding: 0.7rem 0.85rem;
		background: var(--bg);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		color: var(--text);
		cursor: pointer;
		transition:
			border-color 0.1s ease,
			background 0.1s ease;
	}
	.option:hover:not(:disabled),
	.option:focus-visible {
		border-color: var(--accent);
		background: var(--accent-soft);
	}
	.option:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.glyph {
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		width: 2.25rem;
		height: 2.25rem;
		border-radius: var(--radius);
		background: var(--fill);
		font-family: var(--font-mono);
		font-size: var(--fs-300);
	}
	.text {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.label {
		font-weight: 700;
		font-size: var(--fs-300);
	}
	.blurb {
		color: var(--text-soft);
		font-size: var(--fs-200);
	}
</style>
