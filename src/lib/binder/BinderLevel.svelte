<script lang="ts">
	// One nesting level of the binder tree — a dnd zone over the node's
	// children (FR-024). Every level shares the same dnd `type`, so dragging
	// between levels re-parents; an expanded node renders its (possibly empty)
	// child level so items can be dropped INTO it. The component recurses.
	import { getContext } from 'svelte';
	import { dndzone, TRIGGERS, type DndEvent } from 'svelte-dnd-action';
	import BinderLevel from './BinderLevel.svelte';
	import BinderRow from './BinderRow.svelte';
	import { BINDER_CONTEXT_KEY, type BinderContext } from './types';
	import type { BinderNode } from './tree';
	import type { DocumentId } from '$lib/shared/types';

	let {
		nodes,
		parentId,
		depth
	}: {
		nodes: BinderNode[];
		parentId: DocumentId | null;
		depth: number;
	} = $props();

	const ctx = getContext<BinderContext>(BINDER_CONTEXT_KEY);

	// Overridable derived: dnd events reorder the local copy for live feedback;
	// the prop refresh after the persisted move resets it to the source of truth.
	let items = $derived(nodes);

	function handleConsider(event: CustomEvent<DndEvent<BinderNode>>) {
		items = event.detail.items;
	}

	function handleFinalize(event: CustomEvent<DndEvent<BinderNode>>) {
		const { items: next, info } = event.detail;
		items = next;
		// Only the zone the item was dropped INTO dispatches the move; the
		// origin zone also finalizes (trigger DROPPED_INTO_ANOTHER) and must not.
		if (info.trigger === TRIGGERS.DROPPED_INTO_ZONE) {
			const index = next.findIndex((node) => node.id === info.id);
			if (index >= 0) ctx.move(info.id as DocumentId, parentId, index);
		}
	}
</script>

<ul
	class="level"
	class:nested={depth > 0}
	class:empty={items.length === 0}
	role="none"
	use:dndzone={{
		items,
		type: 'binder',
		dragDisabled: ctx.renameActive(),
		dropTargetStyle: { outline: '2px solid var(--accent)', borderRadius: 'var(--radius-sm)' }
	}}
	onconsider={handleConsider}
	onfinalize={handleFinalize}
>
	{#each items as node (node.id)}
		<li role="none" data-testid="binder-item">
			<BinderRow {node} {depth} />
			{#if ctx.isExpanded(node.id)}
				<BinderLevel nodes={node.children} parentId={node.id} depth={depth + 1} />
			{/if}
		</li>
	{/each}
</ul>

<style>
	.level {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	/* An empty (but expanded) child level stays droppable: a slim strip that
	   the drop-target outline makes visible while dragging over it. */
	.level.empty {
		min-height: 0.35rem;
		margin-left: 1rem;
	}
</style>
