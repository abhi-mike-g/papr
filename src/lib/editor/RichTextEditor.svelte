<script lang="ts">
	// Mounts TipTap v3 in the workspace `main` pane (FR-030) and owns the content
	// lifecycle (FR-031): content is ProseMirror JSON, autosaved on a ~500 ms
	// debounce through `document-repo`, flushed on teardown (document switch — the
	// parent keys this by docId) and on page hide. No save bypasses the repository.
	import { onMount } from 'svelte';
	import { Editor, type Content } from '@tiptap/core';
	import EditorRibbon from './EditorRibbon.svelte';
	import { createEditorExtensions } from './editor-extensions';
	import { createDebouncedSaver } from './debounced-saver';
	import { countWords, formatCursor } from './word-count';
	import { saveContent } from '$lib/persistence/document-repo';
	import type { DocumentId, PmDocJson } from '$lib/shared/types';

	let {
		docId,
		initialContent = null,
		onStats
	}: {
		docId: DocumentId;
		initialContent?: PmDocJson | null;
		onStats?: (stats: { wordCount: number; cursor: string }) => void;
	} = $props();

	let host: HTMLDivElement;
	let editor = $state<Editor | null>(null);
	let selectionTick = $state(0);

	const saver = createDebouncedSaver<PmDocJson>((content) => saveContent(docId, content));

	function emitStats(instance: Editor) {
		const cursor = instance.state.selection.$from;
		onStats?.({
			wordCount: countWords(instance.getText()),
			cursor: formatCursor(cursor.index(0) + 1, cursor.parentOffset + 1)
		});
	}

	onMount(() => {
		const instance = new Editor({
			element: host,
			extensions: createEditorExtensions(),
			content: (initialContent as Content | null) ?? undefined,
			editorProps: {
				attributes: {
					class: 'papr-prose',
					role: 'textbox',
					'aria-multiline': 'true',
					'aria-label': 'Document editor',
					'data-testid': 'doc-editor'
				}
			},
			onCreate: ({ editor: e }) => emitStats(e),
			onUpdate: ({ editor: e }) => {
				saver.schedule(e.getJSON() as PmDocJson);
				emitStats(e);
			},
			onSelectionUpdate: ({ editor: e }) => {
				selectionTick += 1;
				emitStats(e);
			},
			onTransaction: () => {
				selectionTick += 1;
			}
		});
		editor = instance;

		// Flush the debounce if the tab is hidden or the page is unloaded mid-edit.
		const flushOnHide = () => {
			if (document.visibilityState === 'hidden') void saver.flush();
		};
		const flushNow = () => void saver.flush();
		document.addEventListener('visibilitychange', flushOnHide);
		window.addEventListener('pagehide', flushNow);

		return () => {
			document.removeEventListener('visibilitychange', flushOnHide);
			window.removeEventListener('pagehide', flushNow);
			void saver.flush();
			instance.destroy();
			editor = null;
		};
	});
</script>

<div class="flex h-full flex-col">
	<EditorRibbon {editor} tick={selectionTick} />
	<div class="min-h-0 grow overflow-auto" style="background: var(--bg);">
		<div class="editor-page">
			<div bind:this={host}></div>
		</div>
	</div>
</div>

<style>
	.editor-page {
		max-width: var(--measure);
		margin: 1.5rem auto;
		padding: 3rem clamp(1.25rem, 5vw, 3.5rem);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-1);
		min-height: calc(100% - 3rem);
	}

	/* ProseMirror renders content into `.papr-prose`; style its output with
	   tokens only (production styling — never the wireframe sketch skin). */
	:global(.papr-prose) {
		outline: none;
		color: var(--text);
		font-family: var(--font-ui);
		font-size: var(--fs-400);
		line-height: var(--lh-loose);
	}
	:global(.papr-prose > * + *) {
		margin-top: 0.75em;
	}
	:global(.papr-prose h1) {
		font-size: var(--fs-600);
		line-height: var(--lh-tight);
		font-weight: 700;
	}
	:global(.papr-prose h2) {
		font-size: var(--fs-500);
		line-height: var(--lh-tight);
		font-weight: 700;
	}
	:global(.papr-prose h3) {
		font-size: var(--fs-400);
		font-weight: 700;
	}
	:global(.papr-prose a) {
		color: var(--accent);
		text-decoration: underline;
	}
	:global(.papr-prose blockquote) {
		border-left: 3px solid var(--border);
		padding-left: 1em;
		color: var(--text-soft);
	}
	:global(.papr-prose ul) {
		list-style: disc;
		padding-left: 1.4em;
	}
	:global(.papr-prose ol) {
		list-style: decimal;
		padding-left: 1.4em;
	}
	:global(.papr-prose hr) {
		border: none;
		border-top: 1px solid var(--border);
		margin: 1.5em 0;
	}
	:global(.papr-prose code) {
		font-family: var(--font-mono);
		font-size: 0.9em;
		background: var(--fill);
		padding: 0.1em 0.3em;
		border-radius: var(--radius-sm);
	}
	:global(.papr-prose pre) {
		font-family: var(--font-mono);
		background: var(--fill);
		padding: 0.75em 1em;
		border-radius: var(--radius);
		overflow-x: auto;
	}
	:global(.papr-prose pre code) {
		background: none;
		padding: 0;
	}
	:global(.papr-prose table) {
		border-collapse: collapse;
		width: 100%;
		table-layout: fixed;
	}
	:global(.papr-prose th),
	:global(.papr-prose td) {
		border: 1px solid var(--border);
		padding: 0.35em 0.6em;
		vertical-align: top;
	}
	:global(.papr-prose th) {
		background: var(--fill);
		font-weight: 700;
	}
	:global(.papr-prose img) {
		max-width: 100%;
		height: auto;
		border-radius: var(--radius);
	}
	:global(.papr-prose ul[data-type='taskList']) {
		list-style: none;
		padding-left: 0.2em;
	}
	:global(.papr-prose ul[data-type='taskList'] li) {
		display: flex;
		gap: 0.5em;
		align-items: flex-start;
	}
	:global(.papr-prose ul[data-type='taskList'] li > label) {
		margin-top: 0.25em;
	}
	/* Empty-doc placeholder (Placeholder extension) — real empty state, not
	   gray bars (Design.md §1). */
	:global(.papr-prose p.is-editor-empty:first-child::before) {
		content: attr(data-placeholder);
		color: var(--text-soft);
		float: left;
		height: 0;
		pointer-events: none;
	}
</style>
