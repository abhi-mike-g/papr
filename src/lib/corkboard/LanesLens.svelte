<script lang="ts">
	// ☰ Lanes lens (FR-073): four status lanes; ‹ › (and drag between lanes)
	// move a card across todo / drafting / needs-edit / complete, updating the
	// document's status through the owner. Buttons are the keyboard-operable
	// alternative to the drag (NFR-04).
	import { dndzone, TRIGGERS, type DndEvent } from 'svelte-dnd-action';
	import CorkboardCard from './CorkboardCard.svelte';
	import { labelById } from '$lib/shared/labels';
	import { STATUS_META, STATUS_ORDER } from '$lib/shared/status';
	import type { DocStatus, DocumentId, DocumentRecord, ProjectLabel } from '$lib/shared/types';
	import type { CardCallbacks } from './types';

	let {
		cards,
		labels,
		activeId,
		onSelect,
		onOpen,
		onCycleStatus,
		onSetStatus
	}: {
		cards: DocumentRecord[];
		labels: ProjectLabel[];
		activeId: DocumentId | null;
		onSetStatus: (id: DocumentId, status: DocStatus) => void;
	} & CardCallbacks = $props();

	const emptyLanes = (): Record<DocStatus, DocumentRecord[]> => ({
		todo: [],
		drafting: [],
		'needs-edit': [],
		complete: []
	});

	// Local lane copies for dnd live feedback; resynced from `cards` (the shared
	// model) whenever it changes — a cross-lane drop mutates status upstream,
	// which flows back here (FR-074).
	let lanes = $state(emptyLanes());
	$effect(() => {
		const next = emptyLanes();
		for (const doc of cards) next[doc.status].push(doc);
		lanes = next;
	});

	function syncFromCards() {
		const next = emptyLanes();
		for (const doc of cards) next[doc.status].push(doc);
		lanes = next;
	}

	function handleConsider(status: DocStatus, event: CustomEvent<DndEvent<DocumentRecord>>) {
		lanes = { ...lanes, [status]: event.detail.items };
	}

	function handleFinalize(status: DocStatus, event: CustomEvent<DndEvent<DocumentRecord>>) {
		lanes = { ...lanes, [status]: event.detail.items };
		if (event.detail.info.trigger !== TRIGGERS.DROPPED_INTO_ZONE) return;
		const id = event.detail.info.id as DocumentId;
		const doc = cards.find((d) => d.id === id);
		if (doc && doc.status !== status) onSetStatus(id, status);
		// Same-lane drop: order within a lane is manuscript order — snap back.
		else syncFromCards();
	}

	// Enter opens / Space selects a focused card, as in the other lenses. Claimed
	// in the CAPTURE phase because svelte-dnd-action binds those same keys on
	// every lane item ("start a keyboard drag") and stops the event there —
	// before the card's own key handler can run. The ‹ › movers are this lens's
	// keyboard way to change lanes, so nothing is lost. Only the CARD counts: a
	// control inside it (status chip, the movers) keeps its own keys (NFR-04).
	function onCardKey(event: KeyboardEvent) {
		if (event.key !== 'Enter' && event.key !== ' ') return;
		const card = event.target;
		if (!(card instanceof HTMLElement) || card.getAttribute('role') !== 'button') return;
		const id = card.dataset.docId as DocumentId | undefined;
		if (!id) return;
		event.preventDefault();
		event.stopPropagation();
		if (event.key === 'Enter') onOpen(id);
		else onSelect(id);
	}
	function move(doc: DocumentRecord, delta: -1 | 1) {
		const index = STATUS_ORDER.indexOf(doc.status) + delta;
		if (index < 0 || index >= STATUS_ORDER.length) return;
		onSetStatus(doc.id, STATUS_ORDER[index]);
	}
</script>

{#snippet laneActions(doc: DocumentRecord)}
	{@const index = STATUS_ORDER.indexOf(doc.status)}
	<button
		type="button"
		class="arrow"
		disabled={index === 0}
		aria-label={`Move ${doc.title} to the previous lane`}
		title={index > 0 ? `Move to ${STATUS_META[STATUS_ORDER[index - 1]].label}` : undefined}
		data-testid="lane-move-prev"
		onclick={(e) => {
			e.stopPropagation();
			move(doc, -1);
		}}
	>
		‹
	</button>
	<button
		type="button"
		class="arrow"
		disabled={index === STATUS_ORDER.length - 1}
		aria-label={`Move ${doc.title} to the next lane`}
		title={index < STATUS_ORDER.length - 1
			? `Move to ${STATUS_META[STATUS_ORDER[index + 1]].label}`
			: undefined}
		data-testid="lane-move-next"
		onclick={(e) => {
			e.stopPropagation();
			move(doc, 1);
		}}
	>
		›
	</button>
{/snippet}

<div class="lanes" data-testid="lens-lanes" onkeydowncapture={onCardKey}>
	{#each STATUS_ORDER as status (status)}
		<section
			class="lane"
			aria-label={`${STATUS_META[status].label} lane`}
			data-testid={`lane-${status}`}
		>
			<header class="lane-head">
				<span class="dot" style="background: {STATUS_META[status].token};" aria-hidden="true"
				></span>
				<span class="lane-title">{STATUS_META[status].label}</span>
				<span class="count">{lanes[status].length}</span>
			</header>
			<ul
				class="lane-cards"
				use:dndzone={{
					items: lanes[status],
					type: 'corkboard-lane',
					dropTargetStyle: {
						outline: '2px dashed var(--accent)',
						borderRadius: 'var(--radius)'
					}
				}}
				onconsider={(e) => handleConsider(status, e)}
				onfinalize={(e) => handleFinalize(status, e)}
			>
				{#each lanes[status] as doc (doc.id)}
					<li class="lane-item">
						<CorkboardCard
							{doc}
							label={labelById(labels, doc.label)}
							selected={doc.id === activeId}
							{onSelect}
							{onOpen}
							{onCycleStatus}
							actions={laneActions}
						/>
					</li>
				{/each}
			</ul>
		</section>
	{/each}
</div>

<style>
	.lanes {
		display: grid;
		grid-template-columns: repeat(4, minmax(170px, 1fr));
		gap: 0.75rem;
		height: 100%;
		padding: 1rem;
	}
	.lane {
		display: flex;
		flex-direction: column;
		min-height: 0;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--fill);
	}
	.lane-head {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.4rem 0.55rem;
		border-bottom: 1px solid var(--border);
	}
	.lane-title {
		font-size: var(--fs-200);
		font-weight: 700;
	}
	.dot {
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 999px;
		flex: none;
	}
	.count {
		margin-left: auto;
		color: var(--text-soft);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
	}
	.lane-cards {
		flex: 1;
		min-height: 2rem;
		overflow-y: auto;
		list-style: none;
		margin: 0;
		padding: 0.5rem;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.lane-item {
		min-height: 6.5rem;
	}
	.arrow {
		flex: none;
		width: 1.15rem;
		height: 1.15rem;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--fill);
		color: var(--text);
		cursor: pointer;
	}
	.arrow:hover:not(:disabled) {
		background: var(--accent-soft);
	}
	.arrow:disabled {
		opacity: 0.35;
		cursor: not-allowed;
	}
	.arrow:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 1px;
	}
</style>
