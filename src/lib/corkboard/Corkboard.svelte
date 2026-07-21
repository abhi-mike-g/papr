<script lang="ts">
	// SCR-10 corkboard: three genuine lenses (⊞ order / ✱ relationships /
	// ☰ progress) over ONE shared card model — the book's documents in
	// manuscript order (FR-070, INT-05). Lens swap re-renders the same data;
	// every mutation flows through the owner so binder/inspector stay in sync
	// (FR-074).
	import SegmentedControl from '$lib/shared/SegmentedControl.svelte';
	import type { DocStatus, DocumentId, DocumentRecord, ProjectLabel } from '$lib/shared/types';
	import GridLens from './GridLens.svelte';
	import FreeformLens from './FreeformLens.svelte';
	import LanesLens from './LanesLens.svelte';
	import { manuscriptOrder, type CardPosition } from './cards';
	import type { CorkboardLens } from './types';

	let {
		docs,
		labels,
		activeId,
		onSelect,
		onOpen,
		onCycleStatus,
		onSetStatus,
		onSetPosition,
		onAdd
	}: {
		docs: DocumentRecord[];
		labels: ProjectLabel[];
		activeId: DocumentId | null;
		onSelect: (id: DocumentId) => void;
		onOpen: (id: DocumentId) => void;
		onCycleStatus: (id: DocumentId, next: DocStatus) => void;
		onSetStatus: (id: DocumentId, status: DocStatus) => void;
		onSetPosition: (id: DocumentId, position: CardPosition) => void;
		onAdd: () => void;
	} = $props();

	let lens = $state<CorkboardLens>('grid');
	const cards = $derived(manuscriptOrder(docs));
	const shared = $derived({ cards, labels, activeId, onSelect, onOpen, onCycleStatus });
</script>

<div class="corkboard" data-testid="corkboard">
	<header class="head">
		<SegmentedControl
			label="Corkboard lens"
			active={lens}
			segments={[
				{ id: 'grid', label: '⊞ Grid', title: 'Grid — manuscript order' },
				{ id: 'freeform', label: '✱ Freeform', title: 'Freeform — plot board' },
				{ id: 'lanes', label: '☰ Lanes', title: 'Lanes — progress' }
			]}
			onSelect={(id) => (lens = id as CorkboardLens)}
		/>
		<span class="count">{cards.length} {cards.length === 1 ? 'card' : 'cards'}</span>
	</header>
	<div class="body">
		{#if lens === 'grid'}
			<GridLens {...shared} {onAdd} />
		{:else if lens === 'freeform'}
			<FreeformLens {...shared} {onSetPosition} />
		{:else}
			<LanesLens {...shared} {onSetStatus} />
		{/if}
	</div>
</div>

<style>
	.corkboard {
		display: flex;
		flex-direction: column;
		height: 100%;
	}
	.head {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.5rem 1rem;
		border-bottom: 1px solid var(--border);
		background: var(--surface);
	}
	.count {
		margin-left: auto;
		color: var(--text-soft);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
	}
	.body {
		flex: 1;
		min-height: 0;
		overflow: auto;
	}
</style>
