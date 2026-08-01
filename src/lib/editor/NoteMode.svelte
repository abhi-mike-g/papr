<script lang="ts">
	// SCR-03 Plain note ("the hybrid"): ribbon toolbar · outline side pane ·
	// centered page. No binder (DR-010) and no inspector. Satisfies FR-010–014
	// with the editor core (FR-030/031/033) underneath.
	import RichTextEditor from './RichTextEditor.svelte';
	import OutlinePane from './OutlinePane.svelte';
	import ExportMenu from './export/ExportMenu.svelte';
	import { DOC_EXPORT_ITEMS, runDocExport, type DocExportFormat } from './export/actions';
	import LayoutToggle from './print/LayoutToggle.svelte';
	import PreviewExportButton from './print/PreviewExportButton.svelte';
	import ExactPreview from './print/ExactPreview.svelte';
	import { loadLayoutView, saveLayoutView, type LayoutView } from './print/layout-view';
	import {
		DEFAULT_PAGE_SETUP,
		readPageSetup,
		savePageSetup,
		type PageSetup
	} from './print/page-setup';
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
	// FR-035: continuous ⇄ print layout, persisted per project. BOTH are editing
	// layouts (DR-012) — the editor never unmounts for either. Page setup comes
	// from the project record and also drives PDF export.
	let layout = $state<LayoutView>('continuous');
	let pageSetup = $state<PageSetup>(DEFAULT_PAGE_SETUP);
	/** INT-11: the exact paged.js look. Transient — never persisted as a layout. */
	let previewOpen = $state(false);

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
				pageSetup = readPageSetup(project);
				layout = await loadLayoutView(project.id);
				phase = 'ready';
			} catch {
				phase = 'error';
			}
		})();
	});

	/**
	 * Layout switch (FR-035, INT-10). Pure restyling of the mounted editor — no
	 * flush, no unmount, nothing to exit: the caret, undo history and zen state
	 * all carry across, because it is the same editor either side (DR-012).
	 */
	async function setLayout(next: LayoutView) {
		if (next === layout) return;
		layout = next;
		await saveLayoutView(project.id, next);
	}

	/**
	 * INT-11: flush before paginating, so the exact preview shows what the writer
	 * actually wrote rather than the last autosave.
	 */
	async function openPreview() {
		await editorRef?.flush();
		previewOpen = true;
	}

	async function setPageSetup(next: PageSetup) {
		pageSetup = next;
		await savePageSetup(project, next);
	}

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
		<LayoutToggle
			view={layout}
			setup={pageSetup}
			onSetView={(next) => void setLayout(next)}
			onSetupChange={(next) => void setPageSetup(next)}
		/>
		<PreviewExportButton onOpen={() => void openPreview()} />
		<ExportMenu items={DOC_EXPORT_ITEMS} onPick={(id) => exportNote(id as DocExportFormat)} />
	{/snippet}
	{#snippet side()}
		<OutlinePane entries={outline} onSelect={(entry) => editorRef?.scrollToHeading(entry.index)} />
	{/snippet}
	{#snippet main()}
		{#if phase === 'ready' && doc}
			<!-- ONE editor for both layouts (FR-035, DR-012) — `layout` restyles it
			     rather than swapping it out. It also stays MOUNTED behind the exact
			     preview (INT-11), so closing keeps the caret, scroll and undo. -->
			<div class="surface">
				<div class="editing" class:hide={previewOpen}>
					{#key doc.id}
						<RichTextEditor
							bind:this={editorRef}
							docId={doc.id}
							initialContent={pmContent(doc)}
							features={{ bubble: true, zen: true }}
							{layout}
							{pageSetup}
							onStats={(next) => (stats = next)}
							onOutline={(entries) => (outline = entries)}
						/>
					{/key}
				</div>
				{#if previewOpen}
					<ExactPreview
						docId={doc.id}
						title={doc.title || project.name}
						setup={pageSetup}
						onClose={() => (previewOpen = false)}
					/>
				{/if}
			</div>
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

<style>
	.surface,
	.editing {
		height: 100%;
		min-height: 0;
	}
	.editing.hide {
		display: none;
	}
</style>
