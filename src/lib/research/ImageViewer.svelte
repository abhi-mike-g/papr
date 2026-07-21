<script lang="ts">
	// Image source preview (FR-091): the stored blob, nothing remote.
	let { blob, alt }: { blob: Blob; alt: string } = $props();

	let url = $state('');

	$effect(() => {
		const objectUrl = URL.createObjectURL(blob);
		url = objectUrl;
		return () => URL.revokeObjectURL(objectUrl);
	});
</script>

<div class="wrap" data-testid="image-viewer">
	{#if url !== ''}
		<img src={url} {alt} />
	{/if}
</div>

<style>
	.wrap {
		padding: 0.6rem;
	}
	img {
		max-width: 100%;
		height: auto;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
	}
</style>
