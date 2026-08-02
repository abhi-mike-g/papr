<script lang="ts">
	// CMP-21 (FR-035, INT-10): continuous ⇄ print layout, plus the per-project
	// page setup that the page column, the export preview and PDF export all
	// read. Note + book only — typeset modes already have a real paginated
	// preview (SCR-05) and a diagram has no document, the same scoping rule as
	// the font picker (FR-034).
	//
	// BOTH segments are editing surfaces (DR-012). This control changes how the
	// page looks, never whether you can write on it — so neither segment carries
	// a "preview" or "read-only" connotation.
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
			{ id: 'continuous', label: '▤ Continuous', title: 'Write on one continuous scrolling page' },
			// The `≈` is the same glyph the page column's caption and every break
			// mark carry, so the toolbar itself separates "pages you write on" from
			// the exact `⎙ Preview export` sitting a few pixels to the right.
			{
				id: 'print',
				label: '▥ Print layout ≈',
				title: 'Write on a real-size page — page breaks here are approximate'
			}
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
