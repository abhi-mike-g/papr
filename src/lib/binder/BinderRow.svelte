<script lang="ts">
	// CMP-10 Tree node row: disclosure · type icon · title · label dot · status
	// chip. States: selected (active doc), rename-inline; drag/drop states are
	// applied by the dnd zone in BinderLevel.
	import { getContext } from 'svelte';
	import StatusChip from '$lib/shared/StatusChip.svelte';
	import { LABEL_COLOR_META } from '$lib/shared/labels';
	import { BINDER_CONTEXT_KEY, DOC_TYPE_GLYPH, type BinderContext } from './types';
	import type { BinderNode } from './tree';

	let { node, depth }: { node: BinderNode; depth: number } = $props();

	const ctx = getContext<BinderContext>(BINDER_CONTEXT_KEY);

	// Resolved project label; a not-yet-migrated free-text value falls back to
	// the raw string + default color so nothing vanishes mid-migration.
	const label = $derived(node.doc.label !== null ? ctx.labelFor(node.doc.label) : undefined);
	const labelName = $derived(label?.name ?? node.doc.label);
	const expanded = $derived(ctx.isExpanded(node.id));
	const active = $derived(ctx.isActive(node.id));
	const renaming = $derived(ctx.isRenaming(node.id));
	const hasChildren = $derived(node.children.length > 0);

	function focusAndSelectAll(el: HTMLInputElement) {
		el.focus();
		el.select();
	}

	function onRenameKeydown(event: KeyboardEvent) {
		// The tree's roving-tabindex handler must not see these keys.
		event.stopPropagation();
		const input = event.currentTarget as HTMLInputElement;
		if (event.key === 'Enter') ctx.commitRename(node.id, input.value);
		else if (event.key === 'Escape') ctx.cancelRename();
	}

	function openMenuAt(event: MouseEvent) {
		event.preventDefault();
		event.stopPropagation();
		ctx.openMenu(node.id, event.clientX, event.clientY);
	}

	function openMenuFromButton(event: MouseEvent) {
		event.stopPropagation();
		const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
		ctx.openMenu(node.id, rect.right, rect.bottom);
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- (keyboard is handled by the tree container's roving-tabindex handler) -->
<div
	class="row"
	class:active
	role="treeitem"
	aria-level={depth + 1}
	aria-selected={active}
	aria-expanded={hasChildren ? expanded : undefined}
	tabindex={ctx.isFocused(node.id) ? 0 : -1}
	data-row-id={node.id}
	data-testid="binder-row"
	style="padding-left: {0.25 + depth * 0.75}rem;"
	onclick={() => ctx.select(node.id)}
	onfocus={() => ctx.setFocused(node.id)}
	oncontextmenu={openMenuAt}
>
	{#if hasChildren}
		<button
			type="button"
			class="disclosure"
			aria-label={expanded ? 'Collapse' : 'Expand'}
			tabindex="-1"
			onclick={(e) => {
				e.stopPropagation();
				ctx.toggleExpanded(node.id);
			}}
		>
			{expanded ? '▾' : '▸'}
		</button>
	{:else}
		<span class="disclosure" aria-hidden="true"></span>
	{/if}
	<span class="type-glyph" aria-hidden="true">{DOC_TYPE_GLYPH[node.doc.type]}</span>
	{#if renaming}
		<input
			class="rename"
			value={node.doc.title}
			aria-label="Rename document"
			data-testid="rename-inline"
			use:focusAndSelectAll
			onkeydown={onRenameKeydown}
			onblur={(e) => ctx.commitRename(node.id, (e.currentTarget as HTMLInputElement).value)}
			onclick={(e) => e.stopPropagation()}
		/>
	{:else}
		<span class="title" data-testid="binder-title">{node.doc.title}</span>
	{/if}
	{#if node.doc.label !== null}
		<span
			class="label-dot"
			style="background: {label ? LABEL_COLOR_META[label.color].token : 'var(--marker)'};"
			title={`Label: ${labelName}`}
			aria-label={`Label: ${labelName}`}
			role="img"
		></span>
	{/if}
	<StatusChip compact status={node.doc.status} onCycle={(next) => ctx.cycleStatus(node.id, next)} />
	<button
		type="button"
		class="menu-btn"
		aria-label={`Actions for ${node.doc.title}`}
		tabindex="-1"
		data-testid="binder-row-menu"
		onclick={openMenuFromButton}
	>
		⋯
	</button>
</div>

<style>
	.row {
		display: flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.2rem 0.25rem;
		border-radius: var(--radius-sm);
		cursor: pointer;
		color: var(--text);
		font-size: var(--fs-200);
	}
	.row:hover {
		background: var(--surface);
	}
	.row.active {
		background: var(--accent-soft);
	}
	.disclosure {
		flex: none;
		width: 1rem;
		height: 1rem;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--text-soft);
		cursor: pointer;
	}
	.type-glyph {
		flex: none;
		color: var(--text-soft);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
	}
	.title {
		min-width: 0;
		flex: 1;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.rename {
		min-width: 0;
		flex: 1;
		padding: 0.05rem 0.3rem;
		border: 1px solid var(--accent);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		font-size: var(--fs-200);
	}
	.label-dot {
		flex: none;
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 999px;
		background: var(--marker);
		border: 1px solid var(--border);
	}
	.menu-btn {
		flex: none;
		width: 1.1rem;
		color: var(--text-soft);
		border-radius: var(--radius-sm);
		cursor: pointer;
		opacity: 0;
	}
	.row:hover .menu-btn,
	.row:focus-within .menu-btn,
	.menu-btn:focus-visible {
		opacity: 1;
	}
</style>
