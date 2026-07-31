<script lang="ts">
	// Rich-text PDF pipeline (FR-101, DR-007): paged.js chunks the exported HTML
	// into real pages, then the BROWSER's print dialog produces the PDF —
	// selectable text by construction, never rasterization. Opened from the
	// Export menu in its own tab; `?noprint` skips the automatic print() call.
	//
	// The render + pagination itself lives in `editor/print/paginate.ts`, shared
	// verbatim with the in-app Print Layout view (FR-035) — including the page
	// setup and the fonts-before-pagination invariant — so preview and export
	// agree by construction rather than by coincidence.
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { getDocument } from '$lib/persistence/document-repo';
	import { getProject } from '$lib/persistence/project-repo';
	import { readPageSetup } from '$lib/editor/print/page-setup';
	import type { DocumentId, PmDocJson, ProjectId } from '$lib/shared/types';

	let host: HTMLDivElement;
	let phase = $state<'working' | 'ready' | 'error'>('working');
	let fontsStatus = $state('');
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

				// Heavy machinery (renderer, fonts, paged.js) is behind this import.
				const { renderPagedDocument } = await import('$lib/editor/print/paginate');
				const result = await renderPagedDocument({
					host,
					content: doc.content as PmDocJson,
					title,
					setup: readPageSetup(project),
					includeTitle: true
				});
				fontsStatus = result.fontsStatus;
				phase = 'ready';
				if (!page.url.searchParams.has('noprint')) window.print();
			} catch {
				phase = 'error';
			}
		})();
	});
</script>

<div
	class="print-root"
	data-testid="print-view"
	data-print-state={phase}
	data-fonts-status={fontsStatus}
>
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
