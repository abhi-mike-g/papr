<script lang="ts">
	// ⊞ Grid lens (FR-071): cards in manuscript (tree) order; the chip cycles
	// status like everywhere else (INT-04). "+ New card" adds a document (FR-074).
	import CorkboardCard from './CorkboardCard.svelte';
	import { labelById } from '$lib/shared/labels';
	import type { DocumentId, DocumentRecord, ProjectLabel } from '$lib/shared/types';
	import type { CardCallbacks } from './types';

	let {
		cards,
		labels,
		activeId,
		onSelect,
		onOpen,
		onCycleStatus,
		onAdd
	}: {
		cards: DocumentRecord[];
		labels: ProjectLabel[];
		activeId: DocumentId | null;
		onAdd: () => void;
	} & CardCallbacks = $props();
</script>

<div class="grid" data-testid="lens-grid">
	{#each cards as doc (doc.id)}
		<div class="cell">
			<CorkboardCard
				{doc}
				label={labelById(labels, doc.label)}
				selected={doc.id === activeId}
				{onSelect}
				{onOpen}
				{onCycleStatus}
			/>
		</div>
	{/each}
	<button type="button" class="add" data-testid="corkboard-add" onclick={onAdd}>
		+ New card
	</button>
</div>

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
		gap: 0.9rem;
		align-items: stretch;
		padding: 1rem;
	}
	.cell {
		min-height: 7.5rem;
	}
	.add {
		min-height: 7.5rem;
		border: 1px dashed var(--border);
		border-radius: var(--radius);
		color: var(--text-soft);
		font-size: var(--fs-200);
		cursor: pointer;
		background: none;
	}
	.add:hover {
		border-color: var(--accent);
		color: var(--text);
	}
	.add:focus-visible {
		outline: 2px solid var(--accent-soft);
		outline-offset: 1px;
	}
</style>
