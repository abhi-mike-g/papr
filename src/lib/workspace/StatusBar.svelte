<script lang="ts">
	// CMP-06 Status bar — mono metadata (machine/data) + the durability
	// indicator reflecting the ACTUAL persistence grant reported by the
	// persistence layer (FR-111/113). Word count + cursor come from the
	// active editor (FR-033) and show a dash where no editor is mounted.
	import { getDurabilityState } from './durability.svelte';

	let {
		wordCount = null as number | null,
		cursor = null as string | null,
		mode = null as string | null
	}: { wordCount?: number | null; cursor?: string | null; mode?: string | null } = $props();

	const durability = getDurabilityState();

	const durabilityText = $derived(
		{
			checking: 'checking storage…',
			persisted: 'saved locally ✓',
			'best-effort': 'saved locally (storage may be evicted ⚠)',
			unsupported: 'saved locally (persistence unsupported ⚠)'
		}[durability.state]
	);
</script>

<footer
	class="flex h-7 shrink-0 items-center gap-4 border-t px-3"
	style="background: var(--fill); border-color: var(--border); color: var(--text-soft); font-family: var(--font-mono); font-size: var(--fs-100);"
>
	<span data-testid="word-count">{wordCount === null ? '– words' : `${wordCount} words`}</span>
	<span data-testid="cursor-pos">{cursor ?? 'ln –, col –'}</span>
	{#if mode}<span>{mode}</span>{/if}
	<div class="grow"></div>
	<span data-testid="durability" data-state={durability.state} aria-live="polite">
		{durabilityText}
	</span>
</footer>
