<script lang="ts">
	// CMP-23 exact export preview (FR-035, INT-11, DR-012): the document as
	// discrete pages, through the same paged.js pipeline the /print PDF route
	// runs — so what this shows is what exports.
	//
	// READ-ONLY, and now honestly so. Print Layout used to BE this component,
	// which made read-only-ness a wall the writer walked into; editing lives in
	// the page layout now, and this is a transient look you ask for. It answers
	// exactly one question — "where does it REALLY break?" — which is the one
	// question the editable layout's measured breaks cannot answer (DR-012).
	//
	// The pipeline module is dynamically imported so paged.js and the renderer
	// never enter the editor chunk (NFR-01).
	import { getDocument } from '$lib/persistence/document-repo';
	import { estimateWords, paginateGuard, PAGINATE_WARN_WORDS } from './layout-view';
	import type { PageSetup } from './page-setup';
	import type { DocumentId, PmDocJson } from '$lib/shared/types';

	let {
		docId,
		title,
		setup,
		onClose
	}: {
		docId: DocumentId;
		title: string;
		setup: PageSetup;
		/** Back to writing — the way out, always visible. */
		onClose: () => void;
	} = $props();

	type Phase = 'loading' | 'fonts' | 'paginating' | 'confirm' | 'ready' | 'error';

	let host = $state<HTMLDivElement | null>(null);
	let phase = $state<Phase>('loading');
	let pages = $state(0);
	let words = $state(0);
	let fontsStatus = $state('');
	/** Set by "Paginate anyway" past the confirm threshold (NFR-06). */
	let forced = $state(false);

	const slow = $derived(phase !== 'confirm' && words >= PAGINATE_WARN_WORDS);

	async function run(target: HTMLElement, id: DocumentId, pageSetup: PageSetup, force: boolean) {
		phase = 'loading';
		pages = 0;
		const record = await getDocument(id);
		if (!record) {
			phase = 'error';
			return;
		}
		// A document nobody has typed into yet still carries `createDocument`'s
		// empty-string default rather than ProseMirror JSON. That is an EMPTY
		// DOCUMENT, not a failure — paginate one blank page instead of claiming
		// something went wrong, which is what a fresh note used to be told.
		const content: PmDocJson =
			typeof record.content === 'object' && record.content !== null
				? (record.content as PmDocJson)
				: { type: 'doc', content: [] };
		words = estimateWords(content);
		// NFR-06: a very long document does not start paginating until asked —
		// silence would be indistinguishable from a hang.
		if (paginateGuard(words) === 'confirm' && !force) {
			phase = 'confirm';
			return;
		}
		const { renderPagedDocument } = await import('./paginate');
		const result = await renderPagedDocument({
			host: target,
			content,
			title,
			setup: pageSetup,
			// The /print route leads the PDF with the document title. So must this
			// — the heading takes real room on page one, and a preview paginated
			// without it puts every later break somewhere the PDF does not.
			includeTitle: true,
			onPhase: (next) => (phase = next)
		});
		pages = result.pages;
		fontsStatus = result.fontsStatus;
		phase = 'ready';
	}

	$effect(() => {
		// Tracked reads only: re-paginate when the document, the page setup, or
		// the reader's "anyway" changes. `phase`/`pages` are written by the async
		// continuation and deliberately never read here (self-retrigger, CLAUDE.md).
		const target = host;
		const id = docId;
		const pageSetup = setup;
		const force = forced;
		if (!target) return;
		let cancelled = false;
		void run(target, id, pageSetup, force).catch(() => {
			if (!cancelled) phase = 'error';
		});
		return () => {
			cancelled = true;
		};
	});

	// Esc closes the preview (INT-11) — it is a look, not a place.
	function onKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') onClose();
	}
</script>

<svelte:window onkeydown={onKeydown} />

<div
	class="exact-preview"
	data-testid="exact-preview"
	data-preview-state={phase}
	data-fonts-status={fontsStatus}
	data-pages={pages}
>
	<div class="caption">
		<!-- Both halves of the contract, because both are load-bearing: you cannot
		     type here, and THIS is the surface the PDF agrees with. The mirror of
		     the page column's caption, which says approximate and points here. -->
		<span class="badge" data-testid="preview-readonly">
			Exact export preview — read-only · <strong>matches your exported PDF</strong>
		</span>
		{#if phase === 'ready'}
			<span class="count" data-testid="preview-page-count">
				{pages}
				{pages === 1 ? 'page' : 'pages'}
			</span>
		{/if}
		<button type="button" class="close" data-testid="preview-close" onclick={onClose}>
			Close
		</button>
	</div>

	{#if phase === 'confirm'}
		<div class="panel" data-testid="preview-confirm">
			<p>
				This document is very long (about {words.toLocaleString()} words). Laying it out into pages will
				take a while.
			</p>
			<button
				type="button"
				class="close"
				data-testid="preview-force"
				onclick={() => (forced = true)}
			>
				Paginate anyway
			</button>
		</div>
	{:else if phase === 'error'}
		<p class="panel" role="alert" data-testid="preview-error">
			Couldn't lay this document out into pages. Your text is safe — close the preview and keep
			writing.
		</p>
	{:else if phase !== 'ready'}
		<p class="panel" aria-busy="true" data-testid="preview-loading">
			Paginating…{#if slow}<br /><span class="soft"
					>This is a long document — it may take a moment.</span
				>{/if}
		</p>
	{/if}

	<!-- paged.js writes the pages here. Static markup: no contenteditable, no
	     caret — but selectable, because it is a document, not a picture. -->
	<div
		bind:this={host}
		class="pages"
		class:building={phase !== 'ready'}
		role="document"
		aria-label={`${title} — exact export preview, read-only`}
		data-testid="preview-pages"
	></div>
</div>

<style>
	.exact-preview {
		height: 100%;
		overflow: auto;
		background: var(--fill);
	}
	.caption {
		position: sticky;
		top: 0;
		z-index: 2;
		display: flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.4rem 0.9rem;
		border-bottom: 1px solid var(--border);
		background: var(--surface);
	}
	.badge {
		color: var(--text-soft);
		font-size: var(--fs-200);
	}
	.badge strong {
		color: var(--text);
		font-weight: 500;
	}
	.count {
		margin-right: auto;
		color: var(--text-soft);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
	}
	/* Keeps Close at the right edge before the count exists (loading/confirm). */
	.badge:last-of-type {
		margin-right: auto;
	}
	.close {
		padding: 0.2rem 0.6rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--fill);
		color: var(--text);
		font-size: var(--fs-200);
		cursor: pointer;
		white-space: nowrap;
	}
	.close:hover {
		background: var(--accent-soft);
	}
	.close:focus-visible {
		outline: 2px solid var(--accent);
	}
	.panel {
		max-width: 34rem;
		margin: 2.5rem auto;
		padding: 1rem 1.25rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		color: var(--text-soft);
		font-size: var(--fs-200);
		text-align: center;
	}
	.panel .close {
		margin-top: 0.75rem;
	}
	.soft {
		font-size: var(--fs-100);
	}
	.pages {
		padding: 1.25rem 0 2.5rem;
		counter-reset: papr-page;
	}
	/* Hidden while paginating, but STILL LAID OUT: paged.js measures the DOM to
	   place breaks, and `display: none` gives it nothing to measure. */
	.building {
		visibility: hidden;
	}

	/* Page chrome — production tokens, never the wireframe sketch skin. */
	.pages :global(.pagedjs_page) {
		counter-increment: papr-page;
		position: relative;
		margin: 0 auto 2.25rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		box-shadow: var(--shadow-2);
	}
	/* The page number belongs to the PREVIEW, not the document: it sits under
	   the sheet, so exports gain no footer (headers/footers are out of scope). */
	.pages :global(.pagedjs_page)::after {
		content: 'Page ' counter(papr-page);
		position: absolute;
		right: 0;
		bottom: -1.4rem;
		left: 0;
		text-align: center;
		color: var(--text-soft);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
	}
	/* Margin guide: shows where the text block sits inside the sheet. */
	.pages :global(.pagedjs_area) {
		outline: 1px dashed var(--border);
		outline-offset: 0;
	}
	.pages :global(.pagedjs_page_content) {
		color: var(--text);
	}
</style>
