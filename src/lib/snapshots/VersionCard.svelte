<script lang="ts">
	// CMP-15 version card: timestamp (mono), optional label, textual thumbnail
	// (first-line excerpt). Selectable for compare (FR-081).
	import { formatTimestamp } from '$lib/shared/format-time';
	import type { SnapshotRecord } from '$lib/shared/types';
	import { snapshotExcerpt } from './diff';

	let {
		snapshot,
		selected = false,
		onSelect
	}: {
		snapshot: SnapshotRecord;
		selected?: boolean;
		onSelect: (id: SnapshotRecord['id']) => void;
	} = $props();
</script>

<button
	type="button"
	class="version"
	class:selected
	aria-pressed={selected}
	data-testid="version-card"
	onclick={() => onSelect(snapshot.id)}
>
	<span class="time">{formatTimestamp(snapshot.createdAt)}</span>
	{#if snapshot.label !== null}
		<span class="label" data-testid="version-label">{snapshot.label}</span>
	{/if}
	<span class="excerpt">{snapshotExcerpt(snapshot.content)}</span>
</button>

<style>
	.version {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: 0.15rem;
		width: 100%;
		padding: 0.4rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		text-align: left;
		cursor: pointer;
	}
	.version:hover {
		background: var(--fill);
	}
	.version:focus-visible {
		outline: 2px solid var(--accent-soft);
		outline-offset: 1px;
	}
	.version.selected {
		border-color: var(--accent);
		box-shadow: 0 0 0 2px var(--accent-soft);
	}
	.time {
		color: var(--text);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
	}
	.label {
		align-self: flex-start;
		padding: 0 0.4rem;
		border-radius: 999px;
		background: var(--fill);
		border: 1px solid var(--border);
		color: var(--text-soft);
		font-size: var(--fs-100);
	}
	.excerpt {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--text-soft);
		font-size: var(--fs-100);
	}
</style>
