<script lang="ts">
	// CMP-08 corkboard card: title, synopsis, label color chip (project label
	// model), status chip. One component for all three lenses; drag behaviour
	// lives in the lens, which drives the dragging/drop-target states.
	import type { Snippet } from 'svelte';
	import StatusChip from '$lib/shared/StatusChip.svelte';
	import { LABEL_COLOR_META } from '$lib/shared/labels';
	import type { DocStatus, DocumentId, DocumentRecord, ProjectLabel } from '$lib/shared/types';

	let {
		doc,
		label = undefined,
		selected = false,
		dragging = false,
		dropTarget = false,
		onSelect,
		onOpen,
		onCycleStatus,
		onMoveKey = undefined,
		actions = undefined
	}: {
		doc: DocumentRecord;
		/** Resolved project label for `doc.label`, when set. */
		label?: ProjectLabel;
		selected?: boolean;
		dragging?: boolean;
		dropTarget?: boolean;
		onSelect: (id: DocumentId) => void;
		onOpen: (id: DocumentId) => void;
		onCycleStatus: (id: DocumentId, next: DocStatus) => void;
		/** Freeform keyboard movement (NFR-04): called with an arrow-key delta. */
		onMoveKey?: (dx: number, dy: number) => void;
		/** Lens extras rendered in the footer (e.g. lane ‹ › movers). */
		actions?: Snippet<[DocumentRecord]>;
	} = $props();

	const ARROWS: Record<string, [number, number]> = {
		ArrowLeft: [-1, 0],
		ArrowRight: [1, 0],
		ArrowUp: [0, -1],
		ArrowDown: [0, 1]
	};

	function onKeydown(event: KeyboardEvent) {
		// Keys pressed on a control INSIDE the card (status chip, lane ‹ › movers)
		// bubble up here. Handling them would open the document — and cancel the
		// button's own activation — instead of moving the card, which breaks the
		// lanes' keyboard alternative to drag (NFR-04).
		if (event.target !== event.currentTarget) return;
		if (event.key === 'Enter') {
			event.preventDefault();
			onOpen(doc.id);
		} else if (event.key === ' ') {
			event.preventDefault();
			onSelect(doc.id);
		} else if (onMoveKey && event.key in ARROWS) {
			event.preventDefault();
			const [dx, dy] = ARROWS[event.key];
			onMoveKey(dx, dy);
		}
	}
</script>

<div
	class="card"
	class:selected
	class:dragging
	class:drop-target={dropTarget}
	role="button"
	tabindex="0"
	aria-label={doc.title}
	aria-pressed={selected}
	title={`${doc.title} — double-click (or Enter) opens in the editor`}
	data-doc-id={doc.id}
	data-testid="corkboard-card"
	onclick={() => onSelect(doc.id)}
	ondblclick={() => onOpen(doc.id)}
	onkeydown={onKeydown}
>
	<h4 class="title">{doc.title}</h4>
	<p class="synopsis" class:empty={doc.synopsis === ''}>
		{doc.synopsis === '' ? 'No synopsis' : doc.synopsis}
	</p>
	<div class="footer">
		{#if label}
			<span class="label-chip" data-testid="card-label" title={`Label: ${label.name}`}>
				<span
					class="dot"
					style="background: {LABEL_COLOR_META[label.color].token};"
					aria-hidden="true"
				></span>
				<span class="label-name">{label.name}</span>
			</span>
		{/if}
		<span class="spacer"></span>
		<StatusChip compact status={doc.status} onCycle={(next) => onCycleStatus(doc.id, next)} />
		{#if actions}{@render actions(doc)}{/if}
	</div>
</div>

<style>
	.card {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		height: 100%;
		padding: 0.55rem 0.65rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		box-shadow: var(--shadow-1);
		text-align: left;
		cursor: pointer;
		transition:
			box-shadow 0.15s ease,
			border-color 0.15s ease;
	}
	.card:hover {
		border-color: var(--text-soft);
	}
	.card:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 1px;
	}
	.card.selected {
		border-color: var(--accent);
		box-shadow: 0 0 0 2px var(--accent-soft);
	}
	.card.dragging {
		box-shadow: var(--shadow-2);
		opacity: 0.9;
		cursor: grabbing;
	}
	.card.drop-target {
		outline: 2px dashed var(--accent);
		outline-offset: 2px;
	}
	.title {
		font-weight: 700;
		font-size: var(--fs-200);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.synopsis {
		flex: 1;
		min-height: 0;
		overflow: hidden;
		color: var(--text-soft);
		font-size: var(--fs-100);
		line-height: var(--lh-normal);
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
	}
	.synopsis.empty {
		font-style: italic;
		opacity: 0.7;
	}
	.footer {
		display: flex;
		align-items: center;
		gap: 0.3rem;
		min-width: 0;
	}
	.label-chip {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		min-width: 0;
		color: var(--text-soft);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
	}
	.label-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.dot {
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 999px;
		border: 1px solid var(--border);
		flex: none;
	}
	.spacer {
		flex: 1;
	}
</style>
