<script lang="ts">
	// Inspector snapshots section (FR-080/081, SCR-08 entry): take a snapshot
	// with an optional label, list version cards (CMP-15), and launch
	// compare/revert for the selected version.
	import type { SnapshotId, SnapshotRecord } from '$lib/shared/types';
	import VersionCard from './VersionCard.svelte';

	let {
		snapshots,
		onTake,
		onCompare,
		onRevert
	}: {
		snapshots: SnapshotRecord[];
		onTake: (label: string | null) => void;
		onCompare: (id: SnapshotId) => void;
		onRevert: (id: SnapshotId) => void;
	} = $props();

	let labelDraft = $state('');
	let selectedId = $state<SnapshotId | null>(null);

	// A deleted/foreign selection must not keep the action row alive.
	const selected = $derived(snapshots.find((s) => s.id === selectedId) ?? null);

	function take() {
		const label = labelDraft.trim();
		onTake(label === '' ? null : label);
		labelDraft = '';
	}
</script>

<div class="take">
	<input
		class="label-input"
		type="text"
		placeholder="Label (optional)"
		aria-label="Snapshot label"
		data-testid="snapshot-label-input"
		bind:value={labelDraft}
		onkeydown={(e) => {
			if (e.key === 'Enter') take();
		}}
	/>
	<button type="button" class="mini" data-testid="snapshot-take" onclick={take}>
		Take snapshot
	</button>
</div>

{#if snapshots.length === 0}
	<p class="empty" data-testid="snapshots-empty">
		No snapshots yet. Versions of this document will appear here.
	</p>
{:else}
	<ul class="list" data-testid="snapshot-list">
		{#each snapshots as snapshot (snapshot.id)}
			<li>
				<VersionCard
					{snapshot}
					selected={snapshot.id === selectedId}
					onSelect={(id) => (selectedId = selectedId === id ? null : id)}
				/>
			</li>
		{/each}
	</ul>
	{#if selected}
		<div class="actions">
			<button
				type="button"
				class="mini"
				data-testid="snapshot-compare"
				onclick={() => onCompare(selected.id)}
			>
				⇄ Compare
			</button>
			<button
				type="button"
				class="mini"
				data-testid="snapshot-revert"
				onclick={() => onRevert(selected.id)}
			>
				Revert
			</button>
		</div>
	{/if}
{/if}

<style>
	.take {
		display: flex;
		gap: 0.3rem;
		margin-bottom: 0.5rem;
	}
	.label-input {
		flex: 1;
		min-width: 0;
		padding: 0.25rem 0.45rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		color: var(--text);
		font-family: var(--font-ui);
		font-size: var(--fs-100);
	}
	.mini {
		padding: 0.2rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--fill);
		color: var(--text);
		font-size: var(--fs-100);
		cursor: pointer;
		white-space: nowrap;
	}
	.mini:hover {
		background: var(--accent-soft);
	}
	.mini:focus-visible {
		outline: 2px solid var(--accent-soft);
		outline-offset: 1px;
	}
	.empty {
		color: var(--text-soft);
		font-size: var(--fs-200);
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		max-height: 16rem;
		overflow-y: auto;
	}
	.actions {
		display: flex;
		gap: 0.3rem;
		margin-top: 0.4rem;
	}
</style>
