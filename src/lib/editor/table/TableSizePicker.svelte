<script lang="ts">
	// CMP-24 Table size picker (FR-036, INT-12) — the panel: a grid of squares
	// on which the writer marks out a table. The choice is drawn as the table
	// it will make (header band included), not as a patch of colour.
	// Presentational: the popover that hosts this owns placement, dismissal and
	// the remembered Header row setting.
	//
	// Keyboard: the grid is ONE tab stop (roving tabindex on the chosen
	// corner); arrow keys resize the choice and focus follows, so each square's
	// accessible name announces the size as it changes.
	import { tick } from 'svelte';
	import { DEFAULT_CHOICE, gridFor, sizeAnnouncement, sizeLabel, stepSize } from './size-picker';
	import type { Point, TableInsertRequest, TableSize } from './types';

	let {
		headerRow,
		restingPointer = null,
		onHeaderRowChange,
		onInsert
	}: {
		headerRow: boolean;
		/** Where the pointer sat when the picker opened, if it is known. */
		restingPointer?: Point | null;
		onHeaderRowChange: (next: boolean) => void;
		onInsert: (request: TableInsertRequest) => void;
	} = $props();

	let choice = $state<TableSize>({ ...DEFAULT_CHOICE });
	const grid = $derived(gridFor(choice));
	let gridEl = $state<HTMLDivElement | null>(null);

	type SquareState = 'default' | 'chosen' | 'header';

	function stateOf(col: number, row: number): SquareState {
		if (col > choice.cols || row > choice.rows) return 'default';
		return headerRow && row === 1 ? 'header' : 'chosen';
	}

	function focusCorner() {
		gridEl?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus();
	}

	// Focus lands in the grid as soon as it exists, so `⊞` then Enter works
	// without a pointer. Depends on `gridEl` only — it runs once, on mount.
	$effect(() => {
		if (gridEl) focusCorner();
	});

	// Only a pointer that MOVES chooses. Opened by keyboard or `/table`, the
	// grid can appear under a mouse nobody is touching, and it re-renders under
	// a still one whenever the arrow keys resize it; the browser reports both
	// as hovering. A report from the same spot as the last one is not a move.
	let lastPointer: Point | null | undefined;

	function onPointerMove(event: PointerEvent, col: number, row: number) {
		const previous = lastPointer === undefined ? restingPointer : lastPointer;
		lastPointer = { x: event.clientX, y: event.clientY };
		if (previous && previous.x === event.clientX && previous.y === event.clientY) return;
		if (choice.cols !== col || choice.rows !== row) void choose({ cols: col, rows: row });
	}

	/**
	 * Change the choice and take focus to its corner — pointer and keyboard
	 * alike, so the focus ring always marks the corner that defines the size
	 * instead of stranding on the square it started from.
	 */
	async function choose(next: TableSize) {
		choice = next;
		await tick();
		focusCorner();
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' || event.key === ' ') {
			// Handled here rather than left to the button's native click, so the
			// CHOICE is inserted even if focus sits on another square.
			event.preventDefault();
			onInsert({ ...choice, headerRow });
			return;
		}
		const next = stepSize(choice, event.key);
		if (!next) return;
		event.preventDefault();
		void choose(next);
	}
</script>

<div class="picker" data-testid="table-size-picker">
	<div
		class="grid"
		role="group"
		aria-label="Table size"
		bind:this={gridEl}
		style="grid-template-columns: repeat({grid.cols}, var(--square));"
	>
		{#each { length: grid.rows }, r (r)}
			{#each { length: grid.cols }, c (c)}
				{@const col = c + 1}
				{@const row = r + 1}
				<button
					type="button"
					class="square"
					data-state={stateOf(col, row)}
					data-testid={`table-size-${col}-${row}`}
					aria-label={sizeAnnouncement({ cols: col, rows: row })}
					tabindex={col === choice.cols && row === choice.rows ? 0 : -1}
					onpointermove={(event) => onPointerMove(event, col, row)}
					onclick={() => onInsert({ cols: col, rows: row, headerRow })}
					onkeydown={onKeydown}
				></button>
			{/each}
		{/each}
	</div>

	<div class="foot">
		<span class="size" data-testid="table-size-label" aria-hidden="true">{sizeLabel(choice)}</span>
		<label class="header-opt">
			<input
				type="checkbox"
				data-testid="table-header-row"
				checked={headerRow}
				onchange={(event) => onHeaderRowChange(event.currentTarget.checked)}
			/>
			Header row
		</label>
	</div>
</div>

<style>
	.picker {
		--square: 1.05rem;
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}
	.grid {
		display: grid;
		gap: 3px;
	}
	.square {
		width: var(--square);
		height: var(--square);
		padding: 0;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--surface);
		cursor: pointer;
	}
	.square[data-state='chosen'] {
		background: var(--accent-soft);
		border-color: var(--accent);
	}
	/* The header band: solid accent, so the table's header row is visible
	   before the table exists. */
	.square[data-state='header'] {
		background: var(--accent);
		border-color: var(--accent);
	}
	.square:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}
	/* mono = machine/data: the size is a measurement, not prose. */
	.size {
		font-family: var(--font-mono);
		font-size: var(--fs-200);
		color: var(--text);
	}
	.header-opt {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		font-size: var(--fs-200);
		color: var(--text-soft);
		cursor: pointer;
		white-space: nowrap;
	}
	.header-opt input {
		accent-color: var(--accent);
		cursor: pointer;
	}
	.header-opt input:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	@media (prefers-reduced-motion: no-preference) {
		.square {
			transition: background 0.08s ease;
		}
	}
</style>
