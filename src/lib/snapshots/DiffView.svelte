<script lang="ts">
	// ▤ Side-by-side text diff (FR-081): snapshot on the left, current document
	// on the right; removed/added lines highlighted AND marked with −/+ gutters
	// (never color alone, NFR-04). Regions labeled for AT (SCR-08 a11y).
	import type { DiffRow } from './diff';

	let {
		rows,
		leftTitle,
		rightTitle = 'Current'
	}: {
		rows: DiffRow[];
		leftTitle: string;
		rightTitle?: string;
	} = $props();

	const changed = $derived(rows.some((row) => row.kind === 'changed'));
</script>

<div class="diff" role="region" aria-label="Snapshot comparison" data-testid="diff-view">
	<div class="col-head" aria-hidden="true">
		<span class="head-cell">{leftTitle}</span>
		<span class="head-cell">{rightTitle}</span>
	</div>
	{#if !changed}
		<p class="same-note" data-testid="diff-empty">
			No differences — the document matches this snapshot.
		</p>
	{/if}
	<div class="rows">
		{#each rows as row, i (i)}
			<div class="row">
				<div
					class="cell"
					class:removed={row.kind === 'changed' && row.left !== null}
					class:absent={row.left === null}
					aria-label={row.kind === 'changed' && row.left !== null ? 'Removed' : undefined}
					data-kind={row.kind === 'changed' && row.left !== null ? 'removed' : 'same'}
				>
					<span class="gutter" aria-hidden="true"
						>{row.kind === 'changed' && row.left !== null ? '−' : ''}</span
					>
					<span class="text">{row.left ?? ''}</span>
				</div>
				<div
					class="cell"
					class:added={row.kind === 'changed' && row.right !== null}
					class:absent={row.right === null}
					aria-label={row.kind === 'changed' && row.right !== null ? 'Added' : undefined}
					data-kind={row.kind === 'changed' && row.right !== null ? 'added' : 'same'}
				>
					<span class="gutter" aria-hidden="true"
						>{row.kind === 'changed' && row.right !== null ? '+' : ''}</span
					>
					<span class="text">{row.right ?? ''}</span>
				</div>
			</div>
		{/each}
	</div>
</div>

<style>
	.diff {
		height: 100%;
		display: flex;
		flex-direction: column;
		overflow: auto;
		padding: 1rem;
	}
	.col-head,
	.row {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.5rem;
	}
	.col-head {
		margin-bottom: 0.4rem;
	}
	.head-cell {
		color: var(--text-soft);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
		text-transform: uppercase;
		letter-spacing: 0.08em;
	}
	.same-note {
		color: var(--text-soft);
		font-size: var(--fs-200);
		margin-bottom: 0.5rem;
	}
	.rows {
		display: flex;
		flex-direction: column;
	}
	.cell {
		display: flex;
		gap: 0.4rem;
		padding: 0.1rem 0.4rem;
		border-radius: var(--radius-sm);
		font-size: var(--fs-200);
		line-height: var(--lh-normal);
		min-height: 1.4em;
		overflow-wrap: anywhere;
	}
	.cell.removed {
		background: color-mix(in srgb, var(--status-todo) 14%, transparent);
	}
	.cell.added {
		background: color-mix(in srgb, var(--status-complete) 16%, transparent);
	}
	.cell.absent {
		opacity: 0.35;
	}
	.gutter {
		flex: none;
		width: 0.8em;
		color: var(--text-soft);
		font-family: var(--font-mono);
	}
	.text {
		white-space: pre-wrap;
	}
</style>
