<script lang="ts">
	// FR-060 math block view. States: empty (placeholder prompt) · rendered
	// (KaTeX HTML) · error (readable message + source, never a crash) ·
	// editing (MathLive <math-field>). Click/Enter opens editing; blur or
	// Enter confirms and re-renders. MathLive + KaTeX are lazy (NFR-01).
	import { onMount } from 'svelte';
	import type { BlockViewProps } from '../svelte-node-view.svelte';
	import { renderLatex, type KatexResult } from './katex-render';

	let { block, editor, updateAttributes, deleteNode }: BlockViewProps = $props();

	let mode = $state<'idle' | 'editing'>('idle');
	let rendering = $state(false);
	let result = $state<KatexResult | null>(null);
	let fieldReady = $state(false);
	// The math-field element; typed loosely — MathLive's class only exists
	// after the lazy import.
	let field: (HTMLElement & { value: string }) | null = null;

	const latex = $derived(block.node.attrs.latex as string);

	let renderSeq = 0;
	$effect(() => {
		const source = latex;
		if (mode === 'editing') return;
		if (source.trim() === '') {
			result = null;
			return;
		}
		const seq = ++renderSeq;
		rendering = true;
		void renderLatex(source).then((r) => {
			if (seq !== renderSeq) return;
			result = r;
			rendering = false;
		});
	});

	function openEditor() {
		if (!block.editable || mode === 'editing') return;
		mode = 'editing';
	}

	// While MathLive loads, DOM focus must NOT stay on the outer editor: the
	// fresh atom sits node-selected there, and any keystroke would REPLACE it.
	// The editing shell grabs focus synchronously on mount; the math-field
	// takes over as soon as it can.
	function stealFocus(host: HTMLElement) {
		host.focus();
	}

	// Svelte action on the editing host: lazily loads MathLive and mounts the
	// <math-field>; leaving editing mode unmounts it via the action teardown.
	function mathFieldHost(host: HTMLElement) {
		let cancelled = false;
		void (async () => {
			const mathlive = await import('mathlive');
			await import('mathlive/fonts.css');
			// Fonts come bundled via the CSS above — never runtime-fetched
			// (FR-050 principle); sounds stay off entirely.
			mathlive.MathfieldElement.fontsDirectory = null;
			mathlive.MathfieldElement.soundsDirectory = null;
			if (cancelled) return;
			const mf = document.createElement('math-field') as HTMLElement & { value: string };
			mf.setAttribute('aria-label', 'Math input (LaTeX)');
			mf.value = latex;
			mf.addEventListener('change', confirm); // MathLive fires this on Enter
			mf.addEventListener('focusout', confirm);
			mf.addEventListener('keydown', (event) => {
				if (event.key === 'Escape') {
					event.stopPropagation();
					cancel();
				}
			});
			host.appendChild(mf);
			field = mf;
			fieldReady = true;
			// MathLive finishes wiring its focus target after connect — retry
			// across a few frames until focus actually lands in the field.
			const tryFocus = (attempts: number) => {
				if (cancelled || field !== mf) return;
				mf.focus();
				if (document.activeElement === mf || attempts <= 0) return;
				requestAnimationFrame(() => tryFocus(attempts - 1));
			};
			tryFocus(30);
		})();
		return {
			destroy() {
				cancelled = true;
				field = null;
				fieldReady = false;
			}
		};
	}

	function confirm() {
		if (mode !== 'editing' || !field) return;
		const value = field.value;
		mode = 'idle';
		if (value !== latex) updateAttributes({ latex: value });
	}

	function cancel() {
		mode = 'idle';
	}

	onMount(() => {
		// A freshly inserted empty block opens straight into editing while the
		// editor still owns focus (never on plain document load).
		if (latex === '' && block.editable && editor.view.hasFocus()) void openEditor();
	});
</script>

<div
	class="math-block"
	class:selected={block.selected}
	data-testid="math-block"
	data-block-interactive
>
	{#if mode === 'editing'}
		<div class="editing" data-testid="math-editing" tabindex="-1" use:stealFocus>
			{#if !fieldReady}
				<span class="loading">Loading math editor…</span>
			{/if}
			<div class="mf-host" use:mathFieldHost></div>
			<p class="hint">Enter confirms · Esc cancels</p>
		</div>
	{:else if latex.trim() === ''}
		<button type="button" class="empty" data-testid="math-empty" onclick={() => void openEditor()}>
			∑ Add math… <span class="hint-inline">(LaTeX)</span>
		</button>
	{:else if result && 'error' in result}
		<button type="button" class="error" data-testid="math-error" onclick={() => void openEditor()}>
			<span class="error-title">Couldn't render this math</span>
			<span class="error-message">{result.error}</span>
			<code class="error-source">{latex}</code>
		</button>
	{:else if result}
		<button
			type="button"
			class="rendered"
			aria-label={`Math: ${latex}. Activate to edit.`}
			data-testid="math-rendered"
			onclick={() => void openEditor()}
			ondblclick={() => void openEditor()}
		>
			<!-- KaTeX output: library-generated markup from the node's own latex attr -->
			<!-- eslint-disable-next-line svelte/no-at-html-tags -->
			{@html result.html}
		</button>
	{:else if rendering}
		<div class="shimmer" aria-hidden="true" data-testid="math-loading"></div>
	{/if}
	{#if block.selected && block.editable && mode !== 'editing'}
		<button type="button" class="remove" data-testid="math-remove" onclick={deleteNode}>
			Remove
		</button>
	{/if}
</div>

<style>
	.math-block {
		position: relative;
		margin: 0.75em 0;
		border-radius: var(--radius);
	}
	.math-block.selected {
		outline: 2px solid var(--accent-soft);
	}
	.rendered,
	.empty,
	.error {
		display: block;
		width: 100%;
		padding: 0.6rem 0.75rem;
		border-radius: var(--radius);
		text-align: center;
		cursor: pointer;
	}
	.rendered:hover,
	.empty:hover,
	.error:hover {
		background: var(--fill);
	}
	.empty {
		color: var(--text-soft);
		border: 1px dashed var(--border);
		font-size: var(--fs-300);
	}
	.hint-inline {
		font-family: var(--font-mono);
		font-size: var(--fs-100);
	}
	.error {
		border: 1px solid var(--status-todo);
		text-align: left;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}
	.error-title {
		color: var(--status-todo);
		font-size: var(--fs-200);
		font-weight: 700;
	}
	.error-message {
		color: var(--text-soft);
		font-size: var(--fs-200);
	}
	.error-source {
		font-family: var(--font-mono);
		font-size: var(--fs-100);
		color: var(--text);
		background: var(--fill);
		padding: 0.15rem 0.3rem;
		border-radius: var(--radius-sm);
		overflow-x: auto;
	}
	.editing {
		border: 1px solid var(--accent);
		border-radius: var(--radius);
		padding: 0.5rem;
		background: var(--surface);
	}
	/* Programmatic-only focus target (tabindex=-1) while MathLive loads —
	   the accent border already marks the editing state. */
	.editing:focus {
		outline: none;
	}
	.mf-host :global(math-field) {
		display: block;
		width: 100%;
		border: none;
		background: transparent;
		color: var(--text);
		font-size: var(--fs-500);
	}
	.loading {
		color: var(--text-soft);
		font-size: var(--fs-200);
	}
	.hint {
		margin-top: 0.35rem;
		color: var(--text-soft);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
	}
	.shimmer {
		height: 3rem;
		border-radius: var(--radius);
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
	.remove {
		position: absolute;
		top: -0.4rem;
		right: -0.4rem;
		padding: 0.1rem 0.45rem;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--status-todo);
		font-size: var(--fs-100);
		cursor: pointer;
	}
</style>
