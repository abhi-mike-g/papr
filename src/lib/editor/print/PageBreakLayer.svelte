<script lang="ts">
	// CMP-22 break overlay (FR-035, DR-012): where the pages would divide, drawn
	// OVER the live editor column rather than chunking it. ProseMirror keeps its
	// DOM; this layer never enters it.
	//
	// `pointer-events: none` is load-bearing, not tidiness — a click landing here
	// instead of on the text would put the caret in the wrong place, which is
	// precisely the failure an editable page layout must not have.
	//
	// `aria-hidden`: the marks are absolutely positioned and out of reading
	// order, so announcing "Page 3" mid-sentence would corrupt the text for a
	// screen reader. The caption above the column carries the same information in
	// document order (NFR-04).
	//
	// Every mark reads `≈ Page n`, never a bare `Page n`. A bare page number is
	// an authoritative claim, and a measured break is not entitled to make one —
	// the sticky caption states the caveat, but the caption is at the top of the
	// column and the writer is on page four. The `≈` travels with the claim.
	let { marks }: { marks: { top: number; page: number }[] } = $props();
</script>

<div class="layer" aria-hidden="true" data-testid="page-breaks" data-break-count={marks.length}>
	{#each marks as mark (mark.page)}
		<div
			class="mark"
			style={`top:${mark.top}px`}
			title="Approximate page break — use Preview export for the exact pages your PDF will have"
		>
			<span class="num">≈ Page {mark.page}</span>
		</div>
	{/each}
</div>

<style>
	.layer {
		position: absolute;
		inset: 0;
		z-index: 1;
		pointer-events: none;
	}
	/* Spans the full sheet, margins included — a page divides the paper, not
	   just the text block. */
	.mark {
		position: absolute;
		right: 0;
		left: 0;
		border-top: 1px dashed var(--border);
	}
	/* Labels the page that BEGINS below the rule, sitting in the margin band. */
	.num {
		position: absolute;
		top: 0.2rem;
		right: 0.6rem;
		color: var(--text-soft);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
	}
</style>
