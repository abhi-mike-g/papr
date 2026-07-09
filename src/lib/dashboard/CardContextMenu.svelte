<script lang="ts">
	// Project context menu (FR-004/005): rename, duplicate, organize (folder +
	// tags), delete. Positioned at the anchor; closes on Esc or outside click;
	// arrow-key navigable between items.
	export type MenuAction = 'rename' | 'duplicate' | 'organize' | 'delete';

	let {
		x,
		y,
		onSelect,
		onClose
	}: {
		x: number;
		y: number;
		onSelect: (action: MenuAction) => void;
		onClose: () => void;
	} = $props();

	const items: { action: MenuAction; label: string; danger?: boolean }[] = [
		{ action: 'rename', label: 'Rename…' },
		{ action: 'duplicate', label: 'Duplicate' },
		{ action: 'organize', label: 'Move to folder & tags…' },
		{ action: 'delete', label: 'Delete…', danger: true }
	];

	let menu: HTMLDivElement;

	function onKeydown(event: KeyboardEvent) {
		const buttons = Array.from(menu.querySelectorAll<HTMLButtonElement>('button'));
		const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
		if (event.key === 'Escape') {
			event.stopPropagation();
			onClose();
		} else if (event.key === 'ArrowDown') {
			event.preventDefault();
			buttons[(index + 1) % buttons.length]?.focus();
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			buttons[(index - 1 + buttons.length) % buttons.length]?.focus();
		}
	}

	$effect(() => {
		menu.querySelector<HTMLButtonElement>('button')?.focus();
		const onPointer = (event: PointerEvent) => {
			if (!menu.contains(event.target as Node)) onClose();
		};
		// Defer so the opening click doesn't immediately close it.
		const id = setTimeout(() => window.addEventListener('pointerdown', onPointer), 0);
		return () => {
			clearTimeout(id);
			window.removeEventListener('pointerdown', onPointer);
		};
	});
</script>

<div
	bind:this={menu}
	class="menu"
	role="menu"
	aria-label="Project actions"
	tabindex="-1"
	data-testid="card-context-menu"
	style="left: {x}px; top: {y}px;"
	onkeydown={onKeydown}
>
	{#each items as item (item.action)}
		<button
			type="button"
			role="menuitem"
			class="item"
			class:danger={item.danger}
			data-testid={`menu-${item.action}`}
			onclick={() => onSelect(item.action)}
		>
			{item.label}
		</button>
	{/each}
</div>

<style>
	.menu {
		position: fixed;
		z-index: 60;
		min-width: 12rem;
		max-width: min(16rem, calc(100vw - 1rem));
		padding: 0.25rem;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		box-shadow: var(--shadow-2);
		transform: translateX(-100%);
	}
	.item {
		display: block;
		width: 100%;
		text-align: left;
		padding: 0.4rem 0.6rem;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text);
		font-size: var(--fs-300);
		cursor: pointer;
	}
	.item:hover,
	.item:focus-visible {
		background: var(--accent-soft);
	}
	.item.danger {
		color: var(--status-todo);
	}
</style>
