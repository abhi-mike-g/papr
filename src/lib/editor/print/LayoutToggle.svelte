<script lang="ts">
	// CMP-21 (FR-035, INT-10): continuous ⇄ print layout, plus the per-project
	// page setup that both this preview and PDF export read. Note + book only —
	// typeset modes already have a real paginated preview (SCR-05) and a diagram
	// has no document, the same scoping rule as the font picker (FR-034).
	import SegmentedControl from '$lib/shared/SegmentedControl.svelte';
	import PageSetupMenu from './PageSetupMenu.svelte';
	import type { LayoutView } from './layout-view';
	import type { PageSetup } from './page-setup';

	let {
		view,
		setup,
		onSetView,
		onSetupChange
	}: {
		view: LayoutView;
		setup: PageSetup;
		onSetView: (view: LayoutView) => void;
		onSetupChange: (setup: PageSetup) => void;
	} = $props();
</script>

<div class="wrap" data-testid="layout-toggle">
	<SegmentedControl
		label="Document layout"
		active={view}
		segments={[
			{ id: 'continuous', label: '▤ Continuous', title: 'Continuous scrolling page (editing)' },
			{ id: 'print', label: '▥ Print layout', title: 'Paginated preview (read-only)' }
		]}
		onSelect={(id) => onSetView(id as LayoutView)}
	/>
	<PageSetupMenu {setup} onChange={onSetupChange} />
</div>

<style>
	.wrap {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
</style>
