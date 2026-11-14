<script lang="ts">
	// CMP-02 + CMP-10 binder tree (FR-024, SCR-04). Owns tree-wide state
	// (expansion, roving focus, inline rename, context menu, delete confirm)
	// and provides it to the recursive levels via context. Persistence happens
	// in the owner (BookMode) through the callbacks — no storage here.
	// Keyboard (NFR-04): roving tabindex; ↑/↓ move, ←/→ collapse/expand,
	// Enter/Space select, F2 rename, Delete delete; Ctrl(+⌘)+arrows are the
	// drag-drop alternative (reorder, nest under previous sibling, unnest).
	import { setContext } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import BinderLevel from './BinderLevel.svelte';
	import TreeContextMenu from './TreeContextMenu.svelte';
	import ConfirmDialog from '$lib/shared/ConfirmDialog.svelte';
	import { findNode, flattenVisible, type BinderNode } from './tree';
	import { BINDER_CONTEXT_KEY, type BinderContext, type TreeMenuAction } from './types';
	import type { DocStatus, DocumentId, ProjectLabel } from '$lib/shared/types';

	let {
		nodes,
		activeId,
		labels = [],
		onSelect,
		onMove,
		onCreate,
		onRename,
		onDelete,
		onCycleStatus,
		onAddSource = undefined
	}: {
		nodes: BinderNode[];
		activeId: DocumentId | null;
		/** Project label model for CMP-10 label dots (§5). */
		labels?: ProjectLabel[];
		onSelect: (id: DocumentId) => void;
		onMove: (id: DocumentId, parentId: DocumentId | null, index: number) => void;
		onCreate: (parentId: DocumentId | null, index: number) => void;
		onRename: (id: DocumentId, title: string) => void;
		onDelete: (id: DocumentId) => void;
		onCycleStatus: (id: DocumentId, next: DocStatus) => void;
		/** Research import entry (FR-090); book workspaces only. */
		onAddSource?: () => void;
	} = $props();

	// Nodes are expanded unless explicitly collapsed (new nodes open by default).
	const collapsed = new SvelteSet<DocumentId>();
	let focusedId = $state<DocumentId | null>(null);
	let renamingId = $state<DocumentId | null>(null);
	let menu = $state<{ id: DocumentId; x: number; y: number } | null>(null);
	let deleting = $state<BinderNode | null>(null);
	let pendingRefocus = $state<DocumentId | null>(null);
	let treeEl: HTMLDivElement;

	const expandedSet = $derived.by(() => {
		const set = new SvelteSet<DocumentId>();
		const walk = (level: BinderNode[]) => {
			for (const node of level) {
				if (!collapsed.has(node.id)) set.add(node.id);
				walk(node.children);
			}
		};
		walk(nodes);
		return set;
	});
	const rows = $derived(flattenVisible(nodes, expandedSet));
	// Roving tabindex target: last focused row if still visible, else the
	// active document's row, else the first row.
	const focusTargetId = $derived(
		(
			rows.find((r) => r.node.id === focusedId) ??
			rows.find((r) => r.node.id === activeId) ??
			rows[0]
		)?.node.id ?? null
	);

	setContext<BinderContext>(BINDER_CONTEXT_KEY, {
		isExpanded: (id) => expandedSet.has(id),
		toggleExpanded: (id) => {
			if (collapsed.has(id)) collapsed.delete(id);
			else collapsed.add(id);
		},
		isActive: (id) => id === activeId,
		isFocused: (id) => id === focusTargetId,
		isRenaming: (id) => id === renamingId,
		renameActive: () => renamingId !== null,
		select: (id) => {
			focusedId = id;
			onSelect(id);
		},
		setFocused: (id) => (focusedId = id),
		commitRename: (id, title) => {
			if (renamingId !== id) return;
			renamingId = null;
			const trimmed = title.trim();
			if (trimmed !== '') onRename(id, trimmed);
		},
		cancelRename: () => (renamingId = null),
		openMenu: (id, x, y) => {
			focusedId = id;
			menu = { id, x, y };
		},
		move: (id, parentId, index) => onMove(id, parentId, index),
		cycleStatus: (id, next) => onCycleStatus(id, next),
		labelFor: (id) => labels.find((label) => label.id === id)
	});

	function focusRow(id: DocumentId | null | undefined) {
		if (!id) return;
		focusedId = id;
		treeEl.querySelector<HTMLElement>(`[data-row-id="${id}"]`)?.focus();
	}

	// After a keyboard move re-renders the tree, put focus back on the moved row.
	$effect(() => {
		void rows;
		if (!pendingRefocus) return;
		const id = pendingRefocus;
		pendingRefocus = null;
		focusRow(id);
	});

	function onKeydown(event: KeyboardEvent) {
		if (renamingId) return; // the rename input owns the keyboard
		const id = focusTargetId;
		if (!id) return;
		const index = rows.findIndex((r) => r.node.id === id);
		const row = rows[index];
		const loc = findNode(nodes, id);
		if (!row || !loc) return;

		if (event.ctrlKey || event.metaKey) {
			// Keyboard drag-drop alternative (NFR-04).
			if (event.key === 'ArrowUp' && loc.index > 0) {
				event.preventDefault();
				pendingRefocus = id;
				onMove(id, row.parentId, loc.index - 1);
			} else if (event.key === 'ArrowDown' && loc.index < loc.siblings.length - 1) {
				event.preventDefault();
				pendingRefocus = id;
				onMove(id, row.parentId, loc.index + 1);
			} else if (event.key === 'ArrowRight' && loc.index > 0) {
				// Nest under the previous sibling, appended last.
				const newParent = loc.siblings[loc.index - 1];
				event.preventDefault();
				collapsed.delete(newParent.id);
				pendingRefocus = id;
				onMove(id, newParent.id, newParent.children.length);
			} else if (event.key === 'ArrowLeft' && loc.parent) {
				// Unnest: become the sibling right after the old parent.
				const parentLoc = findNode(nodes, loc.parent.id);
				if (parentLoc) {
					event.preventDefault();
					pendingRefocus = id;
					onMove(id, parentLoc.parent?.id ?? null, parentLoc.index + 1);
				}
			}
			return;
		}

		switch (event.key) {
			case 'ArrowDown':
				event.preventDefault();
				focusRow(rows[index + 1]?.node.id);
				break;
			case 'ArrowUp':
				event.preventDefault();
				focusRow(rows[index - 1]?.node.id);
				break;
			case 'ArrowRight':
				event.preventDefault();
				if (row.node.children.length === 0) break;
				if (!expandedSet.has(id)) collapsed.delete(id);
				else focusRow(row.node.children[0]?.id);
				break;
			case 'ArrowLeft':
				event.preventDefault();
				if (row.node.children.length > 0 && expandedSet.has(id)) collapsed.add(id);
				else focusRow(row.parentId);
				break;
			// Enter/Space are NOT handled here — see onActivate (capture phase).
			case 'F2':
				event.preventDefault();
				renamingId = id;
				break;
			case 'Delete':
				event.preventDefault();
				deleting = row.node;
				break;
		}
	}

	// Enter/Space select the focused row. Claimed in the CAPTURE phase because
	// svelte-dnd-action binds those same keys on every draggable row ("start a
	// keyboard drag") and stops the event there — a bubbling handler never sees
	// them, which left rows impossible to open from the keyboard. This tree's
	// drag alternative is Ctrl+arrows (above), so nothing is lost. Only a ROW
	// counts: a control inside one (the tabbable status chip) keeps its own
	// Enter/Space, so status can still be cycled from the keyboard (NFR-04).
	function onActivate(event: KeyboardEvent) {
		if (event.key !== 'Enter' && event.key !== ' ') return;
		if (renamingId || event.ctrlKey || event.metaKey || event.altKey) return;
		const row = event.target;
		if (!(row instanceof HTMLElement) || row.getAttribute('role') !== 'treeitem') return;
		const id = row.dataset.rowId as DocumentId | undefined;
		if (!id) return;
		event.preventDefault();
		event.stopPropagation();
		focusedId = id;
		onSelect(id);
	}
	function onMenuSelect(action: TreeMenuAction) {
		const id = menu?.id;
		menu = null;
		if (!id) return;
		const loc = findNode(nodes, id);
		if (!loc) return;
		if (action === 'rename') {
			renamingId = id;
		} else if (action === 'delete') {
			deleting = loc.node;
		} else if (action === 'new-sibling') {
			onCreate(loc.parent?.id ?? null, loc.index + 1);
		} else if (action === 'new-child') {
			collapsed.delete(id);
			onCreate(id, loc.node.children.length);
		}
	}

	function countSubtree(node: BinderNode): number {
		return node.children.reduce((sum, child) => sum + 1 + countSubtree(child), 0);
	}
</script>

<div class="flex min-h-0 grow flex-col" data-testid="binder">
	<h2
		class="px-3 pt-3 pb-1"
		style="color: var(--text-soft); font-family: var(--font-mono); font-size: var(--fs-100); text-transform: uppercase; letter-spacing: 0.08em;"
	>
		Binder
	</h2>
	<div
		bind:this={treeEl}
		class="min-h-0 grow overflow-auto px-1"
		role="tree"
		aria-label="Binder"
		tabindex="-1"
		onkeydown={onKeydown}
		onkeydowncapture={onActivate}
	>
		<BinderLevel {nodes} parentId={null} depth={0} />
	</div>
	<button
		type="button"
		class="add-root"
		data-testid="binder-add-root"
		onclick={() => onCreate(null, nodes.length)}
	>
		+ New chapter
	</button>
	{#if onAddSource}
		<button type="button" class="add-root" data-testid="binder-add-source" onclick={onAddSource}>
			+ Research source
		</button>
	{/if}
</div>

{#if menu}
	<TreeContextMenu x={menu.x} y={menu.y} onSelect={onMenuSelect} onClose={() => (menu = null)} />
{/if}

{#if deleting}
	{@const nested = countSubtree(deleting)}
	<ConfirmDialog
		title="Delete document"
		message={`Delete “${deleting.doc.title}”${
			nested > 0 ? ` and ${nested} nested document${nested === 1 ? '' : 's'}` : ''
		}? This can't be undone.`}
		confirmLabel="Delete"
		danger
		onConfirm={() => {
			const node = deleting;
			deleting = null;
			if (node) onDelete(node.id);
		}}
		onClose={() => (deleting = null)}
	/>
{/if}

<style>
	.add-root {
		margin: 0.35rem 0.5rem 0.4rem 2rem;
		padding: 0.3rem 0.5rem;
		border: 1px dashed var(--border);
		border-radius: var(--radius);
		color: var(--text-soft);
		font-size: var(--fs-200);
		cursor: pointer;
		text-align: left;
	}
	.add-root:hover {
		background: var(--surface);
	}
</style>
