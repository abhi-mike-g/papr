<script lang="ts">
	// SCR-04 Book workspace (FR-020–025) plus its Phase-7 surfaces: the
	// editor ⇄ corkboard view toggle (SCR-10, FR-070–074) and snapshots/history
	// (SCR-08, FR-080–082). ONE document list feeds binder, editor, inspector
	// and every corkboard lens, so a mutation anywhere reflects everywhere
	// without reload (FR-074). All persistence goes through the repositories.
	import RichTextEditor from './RichTextEditor.svelte';
	import BookToolbar from './BookToolbar.svelte';
	import ExportMenu from './export/ExportMenu.svelte';
	import {
		DOC_EXPORT_ITEMS,
		PROJECT_WIDE_EXPORTS,
		runDocExport,
		type DocExportFormat
	} from './export/actions';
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
	import WorkspaceShell from '$lib/workspace/WorkspaceShell.svelte';
	import BinderTree from '$lib/binder/BinderTree.svelte';
	import DocInspector from '$lib/binder/DocInspector.svelte';
	import Corkboard from '$lib/corkboard/Corkboard.svelte';
	import HistoryView from '$lib/snapshots/HistoryView.svelte';
	import ImportSourceDialog from '$lib/research/ImportSourceDialog.svelte';
	import ResearchViewer from '$lib/research/ResearchViewer.svelte';
	import { deleteResearchAssets } from '$lib/research/import-source';
	import ConfirmDialog from '$lib/shared/ConfirmDialog.svelte';
	import { buildTree } from '$lib/binder/tree';
	import { ensureProjectLabels } from '$lib/binder/label-migration';
	import { createBookHistory } from '$lib/snapshots/book-history.svelte';
	import { formatTimestamp } from '$lib/shared/format-time';
	import {
		createDocument,
		deleteDocument,
		getDocument,
		listDocumentsByProject,
		moveDocument,
		updateDocument
	} from '$lib/persistence/document-repo';
	import { updateProjectMetadata } from '$lib/persistence/project-repo';
	import type { CardPosition } from '$lib/corkboard/cards';
	import type {
		DocStatus,
		DocumentId,
		DocumentRecord,
		LabelColor,
		PmDocJson,
		ProjectLabel,
		ProjectRecord,
		SnapshotId
	} from '$lib/shared/types';

	let { project }: { project: ProjectRecord } = $props();

	type BookView = 'editor' | 'corkboard' | 'history';

	let phase = $state<'loading' | 'ready' | 'error'>('loading');
	let docs = $state<DocumentRecord[]>([]);
	let activeId = $state<DocumentId | null>(null);
	/** Freshly-read record backing the mounted editor/history (content at mount time). */
	let activeDoc = $state<DocumentRecord | null>(null);
	let stats = $state<{ wordCount: number | null; cursor: string | null }>({
		wordCount: null,
		cursor: null
	});
	let editorRef = $state<RichTextEditor | null>(null);
	let view = $state<BookView>('editor');
	// FR-035: the layout dimension is orthogonal to `view` — it only applies
	// while the editor is the main pane, and persists per project. Both layouts
	// are editing surfaces (DR-012).
	let layout = $state<LayoutView>('continuous');
	let pageSetup = $state<PageSetup>(DEFAULT_PAGE_SETUP);
	/** INT-11: the exact paged.js look. Transient — never persisted as a layout. */
	let previewOpen = $state(false);
	/** Bumped to remount the editor when content changes underneath it (revert). */
	let editorEpoch = $state(0);
	let labels = $state<ProjectLabel[]>([]);
	let importSourceOpen = $state(false);

	const tree = $derived(buildTree(docs));
	/** Live row for title/status display (tracks binder renames + status cycles). */
	const activeRecord = $derived(docs.find((d) => d.id === activeId) ?? null);

	// Snapshot/history state + actions live with the snapshots module (§7).
	const history = createBookHistory({
		activeId: () => activeId,
		flush: async () => {
			if (view === 'editor') await editorRef?.flush();
		},
		reopen: async (id) => {
			// The editor reflects the revert immediately (FR-082): remount fresh.
			activeId = id;
			activeDoc = (await getDocument(id)) ?? null;
			editorEpoch += 1;
			view = 'editor';
			await reload();
		}
	});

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

	// Inspector snapshots follow the selected document (INT-01).
	$effect(() => {
		const id = activeId;
		void history.refresh(id);
	});

	async function init() {
		phase = 'loading';
		view = 'editor';
		try {
			await reload();
			if (docs.length === 0) {
				// A fresh book gets its first chapter. A Phase-2 book (one root
				// document) needs no migration: that root IS the first chapter.
				await createDocument({ projectId: project.id, title: 'Chapter 1', type: 'chapter' });
				await reload();
			}
			// First-load label migration (§5): free text → project label ids.
			labels = await ensureProjectLabels(project, docs);
			await reload();
			const first = buildTree(docs)[0];
			if (first) await open(first.id);
			pageSetup = readPageSetup(project);
			layout = await loadLayoutView(project.id);
			phase = 'ready';
		} catch {
			phase = 'error';
		}
	}

	/** FR-022: flush the pending edit, then load the selected document. */
	async function open(id: DocumentId) {
		if (id === activeId) return;
		// FR-091: a research source docks the viewer — the editor does not move.
		if (docs.find((d) => d.id === id)?.type === 'research') {
			activeId = id;
			return;
		}
		await editorRef?.flush();
		const record = await getDocument(id);
		if (!record) return;
		activeId = id;
		activeDoc = record;
		await reload(); // pick up the flushed content in the cached rows
	}

	/**
	 * Swap the main pane. Leaving the editor flushes it first; entering editor
	 * or history re-reads the active record so the flushed content is current.
	 */
	async function setView(next: BookView) {
		if (next === view) return;
		if (view === 'editor') await editorRef?.flush();
		if (next !== 'history') history.compareId = null;
		if (next !== 'corkboard' && activeId !== null) {
			const record = await getDocument(activeId);
			// Research sources never mount in the editor (FR-091).
			if (record && record.type !== 'research') {
				activeDoc = record;
				editorEpoch += 1;
			}
		}
		view = next;
	}

	/**
	 * Layout switch (FR-035, INT-10). Pure restyling of the mounted editor — no
	 * flush and no unmount, because the same editor writes in either layout
	 * (DR-012).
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
		if (view === 'editor') await editorRef?.flush();
		previewOpen = true;
	}

	async function setPageSetup(next: PageSetup) {
		pageSetup = next;
		await savePageSetup(project, next);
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
		// Research sources in the deleted subtree take their asset (record +
		// OPFS blob) with them — no orphaned binaries (FR-090/092).
		const subtree: DocumentId[] = [id];
		for (let i = 0; i < subtree.length; i++) {
			for (const doc of docs) if (doc.parentId === subtree[i]) subtree.push(doc.id);
		}
		const researchIds = subtree.filter(
			(docId) => docs.find((d) => d.id === docId)?.type === 'research'
		);
		await deleteResearchAssets(project.id, researchIds);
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

	/** Inline "new label" (§5): create on the project, assign to the document. */
	async function createLabel(docId: DocumentId, name: string, color: LabelColor) {
		const label: ProjectLabel = { id: crypto.randomUUID(), name, color };
		// Snapshot before persisting — $state proxies are not structured-cloneable.
		const next = [...$state.snapshot(labels), label];
		labels = next;
		// Merged onto the STORED metadata — `project` is the copy this workspace
		// mounted with and may predate a page-setup change made since.
		await updateProjectMetadata(project.id, { labels: next });
		await patchDoc(docId, { label: label.id });
	}

	// — Corkboard (FR-070–074): mutations flow through the same repos + reload —
	async function openCard(id: DocumentId) {
		activeId = id;
		await setView('editor');
	}

	async function setPosition(id: DocumentId, position: CardPosition) {
		const doc = docs.find((d) => d.id === id);
		// Snapshot before persisting — $state proxies are not structured-cloneable.
		const metadata = doc?.metadata ? $state.snapshot(doc.metadata) : {};
		await updateDocument(id, { metadata: { ...metadata, corkboard: position } });
		await reload();
	}

	async function addCard() {
		const record = await createDocument({
			projectId: project.id,
			title: 'New chapter',
			type: 'chapter'
		});
		await reload();
		activeId = record.id; // select for the inspector; stay on the corkboard
	}

	/** Compare a version: preload the diff, then show history (FR-081). */
	async function openCompare(id: SnapshotId) {
		history.compareId = id;
		if (view !== 'history') await setView('history');
	}

	/**
	 * Export menu (FR-100/101/102/112): document formats act on the active
	 * document; ZIP and EPUB are project-wide and need no active document.
	 */
	async function exportActive(format: DocExportFormat) {
		const doc = activeDoc;
		const projectWide = PROJECT_WIDE_EXPORTS.includes(format);
		if (!doc && !projectWide) return;
		if (view === 'editor') await editorRef?.flush();
		const record = projectWide || !doc ? doc : await getDocument(doc.id);
		await runDocExport(project, record ?? docs[0], format);
	}
</script>

<WorkspaceShell
	title={activeRecord ? `${project.name} · ${activeRecord.title}` : project.name}
	mode={view === 'corkboard' ? 'corkboard' : 'book'}
	persistId={project.id}
	wordCount={view === 'editor' ? stats.wordCount : null}
	cursor={view === 'editor' ? stats.cursor : null}
	inspectorSize={activeRecord?.type === 'research' ? 30 : 19}
>
	{#snippet toolbarRight()}
		{#if view === 'editor'}
			<LayoutToggle
				view={layout}
				setup={pageSetup}
				onSetView={(next) => void setLayout(next)}
				onSetupChange={(next) => void setPageSetup(next)}
			/>
			<PreviewExportButton onOpen={() => void openPreview()} />
		{/if}
		<ExportMenu items={DOC_EXPORT_ITEMS} onPick={(id) => exportActive(id as DocExportFormat)} />
		<BookToolbar
			{view}
			onSetView={(next) => void setView(next)}
			onTakeSnapshot={() => void history.take(null)}
			snapshotDisabled={activeRecord === null}
		/>
	{/snippet}
	{#snippet side()}
		<BinderTree
			nodes={tree}
			{activeId}
			{labels}
			onSelect={(id) => void open(id)}
			onMove={(id, parentId, index) => void moveNode(id, parentId, index)}
			onCreate={(parentId, index) => void createNode(parentId, index)}
			onRename={(id, title) => void patchDoc(id, { title })}
			onDelete={(id) => void deleteNode(id)}
			onCycleStatus={cycleStatus}
			onAddSource={() => (importSourceOpen = true)}
		/>
	{/snippet}
	{#snippet main()}
		{#if phase === 'ready' && view === 'corkboard'}
			<Corkboard
				{docs}
				{labels}
				{activeId}
				onSelect={(id) => (activeId = id)}
				onOpen={(id) => void openCard(id)}
				onCycleStatus={cycleStatus}
				onSetStatus={(id, status) => void patchDoc(id, { status })}
				onSetPosition={(id, position) => void setPosition(id, position)}
				onAdd={() => void addCard()}
			/>
		{:else if phase === 'ready' && view === 'history' && activeDoc}
			{#key history.compareId}
				<HistoryView
					doc={activeDoc}
					snapshots={history.snapshots}
					initialId={history.compareId}
					onRevert={(id) => history.requestRevert(id)}
					onClose={() => void setView('editor')}
				/>
			{/key}
		{:else if phase === 'ready' && activeDoc}
			<!-- ONE editor for both layouts (FR-035, DR-012) — `layout` restyles it
			     rather than swapping it out. It also stays MOUNTED behind the exact
			     preview (INT-11), so closing keeps the caret, scroll and undo. -->
			<div class="surface">
				<div class="editing" class:hide={previewOpen}>
					{#key `${activeDoc.id}:${editorEpoch}`}
						<RichTextEditor
							bind:this={editorRef}
							docId={activeDoc.id}
							initialContent={pmContent(activeDoc)}
							{layout}
							{pageSetup}
							onStats={(next) => (stats = next)}
						/>
					{/key}
				</div>
				{#if previewOpen}
					<!-- The ACTIVE document only, matching the ODT/RTF/DOCX export
					     scope (FR-101/102); whole-binder pagination is future work. -->
					<ExactPreview
						docId={activeDoc.id}
						title={activeDoc.title || project.name}
						setup={pageSetup}
						onClose={() => (previewOpen = false)}
					/>
				{/if}
			</div>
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
		{#if activeRecord?.type === 'research'}
			<!-- SCR-07: the right pane becomes the docked source viewer (INT-01). -->
			<ResearchViewer
				projectId={project.id}
				doc={activeRecord}
				onClose={() => (activeId = activeDoc?.id ?? null)}
			/>
		{:else}
			<DocInspector
				doc={activeRecord}
				{labels}
				snapshots={history.snapshots}
				onPatch={(id, patch) => void patchDoc(id, patch)}
				onCreateLabel={(id, name, color) => void createLabel(id, name, color)}
				onTakeSnapshot={(label) => void history.take(label)}
				onCompare={(id) => void openCompare(id)}
				onRevert={(id) => history.requestRevert(id)}
			/>
		{/if}
	{/snippet}
</WorkspaceShell>

{#if importSourceOpen}
	<ImportSourceDialog
		projectId={project.id}
		onImported={(doc) => {
			importSourceOpen = false;
			void reload().then(() => (activeId = doc.id));
		}}
		onClose={() => (importSourceOpen = false)}
	/>
{/if}

{#if history.reverting}
	<ConfirmDialog
		title="Revert to snapshot?"
		message={`“${activeRecord?.title ?? 'This document'}” will be replaced with the snapshot from ${formatTimestamp(history.reverting.createdAt)}. A safety snapshot of the current state is taken first.`}
		confirmLabel="Revert"
		onConfirm={() => void history.confirmRevert()}
		onClose={() => history.cancelRevert()}
	/>
{/if}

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
