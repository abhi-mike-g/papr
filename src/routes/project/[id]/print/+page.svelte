<script lang="ts">
	// Rich-text PDF pipeline (FR-101, DR-007): paged.js chunks the exported
	// HTML into real pages, then the BROWSER's print dialog produces the PDF —
	// selectable text by construction, never rasterization. Opened from the
	// Export menu in its own tab; `?noprint` skips the automatic print() call.
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { getDocument } from '$lib/persistence/document-repo';
	import { getProject } from '$lib/persistence/project-repo';
	import { getThumbnailBlobByOwner } from '$lib/persistence/diagram-repo';
	import type { DocumentId, PmDocJson, ProjectId } from '$lib/shared/types';

	let host: HTMLDivElement;
	let phase = $state<'working' | 'ready' | 'error'>('working');
	let title = $state('papr');

	onMount(() => {
		void (async () => {
			try {
				const projectId = page.params.id as ProjectId;
				const docId = page.url.searchParams.get('doc') as DocumentId | null;
				const project = await getProject(projectId);
				const doc = docId ? await getDocument(docId) : undefined;
				if (!project || !doc || typeof doc.content !== 'object') {
					phase = 'error';
					return;
				}
				title = doc.title || project.name;
				document.title = `${title} — print`;

				// Render machinery is heavy — this route lazy-loads all of it.
				const [{ renderHtmlBody, DOC_CSS }, { collectEmbedIds }, { collectFontIds }, { loadFont }] =
					await Promise.all([
						import('$lib/editor/export/render'),
						import('$lib/persistence/export'),
						import('$lib/fonts/catalog'),
						import('$lib/fonts/font-loader.svelte')
					]);
				// FR-034: load the document's fonts and WAIT until they are ready
				// before printing — otherwise the PDF silently falls back.
				await Promise.all([...collectFontIds(doc.content)].map((id) => loadFont(id)));
				const diagrams: Record<string, string> = {};
				for (const embedId of collectEmbedIds(doc.content)) {
					const blob = await getThumbnailBlobByOwner(embedId);
					if (blob) diagrams[embedId] = await blob.text();
				}
				const body = renderHtmlBody(doc.content as PmDocJson, { title, diagrams });

				const { Previewer } = await import('pagedjs');
				await new Previewer().preview(
					`<h1 class="doc-title">${title.replace(/</g, '&lt;')}</h1>${body}`,
					[{ 'papr-doc-css': `${DOC_CSS}\n main { margin: 0; max-width: none; }` }],
					host
				);
				// Ensure every @font-face used has finished loading + laying out.
				if (document.fonts?.ready) await document.fonts.ready;
				phase = 'ready';
				if (!page.url.searchParams.has('noprint')) window.print();
			} catch {
				phase = 'error';
			}
		})();
	});
</script>

<div class="print-root" data-testid="print-view" data-print-state={phase}>
	{#if phase === 'working'}
		<p class="note" aria-busy="true">Preparing pages…</p>
	{:else if phase === 'error'}
		<p class="note" role="alert" data-testid="print-error">
			Couldn't prepare this document for printing.
		</p>
	{/if}
	<div bind:this={host} class="paged-host"></div>
</div>

<style>
	/* Screen preview chrome only — pagedjs' own print styles take over on print. */
	.print-root {
		min-height: 100vh;
		background: var(--fill);
		padding: 1rem 0;
	}
	.note {
		text-align: center;
		color: var(--text-soft);
		font-size: var(--fs-200);
	}
	.paged-host :global(.pagedjs_page) {
		background: white;
		color: black;
		margin: 0.5rem auto;
		box-shadow: var(--shadow-2);
	}
	@media print {
		.print-root {
			background: none;
			padding: 0;
		}
		.paged-host :global(.pagedjs_page) {
			margin: 0;
			box-shadow: none;
		}
	}
</style>
