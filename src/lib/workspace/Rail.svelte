<script lang="ts">
	// CMP-01 Rail — 56px icon nav; what a side pane collapses into.
	import { resolve } from '$app/paths';
	import type { RailItem } from './types';

	let {
		items = [] as RailItem[],
		activeId = null as string | null
	}: { items?: RailItem[]; activeId?: string | null } = $props();
</script>

<nav
	class="flex w-14 shrink-0 flex-col items-center gap-1 border-r py-2"
	style="background: var(--fill); border-color: var(--border);"
	aria-label="Workspace navigation"
	data-testid="rail"
>
	{#each items as item (item.id)}
		{#if item.href}
			<a
				href={resolve(item.href as '/')}
				class="flex h-10 w-10 items-center justify-center rounded-[var(--radius)] text-lg no-underline"
				style="color: var(--text-soft);"
				aria-label={item.label}
				title={item.label}
			>
				{item.glyph}
			</a>
		{:else}
			<span
				class="flex h-10 w-10 items-center justify-center rounded-[var(--radius)] text-lg"
				style:color={item.id === activeId ? 'var(--accent)' : 'var(--text-soft)'}
				style:background={item.id === activeId ? 'var(--accent-soft)' : 'transparent'}
				aria-label={item.label}
				title={item.label}
			>
				{item.glyph}
			</span>
		{/if}
	{/each}
</nav>
