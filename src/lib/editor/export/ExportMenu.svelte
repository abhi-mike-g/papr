<script lang="ts">
	// Toolbar Export menu (FR-100/101): one dropdown, per-mode format list.
	// States: closed/open, item hover/focus, busy (exports run one at a time).
	let {
		items,
		onPick,
		label = 'Export'
	}: {
		items: { id: string; label: string }[];
		onPick: (id: string) => void | Promise<void>;
		label?: string;
	} = $props();

	let open = $state(false);
	let busy = $state(false);
	let root: HTMLDivElement;

	async function pick(id: string) {
		open = false;
		if (busy) return;
		busy = true;
		try {
			await onPick(id);
		} finally {
			busy = false;
		}
	}

	function onWindowPointerDown(event: PointerEvent) {
		if (open && !root.contains(event.target as Node)) open = false;
	}
</script>

<svelte:window
	onpointerdown={onWindowPointerDown}
	onkeydown={(e) => {
		if (e.key === 'Escape' && open) open = false;
	}}
/>

<div class="wrap" bind:this={root}>
	<button
		type="button"
		class="trigger"
		aria-haspopup="menu"
		aria-expanded={open}
		disabled={busy}
		data-testid="export-menu"
		onclick={() => (open = !open)}
	>
		{busy ? 'Exporting…' : `⇩ ${label}`}
	</button>
	{#if open}
		<div class="menu" role="menu" aria-label={label}>
			{#each items as item (item.id)}
				<button
					type="button"
					class="item"
					role="menuitem"
					data-testid={`export-${item.id}`}
					onclick={() => void pick(item.id)}
				>
					{item.label}
				</button>
			{/each}
		</div>
	{/if}
</div>

<style>
	.wrap {
		position: relative;
	}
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
	.trigger:hover:not(:disabled) {
		background: var(--accent-soft);
	}
	.trigger:disabled {
		opacity: 0.6;
		cursor: wait;
	}
	.trigger:focus-visible,
	.item:focus-visible {
		outline: 2px solid var(--accent-soft);
	}
	.menu {
		position: absolute;
		right: 0;
		top: calc(100% + 4px);
		z-index: 40;
		min-width: 11rem;
		display: flex;
		flex-direction: column;
		padding: 4px;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		box-shadow: var(--shadow-2);
	}
	.item {
		padding: 0.35rem 0.6rem;
		border-radius: var(--radius-sm);
		color: var(--text);
		font-size: var(--fs-200);
		text-align: left;
		cursor: pointer;
	}
	.item:hover {
		background: var(--fill);
	}
</style>
