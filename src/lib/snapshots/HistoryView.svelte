<script lang="ts">
	// SCR-08 history (FR-081/082): the ▤ diff / ⇄ timeline switcher (CMP-13)
	// over the active document's snapshots. Compare preloads the diff with the
	// selected version; Revert hands off to the owner (safety snapshot there).
	import SegmentedControl from '$lib/shared/SegmentedControl.svelte';
	import { formatTimestamp } from '$lib/shared/format-time';
	import type { DocumentRecord, SnapshotId, SnapshotRecord } from '$lib/shared/types';
	import DiffView from './DiffView.svelte';
	import TimelineView from './TimelineView.svelte';
	import { contentToLines, diffLines } from './diff';

	let {
		doc,
		snapshots,
		initialId = null,
		onRevert,
		onClose
	}: {
		/** The current document (content freshly read by the owner). */
		doc: DocumentRecord;
		snapshots: SnapshotRecord[];
		/** Version to preload the diff with (FR-081 AC). */
		initialId?: SnapshotId | null;
		onRevert: (id: SnapshotId) => void;
		onClose: () => void;
	} = $props();

	// Intentionally seeded from the prop's initial value: the owner keys this
	// component by the compared version, so a new compare remounts it.
	// svelte-ignore state_referenced_locally
	let mode = $state<'diff' | 'timeline'>(initialId !== null ? 'diff' : 'timeline');
	// svelte-ignore state_referenced_locally
	let selectedId = $state<SnapshotId | null>(initialId);

	const selected = $derived(snapshots.find((s) => s.id === selectedId) ?? null);
	const rows = $derived(
		selected === null
			? []
			: diffLines(contentToLines(selected.content), contentToLines(doc.content))
	);
</script>

<div class="history" data-testid="history-view">
	<header class="head">
		<h3 class="title">History · {doc.title}</h3>
		<SegmentedControl
			label="History view"
			active={mode}
			segments={[
				{ id: 'diff', label: '▤ Diff', title: 'Side-by-side diff' },
				{ id: 'timeline', label: '⇄ Timeline', title: 'Timeline filmstrip' }
			]}
			onSelect={(id) => (mode = id as 'diff' | 'timeline')}
		/>
		<span class="spacer"></span>
		<button
			type="button"
			class="mini"
			disabled={selected === null}
			data-testid="history-revert"
			onclick={() => selected !== null && onRevert(selected.id)}
		>
			Revert to this version
		</button>
		<button
			type="button"
			class="mini"
			aria-label="Close history"
			data-testid="history-close"
			onclick={onClose}
		>
			✕
		</button>
	</header>
	<div class="body">
		{#if mode === 'diff'}
			{#if selected === null}
				<p class="hint" data-testid="diff-unselected">
					Select a version in the timeline (or the inspector) and compare to see the diff.
				</p>
			{:else}
				<DiffView {rows} leftTitle={`Snapshot · ${formatTimestamp(selected.createdAt)}`} />
			{/if}
		{:else}
			<TimelineView
				{snapshots}
				{selectedId}
				onSelect={(id) => (selectedId = id)}
				onCompare={() => (mode = 'diff')}
			/>
		{/if}
	</div>
</div>

<style>
	.history {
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
	.title {
		font-size: var(--fs-300);
		font-weight: 700;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.spacer {
		flex: 1;
	}
	.mini {
		padding: 0.25rem 0.6rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--fill);
		color: var(--text);
		font-size: var(--fs-200);
		cursor: pointer;
		white-space: nowrap;
	}
	.mini:hover:not(:disabled) {
		background: var(--accent-soft);
	}
	.mini:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}
	.mini:focus-visible {
		outline: 2px solid var(--accent-soft);
		outline-offset: 1px;
	}
	.body {
		flex: 1;
		min-height: 0;
		overflow: auto;
	}
	.hint {
		padding: 1.5rem;
		color: var(--text-soft);
		font-size: var(--fs-200);
	}
</style>
