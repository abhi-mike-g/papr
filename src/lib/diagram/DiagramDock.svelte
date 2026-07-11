<script lang="ts">
	// CMP-18: the draw-alongside pane (FR-042) and its floating form (FR-043,
	// INT-06). ONE element serves both — floating only switches the section to
	// fixed positioning, so the React root (and any in-progress scene) is never
	// remounted across the dock⇄float move. Esc closes after a flush; while
	// Excalidraw itself is using Esc (text editing, active tool, a selection to
	// dismiss — INT-07), the pane stays open and lets the canvas walk back to
	// plain first.
	import ExcalidrawCanvas from './ExcalidrawCanvas.svelte';
	import { closeDiagramDock, getDiagramDock, setDiagramDockFloating } from './dock.svelte';

	const dock = getDiagramDock();
	let canvas = $state<ExcalidrawCanvas | null>(null);

	async function close() {
		await canvas?.flush();
		closeDiagramDock();
	}

	function excalidrawOwnsEscape(target: EventTarget | null): boolean {
		if (!(target instanceof Element) || !target.closest('.excalidraw')) return false;
		const api = canvas?.api();
		if (!api) return false;
		const state = api.getAppState();
		if (state.editingTextElement || state.openMenu || state.openDialog) return true;
		if (state.activeTool.type !== 'selection') return true;
		return Object.values(state.selectedElementIds).some(Boolean);
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape' || event.defaultPrevented) return;
		if (excalidrawOwnsEscape(event.target)) return;
		event.stopPropagation();
		void close();
	}

	// Opening moves focus into the pane (dialog semantics) — it also parks
	// stray keystrokes here instead of on the still-node-selected embed in the
	// document, where they would replace the node.
	function focusSelf(el: HTMLElement) {
		el.focus();
	}
</script>

{#if dock.ownerRef}
	{#key dock.ownerRef}
		<div
			class="dock"
			class:floating={dock.floating}
			data-testid="diagram-dock"
			data-floating={dock.floating}
			role="dialog"
			aria-label="Diagram editor"
			tabindex="-1"
			use:focusSelf
			onkeydown={onKeydown}
		>
			<header class="chrome">
				<span class="title">diagram</span>
				<span class="grow"></span>
				<button
					type="button"
					class="ctl"
					data-testid="dock-float-toggle"
					aria-pressed={dock.floating}
					title={dock.floating ? 'Dock beside the document' : 'Float as a window'}
					aria-label={dock.floating ? 'Dock beside the document' : 'Float as a window'}
					onclick={() => setDiagramDockFloating(!dock.floating)}
				>
					{dock.floating ? '⇥' : '⧉'}
				</button>
				<button
					type="button"
					class="ctl"
					data-testid="dock-close"
					title="Close (Esc)"
					aria-label="Close diagram editor"
					onclick={() => void close()}
				>
					✕
				</button>
			</header>
			<div class="body">
				<ExcalidrawCanvas bind:this={canvas} ownerRef={dock.ownerRef} label="Embedded diagram" />
			</div>
		</div>
	{/key}
{/if}

<style>
	.dock {
		display: flex;
		flex-direction: column;
		min-height: 0;
		flex: 0 0 clamp(320px, 42%, 720px);
		border-left: 1px solid var(--border);
		background: var(--surface);
	}
	.dock.floating {
		position: fixed;
		right: 1.25rem;
		bottom: 2.5rem;
		z-index: 45;
		width: min(620px, 90vw);
		height: min(460px, 80vh);
		min-width: 340px;
		min-height: 260px;
		max-width: 95vw;
		max-height: 90vh;
		flex: none;
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-2);
		/* Both-dims resizable (FR-043): native handle; right/bottom anchoring
		   keeps the handle under the cursor while the window grows left/up. */
		resize: both;
		overflow: hidden;
	}
	.chrome {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.25rem 0.5rem;
		border-bottom: 1px solid var(--border);
		background: var(--fill);
	}
	.title {
		color: var(--text-soft);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
	}
	.grow {
		flex: 1;
	}
	.ctl {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 1.6rem;
		height: 1.6rem;
		border-radius: var(--radius-sm);
		color: var(--text-soft);
		cursor: pointer;
	}
	.ctl:hover {
		background: var(--accent-soft);
		color: var(--text);
	}
	.body {
		min-height: 0;
		flex: 1;
	}
</style>
