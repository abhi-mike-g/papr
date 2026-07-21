<script lang="ts">
	// ✱ Freeform lens (FR-072): drag cards to arbitrary positions (persisted per
	// document via the owner's onSetPosition → documents.metadata); dashed
	// connector lines between sequential documents follow the cards live.
	// Keyboard alternative (NFR-04): a focused card moves with the arrow keys.
	import { SvelteMap } from 'svelte/reactivity';
	import CorkboardCard from './CorkboardCard.svelte';
	import { labelById } from '$lib/shared/labels';
	import type { DocumentId, DocumentRecord, ProjectLabel } from '$lib/shared/types';
	import { CARD_H, CARD_W, canvasSize, positionOf, type CardPosition } from './cards';
	import type { CardCallbacks } from './types';

	let {
		cards,
		labels,
		activeId,
		onSelect,
		onOpen,
		onCycleStatus,
		onSetPosition
	}: {
		cards: DocumentRecord[];
		labels: ProjectLabel[];
		activeId: DocumentId | null;
		onSetPosition: (id: DocumentId, position: CardPosition) => void;
	} & CardCallbacks = $props();

	let canvasEl: HTMLDivElement;

	// Optimistic positions: keeps a just-dropped card in place while the
	// persisted record round-trips; values always equal what was persisted.
	const overrides = new SvelteMap<DocumentId, CardPosition>();
	let drag = $state<{ id: DocumentId; dx: number; dy: number } | null>(null);
	let dragPos = $state<CardPosition | null>(null);

	const positions = $derived(
		cards.map((doc, index) => {
			if (drag !== null && dragPos !== null && drag.id === doc.id) return dragPos;
			return overrides.get(doc.id) ?? positionOf(doc, index);
		})
	);
	const size = $derived(canvasSize(positions));
	/** Dashed connectors between sequential documents — they follow the cards. */
	const connectors = $derived(
		positions.slice(0, -1).map((from, i) => ({
			x1: from.x + CARD_W / 2,
			y1: from.y + CARD_H / 2,
			x2: positions[i + 1].x + CARD_W / 2,
			y2: positions[i + 1].y + CARD_H / 2
		}))
	);

	function canvasPoint(event: PointerEvent): CardPosition {
		const rect = canvasEl.getBoundingClientRect();
		return { x: event.clientX - rect.left, y: event.clientY - rect.top };
	}

	function onPointerDown(event: PointerEvent, doc: DocumentRecord, index: number) {
		if (event.button !== 0) return;
		// Chips and footer buttons own their own clicks.
		if ((event.target as Element).closest('button')) return;
		const point = canvasPoint(event);
		const pos = positions[index];
		drag = { id: doc.id, dx: point.x - pos.x, dy: point.y - pos.y };
		dragPos = pos;
		(event.currentTarget as Element).setPointerCapture(event.pointerId);
	}

	function onPointerMove(event: PointerEvent) {
		if (drag === null) return;
		const point = canvasPoint(event);
		dragPos = { x: Math.max(0, point.x - drag.dx), y: Math.max(0, point.y - drag.dy) };
	}

	function onPointerUp() {
		if (drag === null || dragPos === null) return;
		const { id } = drag;
		// Plain copy — the $state proxy must not reach the persistence layer.
		const pos = { x: dragPos.x, y: dragPos.y };
		overrides.set(id, pos);
		drag = null;
		dragPos = null;
		onSetPosition(id, pos);
	}

	// Keyboard moves persist on a short debounce so holding an arrow key doesn't
	// write every repeat.
	const KEY_STEP = 16;
	let pending: { id: DocumentId; pos: CardPosition } | null = null;
	let timer: ReturnType<typeof setTimeout> | null = null;

	function flushPersist() {
		if (timer !== null) clearTimeout(timer);
		timer = null;
		if (pending === null) return;
		const { id, pos } = pending;
		pending = null;
		onSetPosition(id, pos);
	}

	function moveByKey(doc: DocumentRecord, index: number, dx: number, dy: number) {
		const current = overrides.get(doc.id) ?? positionOf(doc, index);
		const next = {
			x: Math.max(0, current.x + dx * KEY_STEP),
			y: Math.max(0, current.y + dy * KEY_STEP)
		};
		overrides.set(doc.id, next);
		if (pending !== null && pending.id !== doc.id) flushPersist();
		pending = { id: doc.id, pos: next };
		if (timer !== null) clearTimeout(timer);
		timer = setTimeout(flushPersist, 300);
	}

	$effect(() => () => flushPersist());
</script>

<div class="viewport" data-testid="lens-freeform">
	<div class="canvas" bind:this={canvasEl} style="width: {size.width}px; height: {size.height}px;">
		<svg class="connectors" width={size.width} height={size.height} aria-hidden="true">
			{#each connectors as line, i (i)}
				<line x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} data-testid="connector" />
			{/each}
		</svg>
		{#each cards as doc, index (doc.id)}
			<div
				class="slot"
				role="presentation"
				data-testid="freeform-slot"
				data-doc-id={doc.id}
				style="left: {positions[index].x}px; top: {positions[index]
					.y}px; width: {CARD_W}px; height: {CARD_H}px;"
				onpointerdown={(e) => onPointerDown(e, doc, index)}
				onpointermove={onPointerMove}
				onpointerup={onPointerUp}
				onpointercancel={() => {
					drag = null;
					dragPos = null;
				}}
			>
				<CorkboardCard
					{doc}
					label={labelById(labels, doc.label)}
					selected={doc.id === activeId}
					dragging={drag?.id === doc.id}
					{onSelect}
					{onOpen}
					{onCycleStatus}
					onMoveKey={(dx, dy) => moveByKey(doc, index, dx, dy)}
				/>
			</div>
		{/each}
	</div>
</div>

<style>
	.viewport {
		height: 100%;
		overflow: auto;
	}
	.canvas {
		position: relative;
		min-width: 100%;
		min-height: 100%;
	}
	.connectors {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}
	.connectors line {
		stroke: var(--text-soft);
		stroke-width: 1.5;
		stroke-dasharray: 6 4;
		opacity: 0.55;
	}
	.slot {
		position: absolute;
		touch-action: none;
	}
</style>
