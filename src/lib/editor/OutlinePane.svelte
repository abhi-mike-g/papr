<script lang="ts">
	// CMP-02 outline sidebar for the plain note (FR-012, SCR-03): auto-built
	// from headings, live-updated by the editor; clicking scrolls the heading
	// into view (INT-09).
	import type { OutlineEntry } from './outline';

	let {
		entries,
		onSelect
	}: {
		entries: OutlineEntry[];
		onSelect: (entry: OutlineEntry) => void;
	} = $props();
</script>

<nav class="flex min-h-0 grow flex-col" aria-label="Document outline" data-testid="outline-pane">
	<h2
		class="px-3 pt-3 pb-1"
		style="color: var(--text-soft); font-family: var(--font-mono); font-size: var(--fs-100); text-transform: uppercase; letter-spacing: 0.08em;"
	>
		Outline
	</h2>
	{#if entries.length === 0}
		<p class="px-3 py-2" style="color: var(--text-soft); font-size: var(--fs-200);">
			No headings yet. Add a heading and it appears here.
		</p>
	{:else}
		<ul class="overflow-auto px-1 pb-8">
			{#each entries as entry (entry.index)}
				<li>
					<button
						type="button"
						class="entry"
						style="padding-left: {0.5 + (entry.level - 1) * 0.75}rem;"
						data-testid="outline-entry"
						onclick={() => onSelect(entry)}
					>
						{entry.text === '' ? '(untitled heading)' : entry.text}
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</nav>

<style>
	.entry {
		display: block;
		width: 100%;
		text-align: left;
		padding: 0.25rem 0.5rem;
		border-radius: var(--radius-sm);
		color: var(--text);
		font-size: var(--fs-200);
		line-height: var(--lh-normal);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		cursor: pointer;
	}
	.entry:hover,
	.entry:focus-visible {
		background: var(--accent-soft);
	}
</style>
