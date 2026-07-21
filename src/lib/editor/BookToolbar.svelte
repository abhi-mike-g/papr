<script lang="ts">
	// Book toolbar extras (SCR-04/10/08): the editor ⇄ corkboard view toggle
	// (FR-070) and Take Snapshot (FR-080). History is entered via compare and
	// counts as the editor side of the toggle.
	import SegmentedControl from '$lib/shared/SegmentedControl.svelte';

	let {
		view,
		onSetView,
		onTakeSnapshot,
		snapshotDisabled = false
	}: {
		view: 'editor' | 'corkboard' | 'history';
		onSetView: (view: 'editor' | 'corkboard') => void;
		onTakeSnapshot: () => void;
		snapshotDisabled?: boolean;
	} = $props();
</script>

<div class="flex items-center gap-2">
	<button
		type="button"
		class="snapshot"
		disabled={snapshotDisabled}
		aria-label="Take snapshot"
		title="Take a snapshot of the active document"
		data-testid="take-snapshot"
		onclick={onTakeSnapshot}
	>
		⎘ Snapshot
	</button>
	<SegmentedControl
		label="Book view"
		active={view === 'corkboard' ? 'corkboard' : 'editor'}
		segments={[
			{ id: 'editor', label: '✎ Editor' },
			{ id: 'corkboard', label: '⊞ Corkboard' }
		]}
		onSelect={(id) => onSetView(id as 'editor' | 'corkboard')}
	/>
</div>

<style>
	.snapshot {
		padding: 0.2rem 0.6rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--fill);
		color: var(--text);
		font-size: var(--fs-200);
		cursor: pointer;
		white-space: nowrap;
	}
	.snapshot:hover:not(:disabled) {
		background: var(--accent-soft);
	}
	.snapshot:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}
	.snapshot:focus-visible {
		outline: 2px solid var(--accent-soft);
		outline-offset: 1px;
	}
</style>
