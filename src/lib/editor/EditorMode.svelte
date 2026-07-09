<script lang="ts">
	// Editor shell for note & book projects (FR-003 dispatch → editor). Loads the
	// project's active document (the single root doc for a note; the first doc for
	// a book), creating a backing root document if none exists yet, then mounts
	// the rich-text editor. All data access goes through repositories (FR-110).
	// Note: the book binder / multi-doc tree is Phase 3 — this edits one document.
	import RichTextEditor from './RichTextEditor.svelte';
	import { createDocument, listDocumentsByProject } from '$lib/persistence/document-repo';
	import type { DocumentRecord, PmDocJson, ProjectRecord } from '$lib/shared/types';

	let {
		project,
		onStats
	}: {
		project: ProjectRecord;
		onStats?: (stats: { wordCount: number; cursor: string }) => void;
	} = $props();

	let phase = $state<'loading' | 'ready' | 'error'>('loading');
	let activeDoc = $state<DocumentRecord | null>(null);

	function pmContent(doc: DocumentRecord): PmDocJson | null {
		// Rich-text docs store ProseMirror JSON; the '' default (or any stray
		// string) opens as an empty document.
		return doc.content && typeof doc.content === 'object' ? doc.content : null;
	}

	async function load() {
		phase = 'loading';
		try {
			const docs = await listDocumentsByProject(project.id);
			activeDoc =
				docs[0] ??
				(await createDocument({
					projectId: project.id,
					title: project.name,
					type: project.type === 'book' ? 'chapter' : 'note'
				}));
			phase = 'ready';
		} catch {
			phase = 'error';
		}
	}

	$effect(() => {
		// project.id read makes this re-run if the route swaps projects.
		void project.id;
		load();
	});
</script>

{#if phase === 'ready' && activeDoc}
	{#key activeDoc.id}
		<RichTextEditor docId={activeDoc.id} initialContent={pmContent(activeDoc)} {onStats} />
	{/key}
{:else if phase === 'loading'}
	<div
		class="flex h-full items-center justify-center"
		style="color: var(--text-soft);"
		data-testid="editor-loading"
		aria-busy="true"
	>
		Opening document…
	</div>
{:else}
	<div
		class="flex h-full items-center justify-center p-6 text-center"
		style="color: var(--text-soft);"
		data-testid="editor-error"
		role="alert"
	>
		Couldn't open this document. Your data is safe — reload to try again.
	</div>
{/if}
