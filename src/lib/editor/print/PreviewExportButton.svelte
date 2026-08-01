<script lang="ts">
	// INT-11 (FR-035, DR-012): opens CMP-23, the read-only paged.js rendering.
	// It sits beside the Export menu rather than on the layout toggle because it
	// is an action about *exporting*, not a layout you write in — the toggle's
	// two segments are both editing surfaces now.
	let { onOpen }: { onOpen: () => void } = $props();
</script>

<button
	type="button"
	class="trigger"
	data-testid="preview-export"
	title="See the exact page breaks this document will export with"
	onclick={onOpen}
>
	⎙ Preview export
</button>

<style>
	.trigger {
		padding: 0.2rem 0.6rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--fill);
		color: var(--text);
		font-size: var(--fs-200);
		cursor: pointer;
		white-space: nowrap;
	}
	.trigger:hover {
		background: var(--accent-soft);
	}
	.trigger:focus-visible {
		outline: 2px solid var(--accent);
	}
</style>
