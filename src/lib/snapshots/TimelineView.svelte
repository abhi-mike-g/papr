<script lang="ts">
	// ⇄ Timeline filmstrip (FR-081): versions oldest→newest on a horizontal
	// strip; keyboard-scrubbable (←/→, SCR-08 a11y). Selecting a version +
	// "Compare" opens the diff preloaded with it.
	import type { SnapshotId, SnapshotRecord } from '$lib/shared/types';
	import VersionCard from './VersionCard.svelte';

	let {
		snapshots,
		selectedId,
		onSelect,
		onCompare
	}: {
		/** Newest-first, as listed by the repo; rendered oldest→newest. */
		snapshots: SnapshotRecord[];
		selectedId: SnapshotId | null;
		onSelect: (id: SnapshotId) => void;
		onCompare: (id: SnapshotId) => void;
	} = $props();

	const chronological = $derived([...snapshots].reverse());

	function scrub(event: KeyboardEvent) {
		if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
		if (chronological.length === 0) return;
		event.preventDefault();
		const index = chronological.findIndex((s) => s.id === selectedId);
		const next =
			index === -1
				? chronological.length - 1
				: Math.max(
						0,
						Math.min(chronological.length - 1, index + (event.key === 'ArrowRight' ? 1 : -1))
					);
		onSelect(chronological[next].id);
	}
</script>

<div class="timeline" data-testid="timeline-view">
	{#if snapshots.length === 0}
		<p class="empty">No snapshots yet — take one from the toolbar or inspector.</p>
	{:else}
		<div
			class="strip"
			role="listbox"
			aria-label="Snapshot timeline"
			aria-orientation="horizontal"
			tabindex="0"
			onkeydown={scrub}
		>
			{#each chronological as snapshot, i (snapshot.id)}
				{#if i > 0}<span class="tick" aria-hidden="true">—</span>{/if}
				<div class="frame" role="option" aria-selected={snapshot.id === selectedId}>
					<VersionCard {snapshot} selected={snapshot.id === selectedId} {onSelect} />
				</div>
			{/each}
		</div>
		<div class="bar">
			<button
				type="button"
				class="compare"
				disabled={selectedId === null}
				data-testid="timeline-compare"
				onclick={() => selectedId !== null && onCompare(selectedId)}
			>
				⇄ Compare with current
			</button>
		</div>
	{/if}
</div>

<style>
	.timeline {
		height: 100%;
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 1rem;
		padding: 1rem;
	}
	.empty {
		color: var(--text-soft);
		font-size: var(--fs-200);
		text-align: center;
	}
	.strip {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		overflow-x: auto;
		padding: 0.75rem 0.25rem;
		border-radius: var(--radius);
	}
	.strip:focus-visible {
		outline: 2px solid var(--accent-soft);
		outline-offset: 1px;
	}
	.frame {
		flex: none;
		width: 13rem;
	}
	.tick {
		flex: none;
		color: var(--text-soft);
		font-family: var(--font-mono);
	}
	.bar {
		display: flex;
		justify-content: center;
	}
	.compare {
		padding: 0.35rem 0.8rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--fill);
		color: var(--text);
		font-size: var(--fs-200);
		cursor: pointer;
	}
	.compare:hover:not(:disabled) {
		background: var(--accent-soft);
	}
	.compare:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}
	.compare:focus-visible {
		outline: 2px solid var(--accent-soft);
		outline-offset: 1px;
	}
</style>
