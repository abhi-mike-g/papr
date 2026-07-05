<script lang="ts">
	// CMP-05 Toolbar — top bar; hosts the theme toggle (FR-121).
	import { resolve } from '$app/paths';
	import type { Snippet } from 'svelte';
	import { getTheme, toggleTheme } from '$lib/settings/theme.svelte';

	let {
		title = 'papr',
		left,
		right
	}: { title?: string; left?: Snippet; right?: Snippet } = $props();

	const theme = getTheme();
</script>

<header
	class="flex h-11 shrink-0 items-center gap-3 border-b px-3"
	style="background: var(--surface); border-color: var(--border);"
>
	<a href={resolve('/')} class="font-bold no-underline" style="color: var(--text);">papr</a>
	<span class="truncate" style="color: var(--text-soft);">{title}</span>
	{#if left}{@render left()}{/if}
	<div class="grow"></div>
	{#if right}{@render right()}{/if}
	<button
		type="button"
		class="flex h-8 w-8 items-center justify-center rounded-[var(--radius)] border"
		style="border-color: var(--border); background: var(--fill); color: var(--text);"
		onclick={() => toggleTheme()}
		aria-label="Toggle dark theme"
		aria-pressed={theme.current === 'dark'}
		data-testid="theme-toggle"
	>
		{theme.current === 'dark' ? '☾' : '☀'}
	</button>
</header>
