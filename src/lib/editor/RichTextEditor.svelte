<script lang="ts">
	// Mounts TipTap v3 in the workspace `main` pane (FR-030) and owns the content
	// lifecycle (FR-031): content is ProseMirror JSON, autosaved on a ~500 ms
	// debounce through `document-repo`, flushed on teardown (document switch — the
	// parent keys this by docId) and on page hide. No save bypasses the repository.
	import { onMount } from 'svelte';
	import { Editor, type Content } from '@tiptap/core';
	import EditorRibbon from './EditorRibbon.svelte';
	import SelectionBubble from './SelectionBubble.svelte';
	import UrlDialog from './UrlDialog.svelte';
	import SlashMenu from './SlashMenu.svelte';
	import { createEditorExtensions } from './editor-extensions';
	import { createDebouncedSaver } from './debounced-saver';
	import { createSlashController } from './slash-controller.svelte';
	import { countWords, formatCursor } from './word-count';
	import { extractOutline, type OutlineEntry } from './outline';
	import { migrateContent } from './content-migrations';
	import { collectFontIds } from '$lib/fonts/catalog';
	import { loadFont } from '$lib/fonts/font-loader.svelte';
	import DiagramDock from '$lib/diagram/DiagramDock.svelte';
	import { closeDiagramDock } from '$lib/diagram/dock.svelte';
	import { saveContent } from '$lib/persistence/document-repo';
	import type { DocumentId, PmDocJson } from '$lib/shared/types';

	let {
		docId,
		initialContent = null,
		onStats,
		onOutline,
		features = {}
	}: {
		docId: DocumentId;
		initialContent?: PmDocJson | null;
		onStats?: (stats: { wordCount: number; cursor: string }) => void;
		/** Live outline from headings (FR-012); called on create + every edit. */
		onOutline?: (entries: OutlineEntry[]) => void;
		/** SCR-03 extras: the selection bubble (FR-013) and zen mode (FR-014). */
		features?: { bubble?: boolean; zen?: boolean };
	} = $props();

	let host: HTMLDivElement;
	let editor = $state<Editor | null>(null);
	let selectionTick = $state(0);

	// Zen mode (FR-014, INT-03): the scroll container overlays the viewport so
	// every piece of chrome is hidden while the underlying layout is untouched —
	// exiting restores the prior layout exactly by construction.
	let zen = $state(false);

	// Selection bubble (FR-013, CMP-12): viewport coords, or null when hidden.
	let bubble = $state<{ x: number; y: number } | null>(null);
	let bubbleLinkDialog = $state<{ href: string } | null>(null);

	// Slash menu (FR-032): the suggestion plugin drives this controller.
	const slash = createSlashController();

	const saver = createDebouncedSaver<PmDocJson>((content) => saveContent(docId, content));

	/** Persist any pending edit now — callers flush before switching documents (FR-022). */
	export async function flush(): Promise<void> {
		await saver.flush();
	}

	export function toggleZen(): void {
		zen = !zen;
	}

	/** Leave zen if in it (FR-035: zen and Print Layout are mutually exclusive). */
	export function exitZen(): void {
		zen = false;
	}

	/** Scroll the nth heading (outline `index`) into view and place the cursor there (FR-012). */
	export function scrollToHeading(index: number): void {
		if (!editor) return;
		let seen = 0;
		let target = -1;
		editor.state.doc.descendants((node, pos) => {
			if (target >= 0) return false;
			if (node.type.name === 'heading') {
				if (seen === index) {
					target = pos;
					return false;
				}
				seen += 1;
			}
			return true;
		});
		if (target < 0) return;
		const dom = editor.view.nodeDOM(target);
		if (dom instanceof HTMLElement) dom.scrollIntoView({ block: 'start' });
		editor
			.chain()
			.focus()
			.setTextSelection(target + 1)
			.run();
	}

	function emitStats(instance: Editor) {
		const cursor = instance.state.selection.$from;
		onStats?.({
			wordCount: countWords(instance.getText()),
			cursor: formatCursor(cursor.index(0) + 1, cursor.parentOffset + 1)
		});
	}

	function emitOutline(instance: Editor) {
		onOutline?.(extractOutline(instance.getJSON() as PmDocJson));
	}

	function updateBubble() {
		if (!features.bubble || !editor) {
			bubble = null;
			return;
		}
		const { selection } = editor.state;
		if (selection.empty || !editor.isFocused) {
			bubble = null;
			return;
		}
		const start = editor.view.coordsAtPos(selection.from);
		const end = editor.view.coordsAtPos(selection.to);
		const x = Math.min(Math.max((start.left + end.left) / 2, 16), window.innerWidth - 16);
		bubble = { x, y: start.top };
	}

	const bubbleMarks = $derived.by(() => {
		void selectionTick;
		if (!editor) return { bold: false, italic: false, underline: false, link: false };
		return {
			bold: editor.isActive('bold'),
			italic: editor.isActive('italic'),
			underline: editor.isActive('underline'),
			link: editor.isActive('link')
		};
	});

	function applyBubbleMark(mark: 'bold' | 'italic' | 'underline') {
		if (!editor) return;
		const chain = editor.chain().focus();
		if (mark === 'bold') chain.toggleBold().run();
		else if (mark === 'italic') chain.toggleItalic().run();
		else chain.toggleUnderline().run();
	}

	function openBubbleLink() {
		if (!editor) return;
		bubbleLinkDialog = { href: (editor.getAttributes('link').href as string | undefined) ?? '' };
	}

	// Current-line emphasis in zen (INT-03): mark the top-level block that holds
	// the cursor; CSS dims the rest.
	$effect(() => {
		void selectionTick;
		const instance = editor;
		if (!instance) return;
		const prose = instance.view.dom as HTMLElement;
		for (const el of prose.querySelectorAll(':scope > .zen-current')) {
			el.classList.remove('zen-current');
		}
		if (!zen) return;
		prose.children[instance.state.selection.$from.index(0)]?.classList.add('zen-current');
	});

	onMount(() => {
		// FR-034: load the faces this document already uses so it renders in them
		// on reload (non-core fonts are lazy — catalog stack falls back meanwhile).
		for (const id of collectFontIds(initialContent)) void loadFont(id);
		const instance = new Editor({
			element: host,
			extensions: createEditorExtensions({ slashController: slash }),
			// On-load migrations keep pre-Phase-4 code blocks intact (FR-061).
			content: (migrateContent(initialContent) as Content | null) ?? undefined,
			editorProps: {
				attributes: {
					class: 'papr-prose',
					role: 'textbox',
					'aria-multiline': 'true',
					'aria-label': 'Document editor',
					'data-testid': 'doc-editor'
				}
			},
			onCreate: ({ editor: e }) => {
				emitStats(e);
				emitOutline(e);
			},
			onUpdate: ({ editor: e }) => {
				saver.schedule(e.getJSON() as PmDocJson);
				emitStats(e);
				emitOutline(e);
				updateBubble();
			},
			onSelectionUpdate: ({ editor: e }) => {
				selectionTick += 1;
				emitStats(e);
				updateBubble();
			},
			onTransaction: () => {
				selectionTick += 1;
			},
			onFocus: () => updateBubble(),
			onBlur: ({ event }) => {
				// Keep the bubble when focus moves INTO it (its buttons prevent
				// default on mousedown, so this covers keyboard focus).
				const into = event.relatedTarget as Node | null;
				if (into && into instanceof Element && into.closest('[data-testid="selection-bubble"]'))
					return;
				bubble = null;
			}
		});
		editor = instance;

		// Flush the debounce if the tab is hidden or the page is unloaded mid-edit.
		const flushOnHide = () => {
			if (document.visibilityState === 'hidden') void saver.flush();
		};
		const flushNow = () => void saver.flush();
		// Esc dismisses the bubble first, then exits zen (FR-013/014). Modals
		// stop propagation of their own Esc before it reaches here.
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return;
			if (bubble) {
				bubble = null;
				return;
			}
			if (zen) zen = false;
		};
		document.addEventListener('visibilitychange', flushOnHide);
		window.addEventListener('pagehide', flushNow);
		window.addEventListener('keydown', onKey);

		return () => {
			document.removeEventListener('visibilitychange', flushOnHide);
			window.removeEventListener('pagehide', flushNow);
			window.removeEventListener('keydown', onKey);
			void saver.flush();
			// The draw-alongside pane belongs to this document's embeds — it
			// must not outlive a document switch (its canvas flushes on destroy).
			closeDiagramDock();
			instance.destroy();
			editor = null;
		};
	});
</script>

<div class="flex h-full flex-col">
	<EditorRibbon
		{editor}
		tick={selectionTick}
		onToggleZen={features.zen ? () => toggleZen() : undefined}
	/>
	<!-- Horizontal split: the document plus, when open, the draw-alongside
	     diagram pane (FR-042) — the editor itself never unmounts. -->
	<div class="flex min-h-0 min-w-0 grow">
		<div
			class="editor-scroll min-h-0 min-w-0 grow overflow-auto"
			class:zen
			data-testid="editor-scroll"
			onscroll={() => updateBubble()}
			style="background: var(--bg);"
		>
			{#if zen}
				<button
					type="button"
					class="zen-exit"
					aria-label="Exit zen mode"
					title="Exit zen mode (Esc)"
					data-testid="zen-exit"
					onclick={() => (zen = false)}
				>
					⤢
				</button>
			{/if}
			<div class="editor-page">
				<div bind:this={host}></div>
			</div>
		</div>
		<DiagramDock />
	</div>
</div>

<SlashMenu controller={slash} />

{#if features.bubble}
	<SelectionBubble
		visible={bubble !== null}
		x={bubble?.x ?? 0}
		y={bubble?.y ?? 0}
		marks={bubbleMarks}
		onMark={applyBubbleMark}
		onLink={openBubbleLink}
	/>
{/if}

{#if bubbleLinkDialog}
	<UrlDialog
		title={bubbleLinkDialog.href ? 'Edit link' : 'Add link'}
		label="Link URL"
		initial={bubbleLinkDialog.href}
		confirmLabel={bubbleLinkDialog.href ? 'Save' : 'Add link'}
		onSubmit={(url) => {
			editor?.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
			bubbleLinkDialog = null;
		}}
		onClear={bubbleLinkDialog.href
			? () => {
					editor?.chain().focus().extendMarkRange('link').unsetLink().run();
					bubbleLinkDialog = null;
				}
			: undefined}
		onClose={() => (bubbleLinkDialog = null)}
	/>
{/if}

<style>
	/* Zen mode (FR-014, INT-03): the scroll container overlays the whole
	   viewport, hiding all chrome without touching the underlying layout. */
	.editor-scroll.zen {
		position: fixed;
		inset: 0;
		z-index: 40;
	}
	.zen-exit {
		position: fixed;
		top: 0.75rem;
		right: 0.75rem;
		z-index: 41;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 2rem;
		height: 2rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		color: var(--text-soft);
		cursor: pointer;
	}
	.zen-exit:hover {
		background: var(--fill);
	}
	/* Current line emphasized, the rest dimmed (INT-03). */
	.editor-scroll.zen :global(.papr-prose > *) {
		opacity: 0.3;
		transition: opacity 0.15s ease;
	}
	.editor-scroll.zen :global(.papr-prose > .zen-current) {
		opacity: 1;
	}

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
		/* FR-034 document default face (distinct from the UI font). */
		font-family: var(--font-doc-default);
		/* User-configurable base (FR-121); headings scale in em off it. */
		font-size: var(--editor-fs);
		line-height: var(--editor-lh);
	}
	:global(.papr-prose > * + *) {
		margin-top: 0.75em;
	}
	:global(.papr-prose h1) {
		font-size: 1.5em;
		line-height: var(--lh-tight);
		font-weight: 700;
	}
	:global(.papr-prose h2) {
		font-size: 1.25em;
		line-height: var(--lh-tight);
		font-weight: 700;
	}
	:global(.papr-prose h3) {
		font-size: 1em;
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
