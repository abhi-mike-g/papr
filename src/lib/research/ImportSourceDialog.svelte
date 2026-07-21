<script lang="ts">
	// Source import dialog (FR-090): pick a kind — PDF/image via the file
	// picker (binary → OPFS), web via URL fetch or pasted HTML (the ONE
	// user-initiated network moment; failure degrades to paste, never silent).
	import Modal from '$lib/shared/Modal.svelte';
	import { openFileFromDisk } from '$lib/persistence/fsa';
	import { importFileSource, importWebSource } from './import-source';
	import type { DocumentRecord, ProjectId } from '$lib/shared/types';

	let {
		projectId,
		onImported,
		onClose
	}: {
		projectId: ProjectId;
		onImported: (doc: DocumentRecord) => void;
		onClose: () => void;
	} = $props();

	let mode = $state<'pick' | 'web'>('pick');
	let busy = $state(false);
	let url = $state('');
	let pastedHtml = $state('');
	let fetchError = $state('');

	async function pickFile(kind: 'pdf' | 'image') {
		if (busy) return;
		busy = true;
		try {
			const accept =
				kind === 'pdf'
					? [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }]
					: [
							{
								description: 'Images',
								accept: { 'image/*': ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'] }
							}
						];
			const file = await openFileFromDisk(accept);
			if (!file) return;
			onImported(await importFileSource(projectId, kind, file));
		} finally {
			busy = false;
		}
	}

	async function fetchUrl() {
		if (busy || url.trim() === '') return;
		busy = true;
		fetchError = '';
		try {
			// User-initiated import fetch — the visible networked moment.
			const response = await fetch(url.trim());
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			onImported(await importWebSource(projectId, url.trim(), await response.text()));
		} catch {
			fetchError =
				"Couldn't fetch that page (most sites block cross-origin requests). Paste the page HTML below instead.";
		} finally {
			busy = false;
		}
	}

	async function addPasted() {
		if (busy || pastedHtml.trim() === '') return;
		busy = true;
		try {
			onImported(await importWebSource(projectId, url.trim(), pastedHtml));
		} finally {
			busy = false;
		}
	}
</script>

<Modal title="Add research source" {onClose} testid="import-source-dialog">
	<h2 class="mb-3 font-bold" style="font-size: var(--fs-400);">Add research source</h2>
	{#if mode === 'pick'}
		<div class="kinds">
			<button
				type="button"
				class="kind"
				data-testid="import-pdf"
				disabled={busy}
				onclick={() => void pickFile('pdf')}
			>
				<span class="glyph" aria-hidden="true">⎘</span> PDF file
			</button>
			<button
				type="button"
				class="kind"
				data-testid="import-image"
				disabled={busy}
				onclick={() => void pickFile('image')}
			>
				<span class="glyph" aria-hidden="true">▣</span> Image file
			</button>
			<button
				type="button"
				class="kind"
				data-testid="import-web"
				disabled={busy}
				onclick={() => (mode = 'web')}
			>
				<span class="glyph" aria-hidden="true">⌘</span> Web page
			</button>
		</div>
	{:else}
		<div class="web-form">
			<label class="lbl" for="source-url">Page URL</label>
			<div class="row">
				<input
					id="source-url"
					class="input"
					type="url"
					placeholder="https://…"
					data-testid="import-web-url"
					bind:value={url}
				/>
				<button
					type="button"
					class="mini"
					data-testid="import-web-fetch"
					disabled={busy}
					onclick={() => void fetchUrl()}
				>
					{busy ? 'Fetching…' : 'Fetch'}
				</button>
			</div>
			{#if fetchError !== ''}
				<p class="err" role="alert" data-testid="import-web-error">{fetchError}</p>
			{/if}
			<label class="lbl" for="source-html">…or paste the page HTML</label>
			<textarea
				id="source-html"
				class="input"
				rows="5"
				placeholder="<html>…"
				data-testid="import-web-html"
				bind:value={pastedHtml}
			></textarea>
			<div class="actions">
				<button type="button" class="mini" onclick={() => (mode = 'pick')}>Back</button>
				<button
					type="button"
					class="mini primary"
					data-testid="import-web-add"
					disabled={busy || pastedHtml.trim() === ''}
					onclick={() => void addPasted()}
				>
					Add source
				</button>
			</div>
		</div>
	{/if}
</Modal>

<style>
	.kinds {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}
	.kind {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.55rem 0.7rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--fill);
		color: var(--text);
		font-size: var(--fs-300);
		cursor: pointer;
		text-align: left;
	}
	.kind:hover:not(:disabled) {
		background: var(--accent-soft);
	}
	.kind:disabled {
		opacity: 0.6;
		cursor: wait;
	}
	.kind:focus-visible,
	.mini:focus-visible,
	.input:focus-visible {
		outline: 2px solid var(--accent-soft);
	}
	.glyph {
		font-family: var(--font-mono);
		color: var(--text-soft);
	}
	.web-form {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}
	.lbl {
		color: var(--text-soft);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
		text-transform: uppercase;
		letter-spacing: 0.08em;
	}
	.row {
		display: flex;
		gap: 0.35rem;
	}
	.input {
		flex: 1;
		width: 100%;
		padding: 0.35rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		color: var(--text);
		font-family: var(--font-ui);
		font-size: var(--fs-200);
	}
	textarea.input {
		resize: vertical;
		font-family: var(--font-mono);
	}
	.err {
		color: var(--status-todo);
		font-size: var(--fs-200);
	}
	.actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.4rem;
	}
	.mini {
		padding: 0.3rem 0.7rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--fill);
		color: var(--text);
		font-size: var(--fs-200);
		cursor: pointer;
	}
	.mini.primary {
		background: var(--accent);
		border-color: var(--accent);
		color: var(--surface);
	}
	.mini:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
</style>
