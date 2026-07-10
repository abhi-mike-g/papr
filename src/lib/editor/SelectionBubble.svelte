<script lang="ts">
	// CMP-12 Selection bubble (FR-013, SCR-03) — presentational: the editor
	// host decides visibility/position and applies the marks; this renders
	// B/I/U/link with per-mark active state. Buttons preventDefault on
	// mousedown so the editor selection (and focus) survives the click.
	export interface BubbleMarks {
		bold: boolean;
		italic: boolean;
		underline: boolean;
		link: boolean;
	}

	let {
		visible,
		x,
		y,
		marks,
		onMark,
		onLink
	}: {
		visible: boolean;
		/** Viewport coords; the bubble centers above (x, y). */
		x: number;
		y: number;
		marks: BubbleMarks;
		onMark: (mark: 'bold' | 'italic' | 'underline') => void;
		onLink: () => void;
	} = $props();

	const buttons = [
		{ mark: 'bold', glyph: 'B', label: 'Bold' },
		{ mark: 'italic', glyph: 'I', label: 'Italic' },
		{ mark: 'underline', glyph: 'U', label: 'Underline' }
	] as const;
</script>

<div
	class="bubble"
	class:hidden={!visible}
	style="left: {x}px; top: {y}px;"
	role="toolbar"
	aria-label="Selection formatting"
	aria-hidden={!visible}
	data-testid="selection-bubble"
>
	{#each buttons as b (b.mark)}
		<button
			type="button"
			class="bub-btn"
			class:is-active={marks[b.mark]}
			aria-label={b.label}
			aria-pressed={marks[b.mark]}
			tabindex={visible ? 0 : -1}
			data-testid={`bubble-${b.mark}`}
			onmousedown={(e) => e.preventDefault()}
			onclick={() => onMark(b.mark)}
		>
			{b.glyph}
		</button>
	{/each}
	<button
		type="button"
		class="bub-btn"
		class:is-active={marks.link}
		aria-label="Link"
		aria-pressed={marks.link}
		tabindex={visible ? 0 : -1}
		data-testid="bubble-link"
		onmousedown={(e) => e.preventDefault()}
		onclick={onLink}
	>
		🔗
	</button>
</div>

<style>
	.bubble {
		position: fixed;
		z-index: 45;
		display: flex;
		gap: 0.1rem;
		padding: 0.2rem;
		transform: translate(-50%, calc(-100% - 0.5rem));
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		box-shadow: var(--shadow-2);
	}
	.bubble.hidden {
		display: none;
	}
	.bub-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 1.6rem;
		height: 1.6rem;
		border-radius: var(--radius-sm);
		color: var(--text);
		font-family: var(--font-mono);
		font-size: var(--fs-200);
		cursor: pointer;
	}
	.bub-btn:hover {
		background: var(--fill);
	}
	.bub-btn.is-active {
		background: var(--accent-soft);
		border: 1px solid var(--accent);
	}
</style>
