<script lang="ts">
	// SCR-04 Book workspace (FR-020–025): binder tree · editor · inspector,
	// each side pane independently collapsible with per-project persistence
	// (FR-021 via WorkspaceShell). Selecting a node flushes the debounced save,
	// then loads that document (FR-022); title, word count and status follow
	// the active document. All persistence goes through document-repo.
	import RichTextEditor from './RichTextEditor.svelte';
	import WorkspaceShell from '$lib/workspace/WorkspaceShell.svelte';
	import BinderTree from '$lib/binder/BinderTree.svelte';
	import DocInspector from '$lib/binder/DocInspector.svelte';
	import { buildTree } from '$lib/binder/tree';
	import {
		createDocument,
		deleteDocument,
		getDocument,
		listDocumentsByProject,
		moveDocument,
		updateDocument
	} from '$lib/persistence/document-repo';
	import type {
		DocStatus,
		DocumentId,
		DocumentRecord,
		PmDocJson,
		ProjectRecord
	} from '$lib/shared/types';

	let { project }: { project: ProjectRecord } = $props();

	let phase = $state<'loading' | 'ready' | 'error'>('loading');
	let docs = $state<DocumentRecord[]>([]);
	let activeId = $state<DocumentId | null>(null);
	/** Freshly-read record backing the mounted editor (content at mount time). */
	let activeDoc = $state<DocumentRecord | null>(null);
	let stats = $state<{ wordCount: number | null; cursor: string | null }>({
		wordCount: null,
		cursor: null
	});
	let editorRef = $state<RichTextEditor | null>(null);

	const tree = $derived(buildTree(docs));
	/** Live row for title/status display (tracks binder renames + status cycles). */
	const activeRecord = $derived(docs.find((d) => d.id === activeId) ?? null);

	function pmContent(record: DocumentRecord): PmDocJson | null {
		return record.content && typeof record.content === 'object' ? record.content : null;
	}

	async function reload() {
		docs = await listDocumentsByProject(project.id);
	}

	$effect(() => {
		void project.id;
		void init();
	});

	async function init() {
		phase = 'loading';
		try {
			await reload();
			if (docs.length === 0) {
				// A fresh book gets its first chapter. A Phase-2 book (one root
				// document) needs no migration: that root IS the first chapter.
				await createDocument({ projectId: project.id, title: 'Chapter 1', type: 'chapter' });
				await reload();
			}
			const first = buildTree(docs)[0];
			if (first) await open(first.id);
			phase = 'ready';
		} catch {
			phase = 'error';
		}
	}

	/** FR-022: flush the pending edit, then load the selected document. */
	async function open(id: DocumentId) {
		if (id === activeId) return;
		await editorRef?.flush();
		const record = await getDocument(id);
		if (!record) return;
		activeId = id;
		activeDoc = record;
		await reload(); // pick up the flushed content in the cached rows
	}

	async function patchDoc(
		id: DocumentId,
		patch: Partial<Pick<DocumentRecord, 'title' | 'synopsis' | 'label' | 'status'>>
	) {
		await updateDocument(id, patch);
		await reload();
	}

	async function createNode(parentId: DocumentId | null, index: number) {
		const record = await createDocument({
			projectId: project.id,
			parentId,
			title: parentId ? 'New scene' : 'New chapter',
			type: parentId ? 'scene' : 'chapter'
		});
		// createDocument appends; place it at the requested position.
		await moveDocument(project.id, record.id, parentId, index);
		await reload();
		await open(record.id);
	}

	async function moveNode(id: DocumentId, parentId: DocumentId | null, index: number) {
		try {
			await moveDocument(project.id, id, parentId, index);
		} catch {
			// Guarded move (into own subtree) — the reload below restores the tree.
		}
		await reload();
	}

	async function deleteNode(id: DocumentId) {
		await deleteDocument(id);
		await reload();
		if (docs.length === 0) {
			// A book always has at least one document to write in.
			await createDocument({ projectId: project.id, title: 'Chapter 1', type: 'chapter' });
			await reload();
		}
		if (!docs.some((d) => d.id === activeId)) {
			activeId = null;
			activeDoc = null;
			const first = buildTree(docs)[0];
			if (first) await open(first.id);
		}
	}

	function cycleStatus(id: DocumentId, next: DocStatus) {
		void patchDoc(id, { status: next });
	}
</script>

<WorkspaceShell
	title={activeRecord ? `${project.name} · ${activeRecord.title}` : project.name}
	mode="book"
	persistId={project.id}
	wordCount={stats.wordCount}
	cursor={stats.cursor}
>
	{#snippet side()}
		<BinderTree
			nodes={tree}
			{activeId}
			onSelect={(id) => void open(id)}
			onMove={(id, parentId, index) => void moveNode(id, parentId, index)}
			onCreate={(parentId, index) => void createNode(parentId, index)}
			onRename={(id, title) => void patchDoc(id, { title })}
			onDelete={(id) => void deleteNode(id)}
			onCycleStatus={cycleStatus}
		/>
	{/snippet}
	{#snippet main()}
		{#if phase === 'ready' && activeDoc}
			{#key activeDoc.id}
				<RichTextEditor
					bind:this={editorRef}
					docId={activeDoc.id}
					initialContent={pmContent(activeDoc)}
					onStats={(next) => (stats = next)}
				/>
			{/key}
		{:else if phase === 'error'}
			<div
				class="flex h-full items-center justify-center p-6 text-center"
				style="color: var(--text-soft);"
				data-testid="editor-error"
				role="alert"
			>
				Couldn't open this book. Your data is safe — reload to try again.
			</div>
		{:else}
			<div
				class="flex h-full items-center justify-center"
				style="color: var(--text-soft);"
				data-testid="editor-loading"
				aria-busy="true"
			>
				Opening book…
			</div>
		{/if}
	{/snippet}
	{#snippet inspector()}
		<DocInspector doc={activeRecord} onPatch={(id, patch) => void patchDoc(id, patch)} />
	{/snippet}
</WorkspaceShell>
