<script lang="ts">
	// SCR-07 docked source viewer (FR-091, INT-01): selecting a research node
	// docks this pane on the right — the editor pane never moves. Dispatches by
	// asset kind: pdf → pdf.js (lazy), image → preview, web → sanitized reader.
	// States: loading / loaded / empty / error.
	import ImageViewer from './ImageViewer.svelte';
	import WebViewer from './WebViewer.svelte';
	import { assetForDocument } from './import-source';
	import { getAssetBlob } from '$lib/persistence/asset-repo';
	import type { AssetRecord, DocumentRecord, ProjectId } from '$lib/shared/types';

	let {
		projectId,
		doc,
		onClose
	}: {
		projectId: ProjectId;
		doc: DocumentRecord;
		onClose: () => void;
	} = $props();

	const KIND_GLYPH: Record<AssetRecord['kind'], string> = { pdf: '⎘', image: '▣', web: '⌘' };

	let phase = $state<'loading' | 'ready' | 'empty' | 'error'>('loading');
	let asset = $state<AssetRecord | null>(null);
	let blob = $state<Blob | null>(null);

	// Re-resolve when the selected source changes; async continuation guarded
	// against a stale selection.
	$effect(() => {
		const id = doc.id;
		phase = 'loading';
		asset = null;
		blob = null;
		void (async () => {
			try {
				const found = await assetForDocument(projectId, id);
				const data = found ? await getAssetBlob(found.id) : null;
				if (doc.id !== id) return;
				if (!found || !data) {
					phase = 'empty';
					return;
				}
				asset = found;
				blob = data;
				phase = 'ready';
			} catch {
				if (doc.id === id) phase = 'error';
			}
		})();
	});
</script>

<div class="viewer" data-testid="research-viewer">
	<header class="head">
		<span class="glyph" aria-hidden="true">{asset ? KIND_GLYPH[asset.kind] : '⌕'}</span>
		<span class="name" title={doc.title}>{doc.title}</span>
		<button
			type="button"
			class="close"
			aria-label="Close source viewer"
			data-testid="viewer-close"
			onclick={onClose}
		>
			✕
		</button>
	</header>
	<div class="body">
		{#if phase === 'loading'}
			<p class="note" data-testid="viewer-loading" aria-busy="true">Opening source…</p>
		{:else if phase === 'empty'}
			<p class="note" data-testid="viewer-empty">
				No stored file for this source. Re-import it from the binder.
			</p>
		{:else if phase === 'error'}
			<p class="note" data-testid="viewer-error" role="alert">
				Couldn't open this source. Your file is still stored — try again.
			</p>
		{:else if asset && blob}
			{#if asset.kind === 'pdf'}
				<!-- pdf.js is heavy — the whole viewer module lazy-loads (NFR-01). -->
				{#await import('./PdfViewer.svelte')}
					<p class="note" aria-busy="true">Loading PDF viewer…</p>
				{:then module}
					<module.default {blob} />
				{:catch}
					<p class="note" role="alert">Couldn't load the PDF viewer.</p>
				{/await}
			{:else if asset.kind === 'image'}
				<ImageViewer {blob} alt={doc.title} />
			{:else}
				<WebViewer {blob} sourceUrl={String(asset.meta['url'] ?? '')} />
			{/if}
		{/if}
	</div>
</div>

<style>
	.viewer {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
	}
	.head {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.45rem 0.6rem;
		border-bottom: 1px solid var(--border);
		background: var(--surface);
	}
	.glyph {
		color: var(--text-soft);
		font-family: var(--font-mono);
	}
	.name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-family: var(--font-mono);
		font-size: var(--fs-100);
	}
	.close {
		flex: none;
		width: 1.4rem;
		height: 1.4rem;
		border-radius: var(--radius-sm);
		color: var(--text-soft);
		cursor: pointer;
	}
	.close:hover {
		background: var(--fill);
		color: var(--text);
	}
	.close:focus-visible {
		outline: 2px solid var(--accent-soft);
	}
	.body {
		flex: 1;
		min-height: 0;
		overflow: auto;
	}
	.note {
		padding: 1rem;
		color: var(--text-soft);
		font-size: var(--fs-200);
	}
</style>
