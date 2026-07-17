<script lang="ts">
	// CMP-13 view switcher: one segmented control for engine chips (SCR-05),
	// corkboard lenses and snapshot views later. Radiogroup semantics with
	// arrow-key movement (NFR-04); supports an optional disabled segment.
	export interface Segment {
		id: string;
		label: string;
		disabled?: boolean;
		title?: string;
	}

	let {
		segments,
		active,
		label,
		onSelect
	}: {
		segments: Segment[];
		active: string;
		label: string;
		onSelect(id: string): void;
	} = $props();

	function move(from: number, delta: number) {
		const enabled = segments.filter((s) => !s.disabled);
		if (enabled.length === 0) return;
		const current = enabled.findIndex((s) => s.id === segments[from].id);
		const next = enabled[(current + delta + enabled.length) % enabled.length];
		onSelect(next.id);
	}

	function onKeydown(event: KeyboardEvent, index: number) {
		if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
			event.preventDefault();
			move(index, 1);
		} else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
			event.preventDefault();
			move(index, -1);
		}
	}
</script>

<div class="seg" role="radiogroup" aria-label={label} data-testid="segmented-control">
	{#each segments as segment, index (segment.id)}
		<button
			type="button"
			class="chip"
			class:active={segment.id === active}
			role="radio"
			aria-checked={segment.id === active}
			disabled={segment.disabled}
			title={segment.title ?? segment.label}
			tabindex={segment.id === active ? 0 : -1}
			data-testid={`segment-${segment.id}`}
			onclick={() => !segment.disabled && onSelect(segment.id)}
			onkeydown={(e) => onKeydown(e, index)}
		>
			{segment.label}
		</button>
	{/each}
</div>

<style>
	.seg {
		display: inline-flex;
		padding: 2px;
		gap: 2px;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--fill);
	}
	.chip {
		padding: 0.1rem 0.6rem;
		border-radius: var(--radius-sm);
		color: var(--text-soft);
		font-size: var(--fs-200);
		cursor: pointer;
	}
	.chip:hover:not(:disabled) {
		color: var(--text);
	}
	.chip.active {
		background: var(--surface);
		color: var(--text);
		box-shadow: var(--shadow-1);
	}
	.chip:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}
	.chip:focus-visible {
		outline: 2px solid var(--accent-soft);
		outline-offset: 1px;
	}
</style>
