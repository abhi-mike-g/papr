<script lang="ts">
	// CMP-24 host (FR-036, INT-12): places the table size picker at its anchor
	// (under the ribbon's ⊞, or at the caret for `/table`), owns dismissal
	// (Esc, click away, focus leaving), remembers the Header row choice, and
	// runs the insert. One instance per editor; the controller decides when.
	import type { Editor } from '@tiptap/core';
	import { getSetting, setSetting } from '$lib/persistence/settings-repo';
	import TableSizePicker from './TableSizePicker.svelte';
	import { SETTING_TABLE_HEADER_ROW } from './size-picker';
	import type { TablePickerController } from './picker-controller.svelte';
	import type { Point, TableInsertRequest } from './types';

	let {
		controller,
		editor
	}: {
		controller: TablePickerController;
		editor: Editor | null;
	} = $props();

	const picker = $derived(controller.state);

	/** Kept clear of the viewport edge when the anchor sits near one. */
	const EDGE_PX = 8;

	let root = $state<HTMLDivElement | null>(null);
	let width = $state(0);
	let height = $state(0);
	let viewportWidth = $state(0);
	let viewportHeight = $state(0);

	// The grid grows as the choice does, so placement follows the measured
	// size rather than assuming one.
	const left = $derived(Math.max(EDGE_PX, Math.min(picker.x, viewportWidth - width - EDGE_PX)));
	const top = $derived(Math.max(EDGE_PX, Math.min(picker.y, viewportHeight - height - EDGE_PX)));

	// Header row: default on, remembered across sessions (FR-036). Read once
	// on mount — this effect has no reactive dependencies.
	let headerRow = $state(true);
	$effect(() => {
		void getSetting(SETTING_TABLE_HEADER_ROW, true).then((stored) => (headerRow = stored));
	});

	function setHeaderRow(next: boolean) {
		headerRow = next;
		void setSetting(SETTING_TABLE_HEADER_ROW, next);
	}

	function insert(request: TableInsertRequest) {
		controller.close(false);
		if (!editor) return;
		// Focus the view NOW, not through the `focus()` command (which waits a
		// frame): the writer's next keystrokes belong in the new table's first
		// cell, and for that frame they would land nowhere.
		editor.view.focus();
		editor
			.chain()
			.insertTable({ rows: request.rows, cols: request.cols, withHeaderRow: request.headerRow })
			.run();
	}

	function onWindowKeydown(event: KeyboardEvent) {
		if (!picker.open || event.key !== 'Escape') return;
		// Capture phase + stop: Esc here must not also dismiss the bubble or
		// leave zen (the editor's own window-level Esc handler).
		event.stopPropagation();
		event.preventDefault();
		controller.close(true);
	}

	// Where the pointer last was, so the picker can tell a mouse that is merely
	// resting under it from one that is choosing. A plain holder, not state:
	// it is read once, when the picker mounts.
	const pointer: { last: Point | null } = { last: null };

	function onWindowPointermove(event: PointerEvent) {
		pointer.last = { x: event.clientX, y: event.clientY };
	}

	function onWindowPointerdown(event: PointerEvent) {
		if (!picker.open || !root) return;
		const target = event.target as Node;
		// A press on the trigger is its own toggle, not a click away.
		if (root.contains(target) || controller.trigger?.contains(target)) return;
		controller.close(false);
	}

	function onFocusout(event: FocusEvent) {
		// Tabbing out the far side of the popover closes it; focus has already
		// gone where the writer sent it, so nothing is restored.
		const to = event.relatedTarget;
		if (to instanceof Node && root && !root.contains(to)) controller.close(false);
	}
</script>

<svelte:window
	bind:innerWidth={viewportWidth}
	bind:innerHeight={viewportHeight}
	onkeydowncapture={onWindowKeydown}
	onpointerdown={onWindowPointerdown}
	onpointermove={onWindowPointermove}
/>

{#if picker.open}
	<div
		class="popover"
		role="dialog"
		aria-label="Insert table"
		data-testid="table-picker"
		bind:this={root}
		bind:clientWidth={width}
		bind:clientHeight={height}
		style="left: {left}px; top: {top}px;"
		onfocusout={onFocusout}
	>
		<TableSizePicker
			{headerRow}
			restingPointer={pointer.last}
			onHeaderRowChange={setHeaderRow}
			onInsert={insert}
		/>
	</div>
{/if}

<style>
	.popover {
		position: fixed;
		/* Above zen (40) and level with the slash menu it can open from. */
		z-index: 55;
		padding: 0.65rem;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		box-shadow: var(--shadow-2);
	}
</style>
