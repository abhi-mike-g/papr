<script lang="ts">
	// FR-032 slash menu — token-styled floating list at the caret. Keyboard is
	// handled by the suggestion plugin (via the controller); mouse here.
	import type { SlashController } from './slash-controller.svelte';

	let { controller }: { controller: SlashController } = $props();
	const state = $derived(controller.state);
</script>

{#if state.open}
	<div
		class="menu"
		style="left: {state.x}px; top: {state.y + 4}px;"
		role="listbox"
		aria-label="Insert block"
		data-testid="slash-menu"
	>
		{#each state.items as item, index (item.id)}
			<button
				type="button"
				class="item"
				class:active={index === state.active}
				role="option"
				aria-selected={index === state.active}
				data-testid={`slash-item-${item.id}`}
				onmousedown={(e) => e.preventDefault()}
				onclick={() => controller.pick(index)}
				onmouseenter={() => (state.active = index)}
			>
				<span class="glyph" aria-hidden="true">{item.glyph}</span>
				<span class="labels">
					<span class="label">{item.label}</span>
					<span class="desc">{item.description}</span>
				</span>
			</button>
		{/each}
	</div>
{/if}

<style>
	.menu {
		position: fixed;
		z-index: 55;
		min-width: 14rem;
		max-width: 18rem;
		padding: 0.25rem;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		box-shadow: var(--shadow-2);
	}
	.item {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		width: 100%;
		padding: 0.35rem 0.5rem;
		border-radius: var(--radius-sm);
		text-align: left;
		cursor: pointer;
	}
	.item.active {
		background: var(--accent-soft);
	}
	.glyph {
		flex: none;
		width: 1.6rem;
		text-align: center;
		font-family: var(--font-mono);
		font-size: var(--fs-200);
		color: var(--text-soft);
	}
	.labels {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.label {
		color: var(--text);
		font-size: var(--fs-300);
	}
	.desc {
		color: var(--text-soft);
		font-size: var(--fs-100);
	}
</style>
