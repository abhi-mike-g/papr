<script lang="ts">
	// SCR-03 Plain note ("the hybrid"): ribbon toolbar · outline side pane ·
	// centered page. No binder (DR-010) and no inspector. Satisfies FR-010–014
	// with the editor core (FR-030/031/033) underneath.
	import RichTextEditor from './RichTextEditor.svelte';
	import OutlinePane from './OutlinePane.svelte';
	import ExportMenu from './export/ExportMenu.svelte';
	import { DOC_EXPORT_ITEMS, runDocExport, type DocExportFormat } from './export/actions';
	import type { OutlineEntry } from './outline';
	import WorkspaceShell from '$lib/workspace/WorkspaceShell.svelte';
	import {
		createDocument,
		getDocument,
		listDocumentsByProject
	} from '$lib/persistence/document-repo';
	import type { DocumentRecord, PmDocJson, ProjectRecord } from '$lib/shared/types';

	let { project }: { project: ProjectRecord } = $props();

	let phase = $state<'loading' | 'ready' | 'error'>('loading');
	let doc = $state<DocumentRecord | null>(null);
	let outline = $state<OutlineEntry[]>([]);
	let stats = $state<{ wordCount: number | null; cursor: string | null }>({
		wordCount: null,
		cursor: null
	});
	let editorRef = $state<RichTextEditor | null>(null);

	function pmContent(record: DocumentRecord): PmDocJson | null {
		return record.content && typeof record.content === 'object' ? record.content : null;
	}

	$effect(() => {
		void project.id;
		phase = 'loading';
		void (async () => {
			try {
				const docs = await listDocumentsByProject(project.id);
				doc =
					docs[0] ??
					(await createDocument({ projectId: project.id, title: project.name, type: 'note' }));
				phase = 'ready';
			} catch {
				phase = 'error';
			}
		})();
	});

	/** Export menu (FR-100/101/112) — flush first so the export is current. */
	async function exportNote(format: DocExportFormat) {
		if (!doc) return;
		await editorRef?.flush();
		const record = (await getDocument(doc.id)) ?? doc;
		await runDocExport(project, record, format);
	}
</script>

<WorkspaceShell
	title={project.name}
	mode="note"
	persistId={project.id}
	wordCount={stats.wordCount}
	cursor={stats.cursor}
>
	{#snippet toolbarRight()}
		<ExportMenu items={DOC_EXPORT_ITEMS} onPick={(id) => exportNote(id as DocExportFormat)} />
	{/snippet}
	{#snippet side()}
		<OutlinePane entries={outline} onSelect={(entry) => editorRef?.scrollToHeading(entry.index)} />
	{/snippet}
	{#snippet main()}
		{#if phase === 'ready' && doc}
			{#key doc.id}
				<RichTextEditor
					bind:this={editorRef}
					docId={doc.id}
					initialContent={pmContent(doc)}
					features={{ bubble: true, zen: true }}
					onStats={(next) => (stats = next)}
					onOutline={(entries) => (outline = entries)}
				/>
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
	{/snippet}
</WorkspaceShell>
