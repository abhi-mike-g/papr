<script lang="ts">
	// CMP-05 formatting ribbon (FR-030). Every control reflects the current
	// selection state (aria-pressed + active styling) and applies its command on
	// click. It reads the live TipTap instance; `tick` is bumped by the editor on
	// every transaction so these derivations re-run (the instance is not a
	// reactive Svelte value). Commands are the standard TipTap chain — undo/redo
	// use UndoRedo's public commands only (DR-008 guardrail).
	import type { Editor } from '@tiptap/core';
	import UrlDialog from './UrlDialog.svelte';
	import { RIBBON_INSERTS } from './insert-registry';
	import type { TablePickerController } from './table/picker-controller.svelte';
	import FontPicker from '$lib/fonts/FontPicker.svelte';
	import { loadFont } from '$lib/fonts/font-loader.svelte';

	let {
		editor,
		tick = 0,
		tablePicker,
		onToggleZen
	}: {
		editor: Editor | null;
		tick?: number;
		/** The table size picker this ribbon's ⊞ opens (FR-036, CMP-24). */
		tablePicker?: TablePickerController;
		/** When provided, the ribbon shows the ⛶ zen toggle (FR-014, INT-03). */
		onToggleZen?: () => void;
	} = $props();

	interface ActiveState {
		bold: boolean;
		italic: boolean;
		underline: boolean;
		strike: boolean;
		paragraph: boolean;
		h1: boolean;
		h2: boolean;
		h3: boolean;
		bulletList: boolean;
		orderedList: boolean;
		taskList: boolean;
		blockquote: boolean;
		alignLeft: boolean;
		alignCenter: boolean;
		alignRight: boolean;
		alignJustify: boolean;
		link: boolean;
	}

	const EMPTY: ActiveState = {
		bold: false,
		italic: false,
		underline: false,
		strike: false,
		paragraph: false,
		h1: false,
		h2: false,
		h3: false,
		bulletList: false,
		orderedList: false,
		taskList: false,
		blockquote: false,
		alignLeft: false,
		alignCenter: false,
		alignRight: false,
		alignJustify: false,
		link: false
	};

	function readActive(e: Editor | null, t: number): ActiveState {
		// `t` (the transaction tick) is read only to re-run on every edit.
		if (t < 0 || !e) return EMPTY;
		return {
			bold: e.isActive('bold'),
			italic: e.isActive('italic'),
			underline: e.isActive('underline'),
			strike: e.isActive('strike'),
			paragraph: e.isActive('paragraph'),
			h1: e.isActive('heading', { level: 1 }),
			h2: e.isActive('heading', { level: 2 }),
			h3: e.isActive('heading', { level: 3 }),
			bulletList: e.isActive('bulletList'),
			orderedList: e.isActive('orderedList'),
			taskList: e.isActive('taskList'),
			blockquote: e.isActive('blockquote'),
			alignLeft: e.isActive({ textAlign: 'left' }),
			alignCenter: e.isActive({ textAlign: 'center' }),
			alignRight: e.isActive({ textAlign: 'right' }),
			alignJustify: e.isActive({ textAlign: 'justify' }),
			link: e.isActive('link')
		};
	}

	const active = $derived(readActive(editor, tick));
	// FR-034: the selection's document-font id (catalog id) or null (= default).
	const currentFont = $derived(
		editor && tick >= 0
			? ((editor.getAttributes('textStyle').fontFamily as string | null) ?? null)
			: null
	);

	function pickFont(id: string | null) {
		if (!editor) return;
		if (id) {
			void loadFont(id); // fetch the face so the selection renders in it
			editor.chain().focus().setDocumentFont(id).run();
		} else {
			editor.chain().focus().unsetDocumentFont().run();
		}
	}

	const canUndo = $derived(!!editor && tick >= 0 && editor.can().undo());
	const canRedo = $derived(!!editor && tick >= 0 && editor.can().redo());
	const disabled = $derived(!editor);

	function run(fn: (chain: ReturnType<Editor['chain']>) => ReturnType<Editor['chain']>) {
		if (!editor) return;
		fn(editor.chain().focus()).run();
	}

	// Link/image URLs are collected via token-styled modals (CMP-16 modal
	// conventions), not window.prompt. `linkDialog.href` carries the existing
	// link so editing can prefill and clearing is offered.
	let linkDialog = $state<{ href: string } | null>(null);
	let imageDialog = $state(false);

	function openLinkDialog() {
		if (!editor) return;
		linkDialog = { href: (editor.getAttributes('link').href as string | undefined) ?? '' };
	}

	function applyLink(url: string) {
		run((c) => c.extendMarkRange('link').setLink({ href: url }));
		linkDialog = null;
	}

	function clearLink() {
		run((c) => c.extendMarkRange('link').unsetLink());
		linkDialog = null;
	}

	function applyImage(url: string) {
		run((c) => c.setImage({ src: url }));
		imageDialog = false;
	}

	// Table (FR-036): ⊞ opens the size picker under itself. Inside a table it
	// stands down — the UI never nests tables; FR-037 turns this face of the
	// control into the table menu (CMP-26).
	const inTable = $derived(!!editor && tick >= 0 && editor.isActive('table'));
	const tablePickerOpen = $derived(tablePicker?.state.open ?? false);
	let tableTrigger = $state<HTMLButtonElement | null>(null);

	/** Gap between the button and the popover, matching the other popovers. */
	const POPOVER_GAP_PX = 4;

	function toggleTablePicker() {
		if (!tablePicker || !tableTrigger) return;
		if (tablePicker.state.open) {
			// Pressing ⊞ again dismisses it; the writer goes back to writing.
			tablePicker.close(false);
			editor?.view.focus();
			return;
		}
		const rect = tableTrigger.getBoundingClientRect();
		tablePicker.open(
			{ x: rect.left, y: rect.bottom + POPOVER_GAP_PX },
			{ trigger: tableTrigger, restoreFocus: () => tableTrigger?.focus() }
		);
	}

	function setColor(event: Event) {
		const value = (event.currentTarget as HTMLInputElement).value;
		run((c) => c.setColor(value));
	}
</script>

{#snippet btn(o: {
	label: string;
	glyph: string;
	onclick: () => void;
	active?: boolean;
	toggle?: boolean;
	enabled?: boolean;
})}
	<button
		type="button"
		class="rib-btn"
		class:is-active={o.active}
		disabled={o.enabled === false || disabled}
		aria-label={o.label}
		title={o.label}
		aria-pressed={o.toggle ? (o.active ?? false) : undefined}
		onmousedown={(e) => e.preventDefault()}
		onclick={o.onclick}
	>
		{o.glyph}
	</button>
{/snippet}

{#snippet sep()}
	<span class="rib-sep" aria-hidden="true"></span>
{/snippet}

<!-- Two-row ribbon (FR-011, CMP-05 ribbon variant): row 1 = history + block
     structure, row 2 = inline marks + alignment + inserts. Always visible. -->
<div
	class="border-b"
	style="background: var(--surface); border-color: var(--border);"
	role="toolbar"
	aria-label="Formatting"
	data-testid="editor-ribbon"
>
	<div class="rib-row" data-testid="ribbon-row-1">
		{@render btn({
			label: 'Undo',
			glyph: '↶',
			onclick: () => run((c) => c.undo()),
			enabled: canUndo
		})}
		{@render btn({
			label: 'Redo',
			glyph: '↷',
			onclick: () => run((c) => c.redo()),
			enabled: canRedo
		})}
		{@render sep()}

		{@render btn({
			label: 'Paragraph',
			glyph: '¶',
			toggle: true,
			active: active.paragraph,
			onclick: () => run((c) => c.setParagraph())
		})}
		{@render btn({
			label: 'Heading 1',
			glyph: 'H1',
			toggle: true,
			active: active.h1,
			onclick: () => run((c) => c.toggleHeading({ level: 1 }))
		})}
		{@render btn({
			label: 'Heading 2',
			glyph: 'H2',
			toggle: true,
			active: active.h2,
			onclick: () => run((c) => c.toggleHeading({ level: 2 }))
		})}
		{@render btn({
			label: 'Heading 3',
			glyph: 'H3',
			toggle: true,
			active: active.h3,
			onclick: () => run((c) => c.toggleHeading({ level: 3 }))
		})}
		{@render sep()}

		{@render btn({
			label: 'Bulleted list',
			glyph: '•',
			toggle: true,
			active: active.bulletList,
			onclick: () => run((c) => c.toggleBulletList())
		})}
		{@render btn({
			label: 'Ordered list',
			glyph: '1.',
			toggle: true,
			active: active.orderedList,
			onclick: () => run((c) => c.toggleOrderedList())
		})}
		{@render btn({
			label: 'Task list',
			glyph: '☑',
			toggle: true,
			active: active.taskList,
			onclick: () => run((c) => c.toggleTaskList())
		})}
		{@render sep()}

		{@render btn({
			label: 'Blockquote',
			glyph: '❝',
			toggle: true,
			active: active.blockquote,
			onclick: () => run((c) => c.toggleBlockquote())
		})}
		{@render btn({
			label: 'Horizontal rule',
			glyph: '―',
			onclick: () => run((c) => c.setHorizontalRule())
		})}
		<!-- Table (FR-036): a menu button — it opens the size picker (CMP-24). -->
		<button
			type="button"
			class="rib-btn"
			class:is-active={tablePickerOpen}
			disabled={disabled || !tablePicker || inTable}
			aria-label="Table"
			title={inTable ? 'Table — the caret is already in a table' : 'Insert table'}
			aria-haspopup="dialog"
			aria-expanded={tablePickerOpen}
			data-testid="table-control"
			bind:this={tableTrigger}
			onmousedown={(e) => e.preventDefault()}
			onclick={toggleTablePicker}
		>
			⊞▾
		</button>
		{@render sep()}

		<!-- Block inserts (FR-032) — same registry as the slash menu, minus the
		     slash-only entries (the table has the ⊞ control above). -->
		{#each RIBBON_INSERTS as def (def.id)}
			{@render btn({
				label: def.label,
				glyph: def.glyph,
				onclick: () => {
					if (editor) def.insert(editor);
				}
			})}
		{/each}
	</div>

	<div class="rib-row" data-testid="ribbon-row-2">
		{@render btn({
			label: 'Bold',
			glyph: 'B',
			toggle: true,
			active: active.bold,
			onclick: () => run((c) => c.toggleBold())
		})}
		{@render btn({
			label: 'Italic',
			glyph: 'I',
			toggle: true,
			active: active.italic,
			onclick: () => run((c) => c.toggleItalic())
		})}
		{@render btn({
			label: 'Underline',
			glyph: 'U',
			toggle: true,
			active: active.underline,
			onclick: () => run((c) => c.toggleUnderline())
		})}
		{@render btn({
			label: 'Strikethrough',
			glyph: 'S',
			toggle: true,
			active: active.strike,
			onclick: () => run((c) => c.toggleStrike())
		})}
		<label class="rib-color" title="Text color">
			<span class="sr-only">Text color</span>
			<input type="color" oninput={setColor} {disabled} aria-label="Text color" />
		</label>
		{@render btn({
			label: 'Clear color',
			glyph: 'A⊘',
			onclick: () => run((c) => c.unsetColor())
		})}
		{@render sep()}

		<!-- FR-034 document font (CMP-19) — reflects the selection, applies the mark. -->
		<FontPicker value={currentFont} onSelect={pickFont} label="Document font" />
		{@render sep()}

		{@render btn({
			label: 'Align left',
			glyph: '⇤',
			toggle: true,
			active: active.alignLeft,
			onclick: () => run((c) => c.setTextAlign('left'))
		})}
		{@render btn({
			label: 'Align center',
			glyph: '↔',
			toggle: true,
			active: active.alignCenter,
			onclick: () => run((c) => c.setTextAlign('center'))
		})}
		{@render btn({
			label: 'Align right',
			glyph: '⇥',
			toggle: true,
			active: active.alignRight,
			onclick: () => run((c) => c.setTextAlign('right'))
		})}
		{@render btn({
			label: 'Justify',
			glyph: '☰',
			toggle: true,
			active: active.alignJustify,
			onclick: () => run((c) => c.setTextAlign('justify'))
		})}
		{@render sep()}

		{@render btn({
			label: 'Link',
			glyph: '🔗',
			toggle: true,
			active: active.link,
			onclick: openLinkDialog
		})}
		{@render btn({ label: 'Image', glyph: '🖼', onclick: () => (imageDialog = true) })}
		{#if onToggleZen}
			<span class="grow" aria-hidden="true"></span>
			<button
				type="button"
				class="rib-btn"
				aria-label="Zen mode"
				title="Zen mode (distraction-free)"
				data-testid="zen-toggle"
				{disabled}
				onclick={onToggleZen}
			>
				⛶
			</button>
		{/if}
	</div>
</div>

{#if linkDialog}
	<UrlDialog
		title={linkDialog.href ? 'Edit link' : 'Add link'}
		label="Link URL"
		initial={linkDialog.href}
		confirmLabel={linkDialog.href ? 'Save' : 'Add link'}
		onSubmit={applyLink}
		onClear={linkDialog.href ? clearLink : undefined}
		onClose={() => (linkDialog = null)}
	/>
{/if}
{#if imageDialog}
	<UrlDialog
		title="Insert image"
		label="Image URL"
		confirmLabel="Insert"
		onSubmit={applyImage}
		onClose={() => (imageDialog = false)}
	/>
{/if}

<style>
	.rib-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.125rem;
		padding: 0.2rem 0.5rem;
	}
	.rib-row + .rib-row {
		border-top: 1px solid var(--border);
	}
	.grow {
		flex: 1;
	}
	.rib-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 1.75rem;
		height: 1.75rem;
		padding: 0 0.35rem;
		border-radius: var(--radius-sm);
		color: var(--text);
		font-family: var(--font-mono);
		font-size: var(--fs-200);
		line-height: 1;
		background: transparent;
		border: 1px solid transparent;
		cursor: pointer;
		transition: background 0.1s ease;
	}
	.rib-btn:hover:not(:disabled) {
		background: var(--fill);
	}
	.rib-btn.is-active {
		background: var(--accent-soft);
		border-color: var(--accent);
		color: var(--text);
	}
	.rib-btn:disabled {
		opacity: 0.4;
		cursor: default;
	}
	.rib-sep {
		width: 1px;
		height: 1.25rem;
		margin: 0 0.2rem;
		background: var(--border);
	}
	.rib-color {
		display: inline-flex;
		align-items: center;
		height: 1.75rem;
		padding: 0 0.2rem;
		cursor: pointer;
	}
	.rib-color input {
		width: 1.5rem;
		height: 1.25rem;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: transparent;
		padding: 0;
		cursor: pointer;
	}
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}
</style>
