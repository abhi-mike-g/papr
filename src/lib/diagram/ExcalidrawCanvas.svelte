<script lang="ts">
	// Thin Svelte host for the lazy React island (DR-001, NFR-01): shimmer →
	// dynamic import → createExcalidrawHost. Owns the FR-031-style save
	// lifecycle: debounced scene save (~500 ms) + SVG thumbnail through
	// diagram-repo, flushed on page hide and on destroy (route leave / pane
	// close). ownerRef = project id (standalone, FR-040) or excalidrawEmbed
	// node id (FR-044); the scene reloads from OPFS byte-faithfully (FR-045).
	import { onMount } from 'svelte';
	import type { ExcalidrawHost } from './excalidraw-host';
	import { notifyDiagramSaved } from './dock.svelte';
	import { createDebouncedSaver } from '$lib/editor/debounced-saver';
	import { getDiagramByOwner, getSceneBlobByOwner, saveScene } from '$lib/persistence/diagram-repo';
	import { getTheme } from '$lib/settings/theme.svelte';
	import type { DiagramId } from '$lib/shared/types';

	let { ownerRef, label = 'Diagram canvas' }: { ownerRef: string; label?: string } = $props();

	let container: HTMLDivElement;
	let phase = $state<'loading' | 'ready' | 'error'>('loading');
	let host: ExcalidrawHost | null = null;
	let diagramId: DiagramId | undefined;
	const theme = getTheme();

	const saver = createDebouncedSaver<number>(async () => {
		if (!host) return;
		// serialize() and the thumbnail's api reads run synchronously, so a
		// flush issued during teardown still captures the final scene.
		const json = host.serialize();
		if (json === null) return;
		const thumbnail = (await host.exportThumbnail()) ?? undefined;
		const record = await saveScene({
			id: diagramId,
			ownerRef,
			scene: new Blob([json], { type: 'application/json' }),
			thumbnail
		});
		diagramId = record.id;
		notifyDiagramSaved(ownerRef);
	});

	/** Persist any pending edit now (Esc close, route leave — FR-031 pattern). */
	export async function flush(): Promise<void> {
		await saver.flush();
	}

	/** Imperative access for pane chrome (Esc heuristics); null until ready. */
	export function api(): Awaited<ExcalidrawHost['whenReady']> | null {
		return readyApi;
	}

	let readyApi: Awaited<ExcalidrawHost['whenReady']> | null = null;

	onMount(() => {
		let cancelled = false;
		void (async () => {
			try {
				const record = await getDiagramByOwner(ownerRef);
				diagramId = record?.id;
				const blob = record ? await getSceneBlobByOwner(ownerRef) : null;
				const json = blob ? await blob.text() : null;
				const { createExcalidrawHost } = await import('./excalidraw-host');
				if (cancelled) return;
				const created = createExcalidrawHost({
					container,
					initialDataJSON: json,
					theme: theme.current,
					onChange: () => saver.schedule(Date.now())
				});
				host = created;
				readyApi = await created.whenReady;
				if (cancelled) return;
				phase = 'ready';
			} catch {
				phase = 'error';
			}
		})();

		const flushOnHide = () => {
			if (document.visibilityState === 'hidden') void saver.flush();
		};
		const flushNow = () => void saver.flush();
		document.addEventListener('visibilitychange', flushOnHide);
		window.addEventListener('pagehide', flushNow);
		return () => {
			cancelled = true;
			document.removeEventListener('visibilitychange', flushOnHide);
			window.removeEventListener('pagehide', flushNow);
			// Flush before unmounting the root — the save's api reads are sync.
			void saver.flush();
			host?.destroy();
			host = null;
			readyApi = null;
		};
	});

	// Excalidraw's canvas tracks papr's theme (FR-121, CLAUDE.md theming).
	$effect(() => {
		const current = theme.current;
		host?.setTheme(current);
	});
</script>

<div class="canvas-wrap" data-testid="excalidraw-canvas" data-owner={ownerRef} aria-label={label}>
	<!-- The host div carries the __paprExcalidraw e2e hook once ready. -->
	<div bind:this={container} class="host" data-testid="excalidraw-host"></div>
	{#if phase === 'loading'}
		<div class="shimmer" aria-hidden="true" data-testid="diagram-loading"></div>
	{:else if phase === 'error'}
		<div class="error" role="alert">Couldn't load the diagram editor. Reload to try again.</div>
	{/if}
</div>

<style>
	.canvas-wrap {
		position: relative;
		height: 100%;
		min-height: 0;
	}
	.host {
		position: absolute;
		inset: 0;
	}
	/* Light token mapping through Excalidraw's public CSS variables only —
	   no deep surgery into internal class names (DR-004, FR-041). */
	.host :global(.excalidraw) {
		--color-primary: var(--accent);
		--color-primary-darker: var(--accent);
		--color-primary-darkest: var(--accent);
		--color-primary-light: var(--accent-soft);
	}
	.shimmer {
		position: absolute;
		inset: 0;
		background: linear-gradient(90deg, var(--fill) 25%, var(--surface) 50%, var(--fill) 75%);
		background-size: 200% 100%;
		animation: shimmer 1.2s linear infinite;
	}
	@keyframes shimmer {
		from {
			background-position: 200% 0;
		}
		to {
			background-position: -200% 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.shimmer {
			animation: none;
		}
	}
	.error {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 1rem;
		text-align: center;
		color: var(--status-todo);
		font-size: var(--fs-200);
	}
</style>
