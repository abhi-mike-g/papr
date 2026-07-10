<script lang="ts">
	// FR-061 code block view: header (language select + vim toggle) over a
	// lazily-loaded CodeMirror 6 editor. Loading shows a shimmer (NFR-01).
	// Content syncs to attrs.code with history:false so keystrokes inside the
	// widget never flood the outer editor's undo stack (DR-008 guardrail);
	// CodeMirror's own history handles in-block undo/redo.
	import { onMount } from 'svelte';
	import type { BlockViewProps } from '../svelte-node-view.svelte';
	import type { CodeEditorHandle } from './codemirror-setup';
	import { CODE_LANGUAGES, languageById } from './languages';
	import { getVimState, setVimEnabled } from './vim-setting.svelte';

	let { block, editor, updateAttributes, deleteNode, exitAfter, exitBefore }: BlockViewProps =
		$props();

	let wrap: HTMLDivElement;
	let host: HTMLDivElement;
	let phase = $state<'loading' | 'ready' | 'error'>('loading');
	let handle: CodeEditorHandle | null = $state(null);

	const vim = getVimState();
	const language = $derived(block.node.attrs.language as string);
	const code = $derived(block.node.attrs.code as string);
	const languageLabel = $derived(languageById(language)?.label ?? language);

	onMount(() => {
		let cancelled = false;
		// Focus a freshly inserted empty block (never on a plain document load,
		// where nothing is focused). Decide NOW, then move focus off the outer
		// editor immediately: the atom sits node-selected there while CodeMirror
		// loads, and a keystroke in that window would replace the whole block.
		const autoFocus = code === '' && block.editable && editor.view.hasFocus();
		if (autoFocus) wrap.focus();
		void (async () => {
			try {
				const { createCodeEditor } = await import('./codemirror-setup');
				if (cancelled) return;
				const created = createCodeEditor({
					parent: host,
					doc: code,
					readOnly: !block.editable,
					onChange: (doc) => updateAttributes({ code: doc }, { history: false }),
					onExit: (direction) => (direction === 'up' ? exitBefore() : exitAfter()),
					onDeleteEmpty: deleteNode
				});
				handle = created;
				phase = 'ready';
				if (autoFocus) created.focus();
			} catch {
				phase = 'error';
			}
		})();
		return () => {
			cancelled = true;
			handle?.destroy();
		};
	});

	// Language pack follows the attr (select below, undo/redo, collaboration-safe).
	$effect(() => {
		const id = language;
		if (handle) void handle.setLanguage(id);
	});

	// Vim mode follows the shared setting — every open block reacts (FR-061 AC).
	$effect(() => {
		const enabled = vim.enabled;
		if (handle) void handle.setVim(enabled);
	});

	$effect(() => {
		const editable = block.editable;
		handle?.setReadOnly(!editable);
	});

	// External attr changes (undo/redo of block insertion states) → sync doc.
	// Round-trips from our own onChange are no-ops (string equality guard).
	$effect(() => {
		const doc = code;
		handle?.setDoc(doc);
	});
</script>

<div
	bind:this={wrap}
	class="code-block"
	class:selected={block.selected}
	data-testid="code-block"
	data-language={language}
	data-block-interactive
	tabindex="-1"
>
	<div class="header">
		{#if block.editable}
			<label class="lang">
				<span class="sr-only">Language</span>
				<select
					value={language}
					data-testid="code-language"
					onchange={(e) => updateAttributes({ language: e.currentTarget.value })}
				>
					{#each CODE_LANGUAGES as def (def.id)}
						<option value={def.id}>{def.label}</option>
					{/each}
				</select>
			</label>
			<span class="grow"></span>
			<button
				type="button"
				class="vim"
				class:on={vim.enabled}
				aria-pressed={vim.enabled}
				title="Vim keybindings (all code blocks)"
				data-testid="vim-toggle"
				onclick={() => void setVimEnabled(!vim.enabled)}
			>
				vim
			</button>
		{:else}
			<span class="lang-static">{languageLabel}</span>
		{/if}
	</div>
	{#if phase === 'loading'}
		<div class="shimmer" aria-hidden="true" data-testid="code-loading"></div>
	{:else if phase === 'error'}
		<div class="error" role="alert">Couldn't load the code editor. Reload to try again.</div>
	{/if}
	<div bind:this={host} class="cm-host"></div>
</div>

<style>
	.code-block {
		margin: 0.75em 0;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--fill);
		overflow: hidden;
	}
	.code-block.selected {
		outline: 2px solid var(--accent-soft);
	}
	/* Programmatic-only focus target (tabindex=-1) while CodeMirror loads —
	   the ring belongs to .selected and the inner editor, not the shell. */
	.code-block:focus {
		outline: none;
	}
	.header {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.25rem 0.5rem;
		border-bottom: 1px solid var(--border);
		background: var(--surface);
	}
	.grow {
		flex: 1;
	}
	.lang select {
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--fill);
		color: var(--text);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
		padding: 0.1rem 0.3rem;
		cursor: pointer;
	}
	.lang-static {
		color: var(--text-soft);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
	}
	.vim {
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		padding: 0.1rem 0.45rem;
		color: var(--text-soft);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
		cursor: pointer;
	}
	.vim.on {
		background: var(--accent-soft);
		border-color: var(--accent);
		color: var(--text);
	}
	.shimmer {
		height: 3.5rem;
		background: linear-gradient(90deg, var(--fill) 25%, var(--surface) 50%, var(--fill) 75%);
		background-size: 200% 100%;
		animation: shimmer 1.2s linear infinite;
	}
	@keyframes shimmer {
		from {
			background-position: 200% 0;
		}
		to {
			background-position: -200% 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.shimmer {
			animation: none;
		}
	}
	.error {
		padding: 0.5rem;
		color: var(--status-todo);
		font-size: var(--fs-200);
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
