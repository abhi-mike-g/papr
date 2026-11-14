<script lang="ts">
	// SCR-05 typeset mode (FR-050–054): side file tree · CodeMirror source ·
	// split live preview, everything engine-agnostic behind CompilerEngine
	// (DR-005). No zen/bubble here — this is the mini typeset IDE, not the
	// rich-text editor (never blended, CLAUDE.md). Sources are documents of
	// type 'typeset-file' (UTF-8 content, engine field set); saves debounce
	// 500 ms through document-repo (FR-031 pattern) and compiles debounce per
	// engine (Typst ~300 ms, LaTeX ~900 ms — DR-005 timings).
	import { onMount, untrack } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import { Pane, Splitpanes } from 'svelte-splitpanes';
	import FileTree from './FileTree.svelte';
	import PreviewPane from './PreviewPane.svelte';
	import {
		ENGINE_META,
		loadEngine,
		type CompilerEngine,
		type EngineId,
		type EngineStatus,
		type TypesetDiagnostic
	} from './engine';
	import { entryTemplate } from './templates';
	import ExportMenu from '$lib/editor/export/ExportMenu.svelte';
	import { TYPESET_EXPORT_ITEMS, runProjectBackup } from '$lib/editor/export/actions';
	import SegmentedControl from '$lib/shared/SegmentedControl.svelte';
	import WorkspaceShell from '$lib/workspace/WorkspaceShell.svelte';
	import { createDebouncedSaver } from '$lib/editor/debounced-saver';
	import type { CodeEditorHandle } from '$lib/editor/extensions/code-block/codemirror-setup';
	import { getVimState } from '$lib/editor/extensions/code-block/vim-setting.svelte';
	import {
		createDocument,
		deleteDocument,
		listDocumentsByProject,
		saveContent,
		updateDocument
	} from '$lib/persistence/document-repo';
	import { updateProject } from '$lib/persistence/project-repo';
	import type { DocumentId, DocumentRecord, ProjectRecord } from '$lib/shared/types';

	let { project }: { project: ProjectRecord } = $props();

	// Set from project.type in the load effect (the route keys this component
	// by project id, so a different project remounts it).
	let engineId = $state<EngineId>('typst');
	const meta = $derived(ENGINE_META[engineId]);

	let phase = $state<'loading' | 'ready' | 'error'>('loading');
	let files = $state<DocumentRecord[]>([]);
	let activeId = $state<DocumentId | null>(null);
	/** Live source per file id — edits land here; saves/compiles read here. */
	const buffers = new SvelteMap<string, string>();

	let engine = $state.raw<CompilerEngine | null>(null);
	let engineSeq = 0;
	let engineStatus = $state<EngineStatus>({ kind: 'idle' });

	let svg = $state<string | null>(null);
	/** LaTeX preview path: the engine's native PDF, embedded (DR-005). */
	let pdfPreview = $state.raw<Uint8Array | null>(null);
	let diagnostics = $state<TypesetDiagnostic[]>([]);
	let exporting = $state(false);

	let editorHost = $state<HTMLDivElement | null>(null);
	let cm: CodeEditorHandle | null = null;
	let cmSeq = 0;
	// The shared vim setting (FR-061/122) — Settings promises it for "code
	// blocks and the typeset editor"; this is the typeset half.
	const vim = getVimState();

	const contentSaver = createDebouncedSaver<{ id: DocumentId; source: string }>(({ id, source }) =>
		saveContent(id, source)
	);

	function sourceOf(file: DocumentRecord): string {
		return buffers.get(file.id) ?? (typeof file.content === 'string' ? file.content : '');
	}

	function vfs(): Map<string, string> {
		return new Map(files.map((file) => [`/${file.title}`, sourceOf(file)]));
	}

	function entryPath(): string {
		const main = files.find((f) => f.title === meta.entryFile);
		if (main) return `/${main.title}`;
		const byExt = files.find((f) => f.title.endsWith(meta.extension));
		if (byExt) return `/${byExt.title}`;
		const active = files.find((f) => f.id === activeId);
		return active ? `/${active.title}` : `/${meta.entryFile}`;
	}

	function languageForFile(title: string | undefined): string {
		if (title?.endsWith('.tex')) return 'latex';
		if (title?.endsWith('.typ')) return 'typst';
		return meta.language;
	}

	// ——— compile orchestration (FR-051/055 debounce) ———
	let compileTimer: ReturnType<typeof setTimeout> | null = null;
	let compileSeq = 0;

	function scheduleCompile() {
		if (compileTimer) clearTimeout(compileTimer);
		compileTimer = setTimeout(() => void compile(), engineId === 'typst' ? 300 : 900);
	}

	async function compile() {
		if (!engine || files.length === 0) return;
		const seq = ++compileSeq;
		const result = await engine.compile(entryPath(), vfs(), 'svg');
		if (seq !== compileSeq) return; // a newer compile superseded this one
		diagnostics = result.diagnostics;
		// The last good preview stays up on errors — never crash it (FR-051).
		if (result.ok && result.svg) {
			svg = result.svg;
			pdfPreview = null;
		} else if (result.ok && result.pdf) {
			pdfPreview = result.pdf;
			svg = null;
		}
	}

	// ——— engine lifecycle (lazy, NFR-01) ———
	$effect(() => {
		const id = engineId;
		if (phase !== 'ready') return;
		const seq = ++engineSeq;
		// This effect must depend on engineId/phase ONLY. A tracked read of
		// `engine` here re-triggers it when the load below assigns the engine,
		// disposing and reloading forever (worker spawn loop).
		untrack(() => {
			engine?.dispose();
			engine = null;
		});
		engineStatus = { kind: 'booting', label: `Loading ${ENGINE_META[id].label} engine…` };
		void loadEngine(id, {
			onStatus: (status) => {
				if (seq === engineSeq) engineStatus = status;
			}
		})
			.then((created) => {
				if (seq !== engineSeq) {
					created.dispose();
					return;
				}
				engine = created;
				engineStatus = { kind: 'idle' };
				void compile();
			})
			.catch(() => {
				if (seq !== engineSeq) return;
				engineStatus = { kind: 'idle' };
				diagnostics = [
					{
						severity: 'error',
						message: `The ${ENGINE_META[id].label} engine failed to load. Reload to try again.`
					}
				];
			});
	});

	// ——— project load ———
	$effect(() => {
		void project.id;
		phase = 'loading';
		void (async () => {
			try {
				const id: EngineId = project.type === 'latex' ? 'latex' : 'typst';
				engineId = id;
				const docs = (await listDocumentsByProject(project.id)).filter(
					(d) => d.type === 'typeset-file'
				);
				if (docs.length === 0) {
					docs.push(await createEntryFile(id));
				}
				files = docs;
				buffers.clear();
				const entry = docs.find((d) => d.title === ENGINE_META[id].entryFile) ?? docs[0];
				activeId = entry.id;
				phase = 'ready';
			} catch {
				phase = 'error';
			}
		})();
	});

	async function createEntryFile(id: EngineId): Promise<DocumentRecord> {
		return createDocument({
			projectId: project.id,
			title: ENGINE_META[id].entryFile,
			type: 'typeset-file',
			engine: id,
			content: entryTemplate(id)
		});
	}

	// ——— source editor (reuses the Phase 4 CodeMirror assembly, lazy) ———
	$effect(() => {
		const host = editorHost;
		const id = activeId;
		if (phase !== 'ready' || !host || !id) return;
		const file = files.find((f) => f.id === id);
		if (!file) return;
		const seq = ++cmSeq;
		// Untracked: the editor owns the text once created — its own onChange
		// writes this buffer key, and a tracked read would tear the editor down
		// on every keystroke. Recreate only on file switch (activeId/files).
		const doc = untrack(() => sourceOf(file));
		const language = languageForFile(file.title);
		void (async () => {
			const { createCodeEditor } =
				await import('$lib/editor/extensions/code-block/codemirror-setup');
			if (seq !== cmSeq) return;
			// A fresh editor per file keeps undo history file-scoped.
			cm?.destroy();
			cm = createCodeEditor({
				parent: host,
				doc,
				readOnly: false,
				onChange: (source) => {
					buffers.set(id, source);
					contentSaver.schedule({ id, source });
					scheduleCompile();
				}
			});
			void cm.setLanguage(language);
			void cm.setVim(vim.enabled);
		})();
	});
	// …and follow the setting while the editor is open. `cm` is a plain handle,
	// so this re-runs on the setting alone; a fresh editor applies it above.
	$effect(() => {
		const enabled = vim.enabled;
		void cm?.setVim(enabled);
	});

	// ——— file ops (FR-050 tree; all writes through document-repo) ———
	async function handleCreate(name: string) {
		const record = await createDocument({
			projectId: project.id,
			title: name,
			type: 'typeset-file',
			engine: engineId,
			content: name === meta.entryFile ? entryTemplate(engineId) : ''
		});
		files = [...files, record];
		await selectFile(record.id);
		scheduleCompile();
	}

	async function handleRename(id: DocumentId, name: string) {
		await updateDocument(id, { title: name });
		files = files.map((f) => (f.id === id ? { ...f, title: name } : f));
		scheduleCompile();
	}

	async function handleDelete(id: DocumentId) {
		await contentSaver.flush();
		await deleteDocument(id);
		buffers.delete(id);
		files = files.filter((f) => f.id !== id);
		if (activeId === id) activeId = files[0]?.id ?? null;
		scheduleCompile();
	}

	async function selectFile(id: DocumentId) {
		if (id === activeId) return;
		await contentSaver.flush();
		activeId = id as DocumentId;
	}

	// ——— engine chips (FR-054): persist on the project, swap conventions ———
	async function switchEngine(next: string) {
		const id = next as EngineId;
		if (id === engineId) return;
		await contentSaver.flush();
		await updateProject(project.id, { type: id });
		if (!files.some((f) => f.title === ENGINE_META[id].entryFile)) {
			const record = await createEntryFile(id);
			files = [...files, record];
		}
		svg = null;
		pdfPreview = null;
		diagnostics = [];
		engineId = id;
		const entry = files.find((f) => f.title === ENGINE_META[id].entryFile);
		if (entry) await selectFile(entry.id);
	}

	/** FR-112 backup — flush first: it reads storage, and the last half-second
	 *  of typing still lives only in the debounced saver. */
	async function backup() {
		await contentSaver.flush();
		await runProjectBackup(project);
	}
	// ——— PDF export (FR-053/055): native engine PDF, selectable text ———
	async function downloadPdf() {
		if (!engine || exporting) return;
		exporting = true;
		try {
			const result = await engine.compile(entryPath(), vfs(), 'pdf');
			diagnostics = result.diagnostics;
			if (result.ok && result.pdf) {
				// Uint8Array.from pins the bytes to a plain ArrayBuffer (Blob rejects
				// ArrayBufferLike-typed views); the copy is small — native PDFs of
				// typical docs are tens of KB.
				const blob = new Blob([Uint8Array.from(result.pdf)], { type: 'application/pdf' });
				const url = URL.createObjectURL(blob);
				const anchor = document.createElement('a');
				anchor.href = url;
				anchor.download = `${project.name || 'document'}.pdf`;
				anchor.click();
				setTimeout(() => URL.revokeObjectURL(url), 5_000);
			}
		} finally {
			exporting = false;
		}
	}

	onMount(() => {
		const flushOnHide = () => {
			if (document.visibilityState === 'hidden') void contentSaver.flush();
		};
		const flushNow = () => void contentSaver.flush();
		document.addEventListener('visibilitychange', flushOnHide);
		window.addEventListener('pagehide', flushNow);
		return () => {
			document.removeEventListener('visibilitychange', flushOnHide);
			window.removeEventListener('pagehide', flushNow);
			if (compileTimer) clearTimeout(compileTimer);
			void contentSaver.flush();
			cm?.destroy();
			cm = null;
			engineSeq += 1;
			engine?.dispose();
			engine = null;
		};
	});
</script>

<WorkspaceShell title={project.name} mode={engineId} persistId={project.id}>
	{#snippet side()}
		<FileTree
			{files}
			activeId={activeId as string | null}
			defaultExtension={meta.extension}
			onSelect={(id) => void selectFile(id as DocumentId)}
			onCreate={(name) => void handleCreate(name)}
			onRename={(id, name) => void handleRename(id as DocumentId, name)}
			onDelete={(id) => void handleDelete(id as DocumentId)}
		/>
	{/snippet}
	{#snippet toolbarRight()}
		<div class="tools">
			<SegmentedControl
				label="Typeset engine"
				segments={[
					{ id: 'typst', label: 'Typst' },
					{ id: 'latex', label: 'LaTeX' }
				]}
				active={engineId}
				onSelect={(id) => void switchEngine(id)}
			/>
			<button
				type="button"
				class="pdf"
				data-testid="download-pdf"
				disabled={exporting || !engine}
				onclick={() => void downloadPdf()}
			>
				{exporting ? 'Exporting…' : 'Download PDF'}
			</button>
			<!-- PDF stays the one-click primary (native engine output); the menu
			     adds the FR-112 backup. -->
			<ExportMenu items={TYPESET_EXPORT_ITEMS} onPick={backup} />
		</div>
	{/snippet}
	{#snippet main()}
		{#if phase === 'ready'}
			<Splitpanes theme="papr" class="h-full">
				<Pane size={52} minSize={25}>
					<div class="editor-pane">
						<div
							bind:this={editorHost}
							class="cm-fill"
							role="region"
							aria-label="Typeset source editor"
							data-testid="typeset-editor"
						></div>
					</div>
				</Pane>
				<Pane size={48} minSize={20}>
					<PreviewPane
						{svg}
						pdf={pdfPreview}
						status={engineStatus}
						{diagnostics}
						onRetry={() => void compile()}
					/>
				</Pane>
			</Splitpanes>
		{:else if phase === 'loading'}
			<div class="center" data-testid="typeset-loading" aria-busy="true">Opening project…</div>
		{:else}
			<div class="center" role="alert" data-testid="typeset-error">
				Couldn't open this project. Your data is safe — reload to try again.
			</div>
		{/if}
	{/snippet}
</WorkspaceShell>

<style>
	.tools {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.pdf {
		padding: 0.15rem 0.6rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		color: var(--text);
		font-size: var(--fs-200);
		cursor: pointer;
	}
	.pdf:hover:not(:disabled) {
		border-color: var(--accent);
		color: var(--accent);
	}
	.pdf:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.editor-pane {
		height: 100%;
		min-height: 0;
		overflow: auto;
		background: var(--fill);
	}
	.cm-fill {
		height: 100%;
	}
	.cm-fill :global(.cm-editor) {
		height: 100%;
	}
	.center {
		display: flex;
		height: 100%;
		align-items: center;
		justify-content: center;
		color: var(--text-soft);
	}
</style>
