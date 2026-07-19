<script lang="ts">
	// SCR-05 preview: compiled SVG plus the compile-state affordances —
	// booting (one-time downloads, progress mandatory), compiling (shimmer for
	// Typst-fast engines, "Compiling… pass n" for LaTeX), fetching-package,
	// and a readable diagnostics panel that never crashes the preview
	// (FR-051/055/056/058). Errors are announced via a live region (a11y).
	import type { EngineStatus, TypesetDiagnostic } from './engine';

	let {
		svg,
		pdf = null,
		status,
		diagnostics,
		onRetry
	}: {
		svg: string | null;
		/** Native PDF bytes (LaTeX engines — DR-005); embedded, not rasterized. */
		pdf?: Uint8Array | null;
		status: EngineStatus;
		diagnostics: TypesetDiagnostic[];
		/** FR-058 "retry when online" affordance for package misses. */
		onRetry?: () => void;
	} = $props();

	const errors = $derived(diagnostics.filter((d) => d.severity === 'error'));
	const missedPackages = $derived([
		...new Set(diagnostics.filter((d) => d.pkg).map((d) => d.pkg as string))
	]);

	// Blob URL lifecycle for the embedded PDF: one URL per pdf value, revoked
	// on replacement/teardown.
	let pdfUrl = $state<string | null>(null);
	$effect(() => {
		const bytes = pdf;
		if (!bytes) {
			pdfUrl = null;
			return;
		}
		const url = URL.createObjectURL(
			new Blob([Uint8Array.from(bytes)], { type: 'application/pdf' })
		);
		pdfUrl = url;
		return () => URL.revokeObjectURL(url);
	});
</script>

<div class="preview" data-testid="typeset-preview">
	{#if status.kind === 'booting'}
		<div class="banner" role="status" data-testid="engine-booting">
			<span class="spin" aria-hidden="true"></span>
			<span>
				{status.label}
				{#if status.progress !== undefined}
					<span class="mono">{Math.round(status.progress * 100)}%</span>
				{/if}
			</span>
		</div>
	{:else if status.kind === 'compiling'}
		<div class="banner" role="status" data-testid="compiling">
			{#if status.pass !== undefined}
				<span class="mono">Compiling… pass {status.pass}</span>
			{:else}
				<span class="shimmerline" aria-hidden="true"></span>
				<span class="sr-only">Compiling…</span>
			{/if}
		</div>
	{:else if status.kind === 'fetching-package'}
		<div class="banner" role="status" data-testid="fetching-package">
			<span>Fetching <code class="mono">{status.name}</code>… needs network</span>
		</div>
	{/if}

	<div class="page-scroll" data-testid="preview-scroll">
		{#if svg}
			<div class="page" data-testid="preview-svg">
				<!-- Compiler-produced SVG of the user's own document -->
				<!-- eslint-disable-next-line svelte/no-at-html-tags -->
				{@html svg}
			</div>
		{:else if pdfUrl}
			<!-- Native engine PDF (selectable text, DR-007) via the browser's
			     own viewer — no rasterization, no pdf.js weight here. -->
			<object
				class="pdf-frame"
				data={pdfUrl}
				type="application/pdf"
				title="Compiled PDF preview"
				aria-label="Compiled PDF preview"
				data-testid="preview-pdf"
			>
				<p class="hint">
					The compiled PDF is ready — this browser can't embed it; use Download PDF.
				</p>
			</object>
		{:else if status.kind === 'idle' && errors.length === 0}
			<p class="hint">The preview appears here after the first compile.</p>
		{/if}
	</div>

	<div aria-live="polite">
		{#if diagnostics.length > 0}
			<!-- Any diagnostic renders — an engine notice (info) must never be a
			     silent no-op; only real errors get alert semantics + the red rule. -->
			<div
				class="diagnostics"
				class:calm={errors.length === 0}
				role={errors.length > 0 ? 'alert' : 'status'}
				data-testid="diagnostics-panel"
			>
				{#if missedPackages.length > 0 && onRetry}
					<div class="miss-row">
						<span data-testid="package-missing">
							Package{missedPackages.length > 1 ? 's' : ''}
							{#each missedPackages as name, i (name)}
								<code class="mono">{name}</code>{i < missedPackages.length - 1 ? ', ' : ''}
							{/each}
							unavailable offline.
						</span>
						<button type="button" class="retry" data-testid="retry-online" onclick={onRetry}>
							Retry when online
						</button>
					</div>
				{/if}
				{#each diagnostics as diag, i (i)}
					<div
						class="diag"
						class:warning={diag.severity === 'warning'}
						class:info={diag.severity === 'info'}
						data-testid="diagnostic"
					>
						<span class="sev mono">{diag.severity}</span>
						<span class="msg">
							{diag.message}
							{#if diag.file}
								<span class="loc mono">{diag.file}{diag.range ? `:${diag.range}` : ''}</span>
							{/if}
						</span>
					</div>
				{/each}
			</div>
		{/if}
	</div>
</div>

<style>
	.preview {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
		background: var(--fill);
	}
	.banner {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.3rem 0.6rem;
		border-bottom: 1px solid var(--border);
		background: var(--surface);
		color: var(--text-soft);
		font-size: var(--fs-200);
		min-height: 1.9rem;
	}
	.mono {
		font-family: var(--font-mono);
		font-size: var(--fs-100);
	}
	.spin {
		width: 0.8rem;
		height: 0.8rem;
		border: 2px solid var(--accent-soft);
		border-top-color: var(--accent);
		border-radius: 50%;
		animation: spin 0.9s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	.shimmerline {
		flex: 1;
		height: 4px;
		border-radius: 2px;
		background: linear-gradient(90deg, var(--fill) 25%, var(--accent-soft) 50%, var(--fill) 75%);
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
		.shimmerline,
		.spin {
			animation: none;
		}
	}
	.page-scroll {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: 1rem;
	}
	.page {
		margin: 0 auto;
		max-width: 100%;
		/* The compiled SVG carries its own page fill; the frame stays tokened. */
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		box-shadow: var(--shadow-1);
	}
	.page :global(svg) {
		display: block;
		width: 100%;
		height: auto;
	}
	.pdf-frame {
		display: block;
		width: 100%;
		height: 100%;
		min-height: 24rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
	}
	.hint {
		color: var(--text-soft);
		font-size: var(--fs-200);
		text-align: center;
		padding: 2rem 1rem;
	}
	.diagnostics {
		max-height: 40%;
		overflow: auto;
		border-top: 1px solid var(--status-todo);
		background: var(--surface);
		padding: 0.4rem 0.6rem;
	}
	.miss-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding-bottom: 0.35rem;
		color: var(--text);
		font-size: var(--fs-200);
	}
	.retry {
		padding: 0.15rem 0.5rem;
		border: 1px solid var(--accent);
		border-radius: var(--radius-sm);
		color: var(--accent);
		font-size: var(--fs-200);
		cursor: pointer;
	}
	.retry:hover {
		background: var(--accent-soft);
	}
	.diag {
		display: flex;
		gap: 0.5rem;
		padding: 0.15rem 0;
		font-size: var(--fs-200);
		color: var(--text);
	}
	.sev {
		flex: none;
		color: var(--status-todo);
	}
	.diag.warning .sev {
		color: var(--status-needs-edit);
	}
	.diag.info .sev {
		color: var(--status-drafting);
	}
	.diagnostics.calm {
		border-top-color: var(--border);
	}
	.msg {
		white-space: pre-wrap;
		word-break: break-word;
	}
	.loc {
		color: var(--text-soft);
		margin-left: 0.4rem;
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
