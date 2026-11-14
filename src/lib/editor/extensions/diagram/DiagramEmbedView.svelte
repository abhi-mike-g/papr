<script lang="ts">
	// FR-044 embed view. States: empty placeholder (no drawing yet) · thumbnail
	// (stored SVG rendered inline — never loads the Excalidraw island) ·
	// selected (outline + Remove). Click selects the node; double-click (or
	// Enter via the extension shortcut) opens the draw-alongside pane; saves
	// from the pane refresh the thumbnail live via the dock's saved signal.
	import { onDestroy } from 'svelte';
	import type { BlockViewProps } from '../svelte-node-view.svelte';
	import { closeDiagramDock, getDiagramDock, openDiagramDock } from '$lib/diagram/dock.svelte';
	import { getThumbnailBlobByOwner } from '$lib/persistence/diagram-repo';

	let { block, deleteNode, selectSelf }: BlockViewProps = $props();

	const embedId = $derived(block.node.attrs.embedId as string);
	const dock = getDiagramDock();

	let thumbnailUrl = $state<string | null>(null);

	function setThumbnail(blob: Blob | null) {
		if (thumbnailUrl) URL.revokeObjectURL(thumbnailUrl);
		thumbnailUrl = blob ? URL.createObjectURL(blob) : null;
	}

	let loadSeq = 0;
	async function loadThumbnail(id: string) {
		const seq = ++loadSeq;
		const blob = await getThumbnailBlobByOwner(id);
		if (seq !== loadSeq) return;
		setThumbnail(blob);
	}

	// Initial load per embed id, plus a refresh whenever the dock persists
	// THIS diagram (unrelated saves must not suppress a fresh mount's load).
	let initializedFor: string | null = null;
	$effect(() => {
		const id = embedId;
		const tick = dock.savedTick;
		if (initializedFor !== id) {
			initializedFor = id;
			void loadThumbnail(id);
			return;
		}
		if (tick > 0 && dock.savedOwner === id) void loadThumbnail(id);
	});

	onDestroy(() => setThumbnail(null));

	function open() {
		if (block.editable) openDiagramDock(embedId);
	}

	function remove() {
		if (dock.ownerRef === embedId) closeDiagramDock();
		// The scene is deliberately NOT deleted here. Undo re-inserts this node
		// with the same embedId and must find its drawing again — deleting now
		// turned "Remove, then Ctrl+Z" into an empty placeholder with the drawing
		// gone for good (and raced the dock's own closing save). The orphan GC
		// (persistence/diagram-gc) collects the record + OPFS blobs once the
		// node is really gone — the same path a keyboard delete takes (FR-044).
		deleteNode();
	}
</script>

<div
	class="embed"
	class:selected={block.selected}
	data-testid="diagram-embed"
	data-embed-id={embedId}
	data-block-interactive
>
	{#if thumbnailUrl}
		<button
			type="button"
			class="thumb"
			aria-label="Diagram — press Enter or double-click to edit"
			data-testid="diagram-thumbnail"
			onclick={selectSelf}
			ondblclick={open}
			onkeydown={(e) => {
				if (e.key === 'Enter') {
					e.preventDefault();
					open();
				}
			}}
		>
			<img src={thumbnailUrl} alt="Diagram" draggable="false" />
		</button>
	{:else}
		<button
			type="button"
			class="empty"
			data-testid="diagram-empty"
			onclick={() => {
				selectSelf();
				open();
			}}
		>
			◇ Diagram <span class="hint">{block.editable ? '— click to draw' : ''}</span>
		</button>
	{/if}
	{#if block.selected && block.editable}
		<button type="button" class="remove" data-testid="diagram-remove" onclick={remove}>
			Remove
		</button>
	{/if}
</div>

<style>
	.embed {
		position: relative;
		margin: 0.75em 0;
		border-radius: var(--radius);
	}
	.embed.selected {
		outline: 2px solid var(--accent);
	}
	.thumb {
		display: block;
		width: 100%;
		padding: 0.5rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		cursor: pointer;
	}
	.thumb:hover {
		border-color: var(--accent-soft);
	}
	.thumb img {
		display: block;
		margin: 0 auto;
		max-width: 100%;
		max-height: 22rem;
	}
	.empty {
		display: block;
		width: 100%;
		padding: 1.1rem 0.75rem;
		border: 1px dashed var(--border);
		border-radius: var(--radius);
		color: var(--text-soft);
		font-size: var(--fs-300);
		text-align: center;
		cursor: pointer;
	}
	.empty:hover {
		background: var(--fill);
	}
	.hint {
		font-family: var(--font-mono);
		font-size: var(--fs-100);
	}
	.remove {
		position: absolute;
		top: -0.4rem;
		right: -0.4rem;
		padding: 0.1rem 0.45rem;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--status-todo);
		font-size: var(--fs-100);
		cursor: pointer;
	}
</style>
