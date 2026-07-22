<script lang="ts">
	import '../app.css';
	import favicon from '$lib/assets/favicon.svg';
	import { initTheme } from '$lib/settings/theme.svelte';
	import { initTypography } from '$lib/settings/typography.svelte';
	import { initDurability } from '$lib/workspace/durability.svelte';

	let { children } = $props();

	// First-run init: persisted theme + typography (FR-121) + durable-storage
	// request (FR-111).
	$effect(() => {
		initTheme();
		initTypography();
		initDurability();
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>papr</title>
</svelte:head>

<div class="h-dvh">
	{@render children()}
</div>
