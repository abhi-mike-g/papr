<script lang="ts">
	// The workspace layout (NFR-05, Design.md §3): rail · side · main ·
	// inspector between a toolbar and the status bar. Side panes collapse to
	// the rail independently (INT-02); when `persistId` is set, collapse state
	// persists per project through the settings repo (FR-021).
	import type { Snippet } from 'svelte';
	import { Pane, Splitpanes } from 'svelte-splitpanes';
	import Rail from './Rail.svelte';
	import StatusBar from './StatusBar.svelte';
	import Toolbar from './Toolbar.svelte';
	import { loadPaneState, savePaneState } from './pane-state';
	import type { ProjectId } from '$lib/shared/types';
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
		cursor = null as string | null,
		persistId = null as ProjectId | null,
		toolbarRight = undefined as Snippet | undefined,
		inspectorSize = 19
	}: {
		title?: string;
		railItems?: RailItem[];
		side?: Snippet;
		main?: Snippet;
		inspector?: Snippet;
		mode?: string | null;
		wordCount?: number | null;
		cursor?: string | null;
		/** Project id to persist pane collapse state under (FR-021). */
		persistId?: ProjectId | null;
		toolbarRight?: Snippet;
		/** Inspector pane % — widened when a docked viewer needs room (SCR-07). */
		inspectorSize?: number;
	} = $props();

	let sideCollapsed = $state(false);
	let inspectorCollapsed = $state(false);

	$effect(() => {
		if (!persistId) return;
		const id = persistId;
		void loadPaneState(id).then((saved) => {
			// Ignore a stale load if the project changed underneath.
			if (persistId !== id) return;
			sideCollapsed = saved.side;
			inspectorCollapsed = saved.inspector;
		});
	});

	function setCollapsed(pane: 'side' | 'inspector', collapsed: boolean) {
		if (pane === 'side') sideCollapsed = collapsed;
		else inspectorCollapsed = collapsed;
		if (persistId) {
			void savePaneState(persistId, { side: sideCollapsed, inspector: inspectorCollapsed });
		}
	}
</script>

<div class="flex h-full flex-col">
	<Toolbar {title} right={toolbarRight} />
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
							data-testid="collapse-side"
							onclick={() => setCollapsed('side', true)}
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
							data-testid="expand-side"
							onclick={() => setCollapsed('side', false)}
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
							data-testid="expand-inspector"
							onclick={() => setCollapsed('inspector', false)}
						>
							⟨
						</button>
					{/if}
					{#if main}{@render main()}{/if}
				</section>
			</Pane>
			{#if inspector && !inspectorCollapsed}
				<Pane size={inspectorSize} minSize={12} maxSize={45}>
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
							data-testid="collapse-inspector"
							onclick={() => setCollapsed('inspector', true)}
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
