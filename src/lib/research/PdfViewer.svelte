<script lang="ts">
	// CMP-17 PDF viewer (FR-091): pdf.js (the reserved pdfjs-dist use, lazy via
	// this module) renders page thumbnails + the active page. States: loading,
	// page-active, error.
	import { onMount } from 'svelte';
	import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
	import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';

	let { blob }: { blob: Blob } = $props();

	let phase = $state<'loading' | 'ready' | 'error'>('loading');
	let pageCount = $state(0);
	let activePage = $state(1);
	let pageHost: HTMLDivElement;
	let pageCanvas: HTMLCanvasElement;
	let thumbHosts: (HTMLCanvasElement | null)[] = $state([]);
	let task: PDFDocumentLoadingTask | null = null;
	let pdf: PDFDocumentProxy | null = null;
	let renderEpoch = 0;

	// The one page canvas lives in the template (Svelte owns the DOM); renders
	// draw into it and are epoch-guarded against overlapping page switches.
	async function renderPage(pageNumber: number) {
		if (!pdf) return;
		const epoch = ++renderEpoch;
		const page = await pdf.getPage(pageNumber);
		const width = pageHost.clientWidth || 320;
		const base = page.getViewport({ scale: 1 });
		const scale = (width / base.width) * (window.devicePixelRatio || 1);
		const viewport = page.getViewport({ scale });
		const canvas = document.createElement('canvas');
		canvas.width = viewport.width;
		canvas.height = viewport.height;
		await page.render({ canvas, viewport }).promise;
		if (epoch !== renderEpoch) return;
		pageCanvas.width = canvas.width;
		pageCanvas.height = canvas.height;
		pageCanvas.getContext('2d')?.drawImage(canvas, 0, 0);
	}

	async function renderThumbs() {
		if (!pdf) return;
		for (let i = 1; i <= pdf.numPages; i++) {
			const canvas = thumbHosts[i - 1];
			if (!canvas) continue;
			const page = await pdf.getPage(i);
			const base = page.getViewport({ scale: 1 });
			const viewport = page.getViewport({ scale: 96 / base.width });
			canvas.width = viewport.width;
			canvas.height = viewport.height;
			await page.render({ canvas, viewport }).promise;
		}
	}

	onMount(() => {
		let disposed = false;
		void (async () => {
			try {
				const pdfjs = await import('pdfjs-dist');
				pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
				const data = await blob.arrayBuffer();
				task = pdfjs.getDocument({ data });
				const loaded = await task.promise;
				if (disposed) return;
				pdf = loaded;
				pageCount = pdf.numPages;
				phase = 'ready';
				await renderPage(1);
				await renderThumbs();
			} catch {
				if (!disposed) phase = 'error';
			}
		})();
		return () => {
			disposed = true;
			void task?.destroy();
		};
	});

	function selectPage(pageNumber: number) {
		activePage = pageNumber;
		void renderPage(pageNumber);
	}
</script>

<div class="pdf" data-testid="pdf-viewer">
	{#if phase === 'loading'}
		<p class="note" data-testid="pdf-loading" aria-busy="true">Rendering PDF…</p>
	{:else if phase === 'error'}
		<p class="note" role="alert" data-testid="pdf-error">Couldn't render this PDF.</p>
	{/if}
	<div class="split" class:hidden={phase !== 'ready'}>
		<div class="thumbs" role="listbox" aria-label="PDF pages" aria-orientation="vertical">
			{#each Array.from({ length: pageCount }, (_, n) => n) as index (index)}
				<button
					type="button"
					class="thumb"
					class:active={activePage === index + 1}
					role="option"
					aria-selected={activePage === index + 1}
					aria-label={`Page ${index + 1}`}
					data-testid="pdf-thumb"
					onclick={() => selectPage(index + 1)}
				>
					<canvas bind:this={thumbHosts[index]}></canvas>
					<span class="num">{index + 1}</span>
				</button>
			{/each}
		</div>
		<div class="page" bind:this={pageHost} data-testid="pdf-page" aria-label={`Page ${activePage}`}>
			<canvas bind:this={pageCanvas} class="page-canvas"></canvas>
		</div>
	</div>
</div>

<style>
	.pdf {
		height: 100%;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	.note {
		padding: 1rem;
		color: var(--text-soft);
		font-size: var(--fs-200);
	}
	.split {
		flex: 1;
		min-height: 0;
		display: flex;
	}
	.split.hidden {
		display: none;
	}
	.thumbs {
		width: 4.6rem;
		flex: none;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		padding: 0.4rem;
		border-right: 1px solid var(--border);
		background: var(--fill);
	}
	.thumb {
		position: relative;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		overflow: hidden;
		cursor: pointer;
		background: var(--surface);
	}
	.thumb canvas {
		display: block;
		width: 100%;
	}
	.thumb.active {
		outline: 2px solid var(--accent);
	}
	.thumb:focus-visible {
		outline: 2px solid var(--accent-soft);
	}
	.num {
		position: absolute;
		right: 2px;
		bottom: 2px;
		padding: 0 0.25rem;
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text-soft);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
	}
	.page {
		flex: 1;
		min-width: 0;
		overflow: auto;
		padding: 0.6rem;
		background: var(--bg);
	}
	.page-canvas {
		display: block;
		width: 100%;
		border: 1px solid var(--border);
		background: white;
	}
</style>
