<script lang="ts">
	// The workspace layout (NFR-05, Design.md §3): rail · side · main ·
	// inspector between a toolbar and the status bar. Side panes collapse to
	// the rail (INT-02 — per-project persistence of collapse state arrives
	// with FR-021 in Phase 3).
	import type { Snippet } from 'svelte';
	import { Pane, Splitpanes } from 'svelte-splitpanes';
	import Rail from './Rail.svelte';
	import StatusBar from './StatusBar.svelte';
	import Toolbar from './Toolbar.svelte';
	import type { RailItem } from './types';

	let {
		title = 'papr',
		railItems = [
			{ id: 'dashboard', label: 'Dashboard', glyph: '⌂', href: '/' },
			{ id: 'workspace', label: 'Workspace', glyph: '✎' }
		] as RailItem[],
		side,
		main,
		inspector,
		mode = null as string | null,
		wordCount = null as number | null,
		cursor = null as string | null
	}: {
		title?: string;
		railItems?: RailItem[];
		side?: Snippet;
		main?: Snippet;
		inspector?: Snippet;
		mode?: string | null;
		wordCount?: number | null;
		cursor?: string | null;
	} = $props();

	let sideCollapsed = $state(false);
	let inspectorCollapsed = $state(false);
</script>

<div class="flex h-full flex-col">
	<Toolbar {title} />
	<div class="flex min-h-0 grow">
		<Rail items={railItems} activeId="workspace" />
		<Splitpanes theme="papr" class="min-w-0 grow">
			{#if side && !sideCollapsed}
				<Pane size={18} minSize={12} maxSize={35}>
					<section
						class="relative flex h-full flex-col overflow-auto border-r"
						style="background: var(--fill); border-color: var(--border);"
						aria-label="Side pane"
						data-testid="side-pane"
					>
						{@render side()}
						<button
							type="button"
							class="absolute bottom-1 left-1 h-6 w-6 rounded-[var(--radius-sm)]"
							style="color: var(--text-soft);"
							aria-label="Collapse side pane"
							onclick={() => (sideCollapsed = true)}
						>
							⟨
						</button>
					</section>
				</Pane>
			{/if}
			<Pane>
				<section
					class="relative h-full overflow-auto"
					style="background: var(--bg);"
					aria-label="Main pane"
					data-testid="main-pane"
				>
					{#if sideCollapsed}
						<button
							type="button"
							class="absolute bottom-1 left-1 z-10 h-6 w-6 rounded-[var(--radius-sm)]"
							style="color: var(--text-soft);"
							aria-label="Expand side pane"
							onclick={() => (sideCollapsed = false)}
						>
							⟩
						</button>
					{/if}
					{#if inspectorCollapsed && inspector}
						<button
							type="button"
							class="absolute right-1 bottom-1 z-10 h-6 w-6 rounded-[var(--radius-sm)]"
							style="color: var(--text-soft);"
							aria-label="Expand inspector"
							onclick={() => (inspectorCollapsed = false)}
						>
							⟨
						</button>
					{/if}
					{#if main}{@render main()}{/if}
				</section>
			</Pane>
			{#if inspector && !inspectorCollapsed}
				<Pane size={19} minSize={12} maxSize={35}>
					<aside
						class="relative flex h-full flex-col overflow-auto border-l"
						style="background: var(--surface); border-color: var(--border);"
						aria-label="Inspector"
						data-testid="inspector-pane"
					>
						{@render inspector()}
						<button
							type="button"
							class="absolute right-1 bottom-1 h-6 w-6 rounded-[var(--radius-sm)]"
							style="color: var(--text-soft);"
							aria-label="Collapse inspector"
							onclick={() => (inspectorCollapsed = true)}
						>
							⟩
						</button>
					</aside>
				</Pane>
			{/if}
		</Splitpanes>
	</div>
	<StatusBar {mode} {wordCount} {cursor} />
</div>

<style>
	/* svelte-splitpanes splitter, tokenized (no ad-hoc hex). */
	:global(.splitpanes.papr .splitpanes__splitter) {
		background: var(--border);
		min-width: 3px;
		min-height: 3px;
	}
	:global(.splitpanes.papr .splitpanes__splitter:hover) {
		background: var(--accent-soft);
	}
</style>
